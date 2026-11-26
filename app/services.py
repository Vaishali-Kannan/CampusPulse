"""Core business logic, strict state machine, optimistic locking, SLA, and metrics."""

from __future__ import annotations

import re
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile, status

from app.database import get_db, get_upload_dir, transaction
from app.models import (
    SLA_HOURS_BY_PRIORITY,
    AssignTicketRequest,
    FeedbackRequest,
    TicketCreate,
    UpdateStatusRequest,
    UserSummary,
)

MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}

CAMPUS_ZONES = [
    {"zone": "CSE AI Lab", "match": "cse ai lab", "building": "Academic Block A • Floor 2", "department": "CSE (AI&ML)"},
    {"zone": "Networking Lab", "match": "networking lab", "building": "Academic Block A • Floor 3", "department": "CSE (AI&ML)"},
    {"zone": "Main Auditorium", "match": "main auditorium", "building": "Central Block • Ground", "department": "Facilities"},
    {"zone": "Library Server Room", "match": "library server room", "building": "Central Library • Annex", "department": "Facilities"},
    {"zone": "ECE Embedded Lab", "match": "ece embedded lab", "building": "ECE Block • Floor 1", "department": "ECE"},
    {"zone": "Rathinam Innovation Hub", "match": "innovation hub", "building": "RAALE Incubation Wing", "department": "CSE (AI&ML)"},
]


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def parse_iso(value: str) -> datetime:
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_sla_state(sla_deadline_iso: str, ticket_status: str, now: datetime | None = None) -> dict[str, Any]:
    now = now or utc_now()
    deadline = parse_iso(sla_deadline_iso)
    remaining_seconds = int((deadline - now).total_seconds())
    if ticket_status == "Resolved":
        return {
            "sla_status": "Resolved",
            "sla_remaining_seconds": remaining_seconds,
        }
    if remaining_seconds <= 0:
        return {
            "sla_status": "BREACHED",
            "sla_remaining_seconds": remaining_seconds,
        }
    if remaining_seconds <= 1800:  # < 30 minutes
        return {
            "sla_status": "At Risk",
            "sla_remaining_seconds": remaining_seconds,
        }
    return {
        "sla_status": "On Track",
        "sla_remaining_seconds": remaining_seconds,
    }


def _normalize_text(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def _extract_keywords(text: str) -> set[str]:
    stopwords = {
        "with", "from", "that", "this", "have", "been", "after", "during",
        "every", "into", "when", "where", "issue", "problem", "error", "lab",
        "not", "working", "broken", "unable", "reports", "failed",
    }
    tokens = _normalize_text(text).split()
    return {t for t in tokens if len(t) >= 4 and t not in stopwords}


async def validate_upload_file(file: UploadFile) -> tuple[str, str, bytes]:
    """Read and validate uploaded image attachment (extension, MIME, magic bytes, <=5MB)."""
    filename = Path(file.filename or "").name
    if not filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file must have a valid filename")

    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Allowed: .jpg, .jpeg, .png, .webp",
        )

    content_type = (file.content_type or "").lower().split(";")[0].strip()
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported MIME type '{content_type}'. Allowed: image/jpeg, image/png, image/webp",
        )

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum allowed size of 5MB ({len(data)} bytes uploaded)",
        )

    # Verify image magic bytes match declared extension & MIME type
    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"

    if ext in {".jpg", ".jpeg"} and (content_type != "image/jpeg" or not is_jpeg):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content does not match JPEG image signature")
    if ext == ".png" and (content_type != "image/png" or not is_png):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content does not match PNG image signature")
    if ext == ".webp" and (content_type != "image/webp" or not is_webp):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File content does not match WEBP image signature")

    return filename, content_type, data


def _persist_attachment(
    conn: sqlite3.Connection,
    ticket_id: str,
    filename: str,
    content_type: str,
    data: bytes,
    uploaded_at_iso: str,
) -> tuple[dict[str, Any], Path]:
    upload_dir = get_upload_dir()
    ext = Path(filename).suffix.lower()
    attachment_id = f"ATT-{uuid.uuid4().hex[:10].upper()}"
    disk_name = f"{ticket_id}_{attachment_id}{ext}"
    disk_path = upload_dir / disk_name
    disk_path.write_bytes(data)

    conn.execute(
        """
        INSERT INTO attachments (attachment_id, ticket_id, file_name, file_type, file_path, file_size, uploaded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (attachment_id, ticket_id, filename, content_type, str(disk_path), len(data), uploaded_at_iso),
    )
    return {
        "attachment_id": attachment_id,
        "ticket_id": ticket_id,
        "file_name": filename,
        "file_type": content_type,
        "file_size": len(data),
        "uploaded_at": uploaded_at_iso,
        "url": f"/tickets/{ticket_id}/attachments/{attachment_id}",
    }, disk_path


def _hydrate_ticket(conn: sqlite3.Connection, row: sqlite3.Row, include_details: bool = True) -> dict[str, Any]:
    t = dict(row)
    sla = compute_sla_state(t["sla_deadline"], t["status"])
    t.update(sla)

    if not include_details:
        return t

    attachments = [
        {
            "attachment_id": a["attachment_id"],
            "ticket_id": a["ticket_id"],
            "file_name": a["file_name"],
            "file_type": a["file_type"],
            "file_size": a["file_size"],
            "uploaded_at": a["uploaded_at"],
            "url": f"/tickets/{a['ticket_id']}/attachments/{a['attachment_id']}",
        }
        for a in conn.execute(
            "SELECT * FROM attachments WHERE ticket_id = ? ORDER BY uploaded_at ASC",
            (t["ticket_id"],),
        ).fetchall()
    ]

    history = [
        dict(h)
        for h in conn.execute(
            """
            SELECT h.*, u.name AS changed_by_name, u.role AS changed_by_role
            FROM ticket_history h
            JOIN users u ON u.user_id = h.changed_by
            WHERE h.ticket_id = ?
            ORDER BY h.changed_at ASC, h.rowid ASC
            """,
            (t["ticket_id"],),
        ).fetchall()
    ]

    res_row = conn.execute(
        """
        SELECT r.*, u.name AS technician_name
        FROM resolutions r
        JOIN users u ON u.user_id = r.technician_id
        WHERE r.ticket_id = ?
        ORDER BY r.resolved_at DESC LIMIT 1
        """,
        (t["ticket_id"],),
    ).fetchone()

    fb_row = conn.execute(
        """
        SELECT f.*, u.name AS reporter_name
        FROM ticket_feedback f
        JOIN users u ON u.user_id = f.reporter_id
        WHERE f.ticket_id = ?
        """,
        (t["ticket_id"],),
    ).fetchone()

    t["attachments"] = attachments
    t["history"] = history
    t["resolution"] = dict(res_row) if res_row else None
    t["feedback"] = (
        {
            "feedback_id": fb_row["feedback_id"],
            "ticket_id": fb_row["ticket_id"],
            "reporter_id": fb_row["reporter_id"],
            "reporter_name": fb_row["reporter_name"],
            "rating": fb_row["rating"],
            "comment": fb_row["comment"],
            "issue_persists": bool(fb_row["issue_persists"]),
            "created_at": fb_row["created_at"],
        }
        if fb_row
        else None
    )
    return t


_TICKET_BASE_QUERY = """
SELECT
    t.*,
    rep.name AS reporter_name,
    rep.email AS reporter_email,
    rep.department AS reporter_department,
    tech.name AS technician_name,
    tech.email AS technician_email,
    tech.department AS technician_department,
    (SELECT COUNT(*) FROM attachments a WHERE a.ticket_id = t.ticket_id) AS attachment_count,
    (SELECT f.issue_persists FROM ticket_feedback f WHERE f.ticket_id = t.ticket_id) AS issue_persists_flag,
    (SELECT f.rating FROM ticket_feedback f WHERE f.ticket_id = t.ticket_id) AS feedback_rating
FROM tickets t
JOIN users rep ON rep.user_id = t.reporter_id
LEFT JOIN users tech ON tech.user_id = t.technician_id
"""


def _check_ticket_visibility(ticket: dict[str, Any], user: UserSummary) -> None:
    if user.role == "admin":
        return
    if user.role == "reporter" and ticket["reporter_id"] == user.user_id:
        return
    if user.role == "technician" and ticket["technician_id"] == user.user_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to view or modify this ticket",
    )


def create_ticket_record(
    payload: TicketCreate,
    current_user: UserSummary,
    validated_attachment: tuple[str, str, bytes] | None = None,
) -> dict[str, Any]:
    now = utc_now()
    now_iso = now.isoformat()
    sla_hours = SLA_HOURS_BY_PRIORITY[payload.priority]
    sla_deadline_iso = (now + timedelta(hours=sla_hours)).isoformat()
    written_file_path: Path | None = None

    with get_db() as conn:
        try:
            with transaction(conn, immediate=True):
                seq_row = conn.execute("SELECT next_num FROM ticket_seq WHERE id = 1").fetchone()
                next_num = seq_row["next_num"] if seq_row else 101
                conn.execute("UPDATE ticket_seq SET next_num = ? WHERE id = 1", (next_num + 1,))
                ticket_id = f"TKT-{next_num}"

                conn.execute(
                    """
                    INSERT INTO tickets (
                        ticket_id, title, description, category, priority, location, department,
                        reporter_id, technician_id, status, sla_deadline, version, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'Open', ?, 1, ?, ?)
                    """,
                    (
                        ticket_id,
                        payload.title,
                        payload.description,
                        payload.category,
                        payload.priority,
                        payload.location,
                        payload.department,
                        current_user.user_id,
                        sla_deadline_iso,
                        now_iso,
                        now_iso,
                    ),
                )

                conn.execute(
                    """
                    INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                    VALUES (?, ?, ?, NULL, 'Open', ?, ?)
                    """,
                    (
                        f"HIST-{uuid.uuid4().hex[:10].upper()}",
                        ticket_id,
                        current_user.user_id,
                        f"Ticket created ({payload.priority} priority, {sla_hours}h SLA).",
                        now_iso,
                    ),
                )

                if validated_attachment is not None:
                    fname, ctype, fdata = validated_attachment
                    _, written_file_path = _persist_attachment(conn, ticket_id, fname, ctype, fdata, now_iso)
        except Exception:
            if written_file_path and written_file_path.exists():
                written_file_path.unlink(missing_ok=True)
            raise

        row = conn.execute(f"{_TICKET_BASE_QUERY} WHERE t.ticket_id = ?", (ticket_id,)).fetchone()
        return _hydrate_ticket(conn, row, include_details=True)


def list_tickets_for_user(
    current_user: UserSummary,
    status_filter: str | None = None,
    priority_filter: str | None = None,
    category_filter: str | None = None,
    department_filter: str | None = None,
    search: str | None = None,
    overdue_only: bool = False,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []

    if current_user.role == "reporter":
        clauses.append("t.reporter_id = ?")
        params.append(current_user.user_id)
    elif current_user.role == "technician":
        clauses.append("t.technician_id = ?")
        params.append(current_user.user_id)

    if status_filter:
        clauses.append("t.status = ?")
        params.append(status_filter)
    if priority_filter:
        clauses.append("t.priority = ?")
        params.append(priority_filter)
    if category_filter:
        clauses.append("t.category = ?")
        params.append(category_filter)
    if department_filter:
        clauses.append("t.department = ?")
        params.append(department_filter)
    if search:
        like = f"%{search.strip()}%"
        clauses.append("(t.ticket_id LIKE ? OR t.title LIKE ? OR t.description LIKE ? OR t.location LIKE ?)")
        params.extend([like, like, like, like])

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    query = f"{_TICKET_BASE_QUERY} {where_sql} ORDER BY t.created_at DESC"

    with get_db() as conn:
        rows = conn.execute(query, params).fetchall()
        tickets = [_hydrate_ticket(conn, r, include_details=False) for r in rows]

    if overdue_only:
        tickets = [t for t in tickets if t["sla_status"] == "BREACHED"]

    return tickets


def get_ticket_detail(ticket_id: str, current_user: UserSummary) -> dict[str, Any]:
    with get_db() as conn:
        row = conn.execute(f"{_TICKET_BASE_QUERY} WHERE t.ticket_id = ?", (ticket_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")
        ticket = _hydrate_ticket(conn, row, include_details=True)
        _check_ticket_visibility(ticket, current_user)
        return ticket


def check_duplicate_tickets(location: str, category: str | None = None, title: str | None = None) -> dict[str, Any]:
    norm_loc = _normalize_text(location)
    title_kw = _extract_keywords(title or "")

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT ticket_id, title, description, category, priority, location, department, status, created_at
            FROM tickets
            WHERE status IN ('Open', 'Assigned', 'In Progress')
            ORDER BY created_at DESC
            """
        ).fetchall()

    matches: list[dict[str, Any]] = []
    for r in rows:
        row_loc = _normalize_text(r["location"])
        reasons: list[str] = []

        if norm_loc and len(norm_loc) >= 3 and (
            norm_loc == row_loc or norm_loc in row_loc or row_loc in norm_loc
        ):
            reasons.append("Same campus location")

        if category and r["category"] == category and title_kw:
            row_kw = _extract_keywords(f"{r['title']} {r['description']}")
            overlap = title_kw & row_kw
            if len(overlap) >= 2 or (len(title_kw) <= 2 and len(overlap) >= 1):
                reasons.append(f"Matching {category} keywords ({', '.join(sorted(overlap)[:3])})")

        if reasons:
            matches.append(
                {
                    "ticket_id": r["ticket_id"],
                    "title": r["title"],
                    "category": r["category"],
                    "priority": r["priority"],
                    "location": r["location"],
                    "department": r["department"],
                    "status": r["status"],
                    "created_at": r["created_at"],
                    "match_reason": " • ".join(reasons),
                }
            )

    return {
        "duplicate_warning": len(matches) > 0,
        "matches": matches[:5],
    }


def assign_ticket_atomic(ticket_id: str, req: AssignTicketRequest, admin_user: UserSummary) -> dict[str, Any]:
    now_iso = utc_now().isoformat()

    with get_db() as conn:
        tech_row = conn.execute(
            "SELECT user_id, name, role, department FROM users WHERE user_id = ?",
            (req.technician_id,),
        ).fetchone()
        if not tech_row:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Target user '{req.technician_id}' does not exist",
            )
        if tech_row["role"] != "technician":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot assign ticket to user with role '{tech_row['role']}'; must be a technician",
            )

        with transaction(conn, immediate=True):
            ticket_row = conn.execute(
                "SELECT ticket_id, status, version FROM tickets WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if not ticket_row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")

            current_version = ticket_row["version"]
            if req.version is not None and current_version != req.version:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Concurrent modification detected on {ticket_id} (expected version {req.version}, found {current_version})",
                )
            if ticket_row["status"] != "Open":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ticket '{ticket_id}' cannot be assigned because its status is '{ticket_row['status']}' (must be 'Open')",
                )

            cur = conn.execute(
                """
                UPDATE tickets
                SET technician_id = ?, status = 'Assigned', version = version + 1, updated_at = ?
                WHERE ticket_id = ? AND status = 'Open' AND version = ?
                """,
                (req.technician_id, now_iso, ticket_id, current_version),
            )
            if cur.rowcount != 1:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Concurrent assignment conflict on '{ticket_id}'",
                )

            note = (req.note or "").strip() or f"Assigned to {tech_row['name']} ({tech_row['department']})."
            conn.execute(
                """
                INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                VALUES (?, ?, ?, 'Open', 'Assigned', ?, ?)
                """,
                (f"HIST-{uuid.uuid4().hex[:10].upper()}", ticket_id, admin_user.user_id, note, now_iso),
            )

        updated_row = conn.execute(f"{_TICKET_BASE_QUERY} WHERE t.ticket_id = ?", (ticket_id,)).fetchone()
        return _hydrate_ticket(conn, updated_row, include_details=True)


def transition_ticket_status(ticket_id: str, req: UpdateStatusRequest, current_user: UserSummary) -> dict[str, Any]:
    now_iso = utc_now().isoformat()

    with get_db() as conn:
        with transaction(conn, immediate=True):
            ticket_row = conn.execute(
                "SELECT ticket_id, status, technician_id, version FROM tickets WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if not ticket_row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")

            old_status = ticket_row["status"]
            new_status = req.status
            current_version = ticket_row["version"]

            if req.version is not None and current_version != req.version:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Concurrent modification detected on {ticket_id} (expected version {req.version}, found {current_version})",
                )

            if new_status == "In Progress":
                is_assigned_tech = (
                    current_user.role == "technician" and ticket_row["technician_id"] == current_user.user_id
                )
                if not (is_assigned_tech or current_user.role == "admin"):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only the assigned technician or an admin can start work on this ticket",
                    )
                if old_status != "Assigned":
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Invalid status transition from '{old_status}' to 'In Progress' (requires 'Assigned')",
                    )

                cur = conn.execute(
                    """
                    UPDATE tickets
                    SET status = 'In Progress', version = version + 1, updated_at = ?
                    WHERE ticket_id = ? AND status = 'Assigned' AND version = ?
                    """,
                    (now_iso, ticket_id, current_version),
                )
                if cur.rowcount != 1:
                    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Concurrent status update conflict")

                note = (req.note or "").strip() or "Technician started work on this issue."
                conn.execute(
                    """
                    INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                    VALUES (?, ?, ?, 'Assigned', 'In Progress', ?, ?)
                    """,
                    (f"HIST-{uuid.uuid4().hex[:10].upper()}", ticket_id, current_user.user_id, note, now_iso),
                )

            elif new_status == "Resolved":
                is_assigned_tech = (
                    current_user.role == "technician" and ticket_row["technician_id"] == current_user.user_id
                )
                if not is_assigned_tech:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only the assigned technician can resolve this ticket",
                    )
                if old_status != "In Progress":
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Invalid status transition from '{old_status}' to 'Resolved' (requires 'In Progress')",
                    )
                res_note = (req.resolution_note or "").strip()
                if not res_note:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="A non-empty resolution_note is required when resolving a ticket",
                    )

                cur = conn.execute(
                    """
                    UPDATE tickets
                    SET status = 'Resolved', version = version + 1, updated_at = ?
                    WHERE ticket_id = ? AND status = 'In Progress' AND version = ?
                    """,
                    (now_iso, ticket_id, current_version),
                )
                if cur.rowcount != 1:
                    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Concurrent status update conflict")

                conn.execute(
                    """
                    INSERT INTO resolutions (resolution_id, ticket_id, technician_id, resolution_note, resolved_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (f"RES-{uuid.uuid4().hex[:10].upper()}", ticket_id, current_user.user_id, res_note, now_iso),
                )
                conn.execute(
                    """
                    INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                    VALUES (?, ?, ?, 'In Progress', 'Resolved', ?, ?)
                    """,
                    (f"HIST-{uuid.uuid4().hex[:10].upper()}", ticket_id, current_user.user_id, res_note, now_iso),
                )

            elif new_status == "Open":
                if current_user.role != "admin":
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only an admin can return a ticket to the Open queue",
                    )
                if old_status not in ("Assigned", "In Progress"):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Invalid status transition from '{old_status}' to 'Open' (requires 'Assigned' or 'In Progress')",
                    )
                reason_text = (req.reason or req.note or "").strip()
                if not reason_text:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="A mandatory reason note is required when returning a ticket to Open",
                    )

                cur = conn.execute(
                    """
                    UPDATE tickets
                    SET status = 'Open', technician_id = NULL, version = version + 1, updated_at = ?
                    WHERE ticket_id = ? AND status = ? AND version = ?
                    """,
                    (now_iso, ticket_id, old_status, current_version),
                )
                if cur.rowcount != 1:
                    raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Concurrent status update conflict")

                conn.execute(
                    """
                    INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                    VALUES (?, ?, ?, ?, 'Open', ?, ?)
                    """,
                    (
                        f"HIST-{uuid.uuid4().hex[:10].upper()}",
                        ticket_id,
                        current_user.user_id,
                        old_status,
                        f"Returned to Open queue: {reason_text}",
                        now_iso,
                    ),
                )

            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unsupported transition to '{new_status}' via status endpoint; use /assign for assignment",
                )

        updated_row = conn.execute(f"{_TICKET_BASE_QUERY} WHERE t.ticket_id = ?", (ticket_id,)).fetchone()
        return _hydrate_ticket(conn, updated_row, include_details=True)


def add_ticket_attachment(
    ticket_id: str,
    current_user: UserSummary,
    validated_attachment: tuple[str, str, bytes],
) -> dict[str, Any]:
    now_iso = utc_now().isoformat()
    fname, ctype, fdata = validated_attachment
    written_path: Path | None = None

    with get_db() as conn:
        row = conn.execute("SELECT ticket_id, reporter_id, technician_id FROM tickets WHERE ticket_id = ?", (ticket_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")
        _check_ticket_visibility(dict(row), current_user)

        try:
            with transaction(conn, immediate=True):
                att, written_path = _persist_attachment(conn, ticket_id, fname, ctype, fdata, now_iso)
                return att
        except Exception:
            if written_path and written_path.exists():
                written_path.unlink(missing_ok=True)
            raise


def get_attachment_file(ticket_id: str, attachment_id: str, current_user: UserSummary) -> tuple[Path, str, str]:
    with get_db() as conn:
        t_row = conn.execute("SELECT ticket_id, reporter_id, technician_id FROM tickets WHERE ticket_id = ?", (ticket_id,)).fetchone()
        if not t_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")
        _check_ticket_visibility(dict(t_row), current_user)

        a_row = conn.execute(
            "SELECT file_path, file_type, file_name FROM attachments WHERE attachment_id = ? AND ticket_id = ?",
            (attachment_id, ticket_id),
        ).fetchone()
        if not a_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found")

    path = Path(a_row["file_path"])
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment file missing on disk")
    return path, a_row["file_type"], a_row["file_name"]


def submit_ticket_feedback(ticket_id: str, req: FeedbackRequest, current_user: UserSummary) -> dict[str, Any]:
    now_iso = utc_now().isoformat()
    with get_db() as conn:
        with transaction(conn, immediate=True):
            t_row = conn.execute(
                "SELECT ticket_id, reporter_id, status FROM tickets WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if not t_row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Ticket '{ticket_id}' not found")
            if t_row["reporter_id"] != current_user.user_id and current_user.role != "admin":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the ticket reporter can submit feedback")
            if t_row["status"] != "Resolved":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Feedback can only be submitted after a ticket is Resolved",
                )

            comment_clean = (req.comment or "").strip()
            existing = conn.execute("SELECT feedback_id FROM ticket_feedback WHERE ticket_id = ?", (ticket_id,)).fetchone()
            if existing:
                conn.execute(
                    """
                    UPDATE ticket_feedback
                    SET rating = ?, comment = ?, issue_persists = ?, created_at = ?
                    WHERE ticket_id = ?
                    """,
                    (req.rating, comment_clean, 1 if req.issue_persists else 0, now_iso, ticket_id),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO ticket_feedback (feedback_id, ticket_id, reporter_id, rating, comment, issue_persists, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        f"FB-{uuid.uuid4().hex[:10].upper()}",
                        ticket_id,
                        current_user.user_id,
                        req.rating,
                        comment_clean,
                        1 if req.issue_persists else 0,
                        now_iso,
                    ),
                )

            flag_text = " [FLAGGED: Issue Persists]" if req.issue_persists else ""
            conn.execute(
                """
                INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                VALUES (?, ?, ?, 'Resolved', 'Resolved', ?, ?)
                """,
                (
                    f"HIST-{uuid.uuid4().hex[:10].upper()}",
                    ticket_id,
                    current_user.user_id,
                    f"Reporter feedback: {req.rating}/5 stars{flag_text}. {comment_clean}".strip(),
                    now_iso,
                ),
            )

        updated_row = conn.execute(f"{_TICKET_BASE_QUERY} WHERE t.ticket_id = ?", (ticket_id,)).fetchone()
        return _hydrate_ticket(conn, updated_row, include_details=True)


def get_technician_workloads(target_department: str | None = None) -> list[dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT
                u.user_id,
                u.name,
                u.email,
                u.department,
                u.persona_label,
                SUM(CASE WHEN t.status = 'Assigned' THEN 1 ELSE 0 END) AS assigned_count,
                SUM(CASE WHEN t.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_count,
                SUM(CASE WHEN t.status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_count
            FROM users u
            LEFT JOIN tickets t ON t.technician_id = u.user_id
            WHERE u.role = 'technician'
            GROUP BY u.user_id
            ORDER BY u.name ASC
            """
        ).fetchall()

    result = []
    norm_target = (target_department or "").strip().lower()
    for r in rows:
        assigned = r["assigned_count"] or 0
        in_prog = r["in_progress_count"] or 0
        active_load = assigned + in_prog
        dept_match = bool(norm_target and r["department"].lower() == norm_target)
        result.append(
            {
                "user_id": r["user_id"],
                "name": r["name"],
                "email": r["email"],
                "department": r["department"],
                "persona_label": r["persona_label"],
                "assigned_count": assigned,
                "in_progress_count": in_prog,
                "active_load": active_load,
                "resolved_count": r["resolved_count"] or 0,
                "department_match": dept_match,
                "recommended": False,
            }
        )

    if result:
        # Rank by department match first, then lowest active workload, then name
        result.sort(key=lambda x: (not x["department_match"], x["active_load"], x["name"]))
        result[0]["recommended"] = True
    return result


def get_campus_health_matrix() -> list[dict[str, Any]]:
    now = utc_now()
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT ticket_id, title, priority, status, location, department, sla_deadline
            FROM tickets
            WHERE status IN ('Open', 'Assigned', 'In Progress')
            """
        ).fetchall()

    matrix = []
    for zone_cfg in CAMPUS_ZONES:
        zone_tickets = [
            dict(r) for r in rows if zone_cfg["match"] in r["location"].lower()
        ]
        breached = 0
        critical = 0
        high = 0
        at_risk = 0
        for zt in zone_tickets:
            sla = compute_sla_state(zt["sla_deadline"], zt["status"], now)
            if sla["sla_status"] == "BREACHED":
                breached += 1
            elif sla["sla_status"] == "At Risk":
                at_risk += 1
            if zt["priority"] == "Critical":
                critical += 1
            elif zt["priority"] == "High":
                high += 1

        if breached > 0 or critical > 0:
            health = "Red"
            label = "Critical / Action Needed"
        elif high > 0 or at_risk > 0 or len(zone_tickets) >= 2:
            health = "Amber"
            label = "Degraded / Elevated"
        else:
            health = "Green"
            label = "Operational"

        matrix.append(
            {
                "zone": zone_cfg["zone"],
                "building": zone_cfg["building"],
                "department": zone_cfg["department"],
                "health": health,
                "status_label": label,
                "active_tickets": len(zone_tickets),
                "breached_tickets": breached,
                "critical_tickets": critical,
            }
        )
    return matrix


def get_campus_twin_state(current_user: UserSummary) -> dict[str, Any]:
    """Return live synchronized 3D Digital Twin telemetry (zones, asset pins, and metrics)."""
    from app.qr_catalog import QR_ASSET_CATALOG

    now = utc_now()
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT ticket_id, title, category, priority, status, location, department,
                   reporter_id, technician_id, sla_deadline
            FROM tickets
            WHERE status IN ('Open', 'Assigned', 'In Progress')
            ORDER BY created_at DESC
            """
        ).fetchall()

    active_rows = [dict(r) for r in rows]
    zones_out = []
    for zone_cfg in CAMPUS_ZONES:
        zone_slug = re.sub(r"[^a-z0-9]+", "-", zone_cfg["zone"].lower()).strip("-")
        zone_tickets = [r for r in active_rows if zone_cfg["match"] in r["location"].lower()]
        breached = 0
        critical = 0
        high = 0
        at_risk = 0
        summary_tickets = []

        for zt in zone_tickets:
            sla = compute_sla_state(zt["sla_deadline"], zt["status"], now)
            if sla["sla_status"] == "BREACHED":
                breached += 1
            elif sla["sla_status"] == "At Risk":
                at_risk += 1
            if zt["priority"] == "Critical":
                critical += 1
            elif zt["priority"] == "High":
                high += 1

            can_open = (
                current_user.role == "admin"
                or (current_user.role == "reporter" and zt["reporter_id"] == current_user.user_id)
                or (current_user.role == "technician" and zt["technician_id"] == current_user.user_id)
            )
            summary_tickets.append(
                {
                    "ticket_id": zt["ticket_id"],
                    "title": zt["title"],
                    "priority": zt["priority"],
                    "status": zt["status"],
                    "category": zt["category"],
                    "location": zt["location"],
                    "sla_status": sla["sla_status"],
                    "sla_deadline": zt["sla_deadline"],
                    "can_open": can_open,
                }
            )

        if breached > 0 or critical > 0:
            health, label = "Red", "Critical / Action Needed"
        elif high > 0 or at_risk > 0 or len(zone_tickets) >= 2:
            health, label = "Amber", "Degraded / Elevated"
        else:
            health, label = "Green", "Operational"

        zones_out.append(
            {
                "zone_id": zone_slug,
                "zone": zone_cfg["zone"],
                "match": zone_cfg["match"],
                "building": zone_cfg["building"],
                "department": zone_cfg["department"],
                "health": health,
                "status_label": label,
                "active_tickets": len(zone_tickets),
                "breached_tickets": breached,
                "critical_tickets": critical,
                "tickets": summary_tickets,
            }
        )

    assets_out = []
    for asset in QR_ASSET_CATALOG:
        norm_loc = _normalize_text(asset["location"])
        matching = [
            r for r in active_rows
            if norm_loc in _normalize_text(r["location"]) or _normalize_text(r["location"]) in norm_loc
        ]
        asset_status = "nominal"
        for m in matching:
            sla = compute_sla_state(m["sla_deadline"], m["status"], now)
            if sla["sla_status"] == "BREACHED" or m["priority"] == "Critical":
                asset_status = "breached"
                break
            asset_status = "fault"

        assets_out.append(
            {
                **asset,
                "status": asset_status,
                "active_count": len(matching),
            }
        )

    metrics = get_dashboard_metrics()
    return {
        "synced_at": now.isoformat(),
        "zones": zones_out,
        "assets": assets_out,
        "metrics": {
            "open_tickets": metrics["open_tickets"],
            "resolved_tickets": metrics["resolved_tickets"],
            "breached_count": metrics["breached_count"],
            "sla_compliance_pct": metrics["sla_compliance_pct"],
        },
    }


def get_dashboard_metrics() -> dict[str, Any]:
    now = utc_now()
    with get_db() as conn:
        tickets = conn.execute(
            """
            SELECT t.ticket_id, t.category, t.priority, t.department, t.status, t.technician_id,
                   t.sla_deadline, t.created_at, r.resolved_at
            FROM tickets t
            LEFT JOIN resolutions r ON r.ticket_id = t.ticket_id
            """
        ).fetchall()

        techs = conn.execute(
            "SELECT user_id, name, department FROM users WHERE role = 'technician' ORDER BY name ASC"
        ).fetchall()

    total_tickets = len(tickets)
    by_status = {"Open": 0, "Assigned": 0, "In Progress": 0, "Resolved": 0}
    by_category = {"Hardware": 0, "Software": 0, "Network": 0, "Facility": 0}
    by_priority = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    by_department: dict[str, dict[str, int]] = {}
    tech_stats: dict[str, dict[str, Any]] = {
        t["user_id"]: {
            "user_id": t["user_id"],
            "name": t["name"],
            "department": t["department"],
            "assigned": 0,
            "in_progress": 0,
            "resolved": 0,
        }
        for t in techs
    }

    resolution_minutes_list: list[float] = []
    met_sla_resolved = 0
    resolved_total = 0
    within_sla_active = 0
    breached_count = 0
    at_risk_count = 0
    on_track_count = 0

    for row in tickets:
        st = row["status"]
        cat = row["category"]
        prio = row["priority"]
        dept = row["department"]

        by_status[st] = by_status.get(st, 0) + 1
        by_category[cat] = by_category.get(cat, 0) + 1
        by_priority[prio] = by_priority.get(prio, 0) + 1

        if dept not in by_department:
            by_department[dept] = {"total": 0, "open": 0, "resolved": 0}
        by_department[dept]["total"] += 1

        deadline_dt = parse_iso(row["sla_deadline"])

        if st == "Resolved":
            by_department[dept]["resolved"] += 1
            resolved_total += 1
            if row["technician_id"] in tech_stats:
                tech_stats[row["technician_id"]]["resolved"] += 1
            if row["resolved_at"]:
                created_dt = parse_iso(row["created_at"])
                resolved_dt = parse_iso(row["resolved_at"])
                delta_mins = max(0.0, (resolved_dt - created_dt).total_seconds() / 60.0)
                resolution_minutes_list.append(delta_mins)
                if resolved_dt <= deadline_dt:
                    met_sla_resolved += 1
            else:
                met_sla_resolved += 1
        else:
            by_department[dept]["open"] += 1
            if row["technician_id"] in tech_stats:
                if st == "Assigned":
                    tech_stats[row["technician_id"]]["assigned"] += 1
                elif st == "In Progress":
                    tech_stats[row["technician_id"]]["in_progress"] += 1

            sla = compute_sla_state(row["sla_deadline"], st, now)
            if sla["sla_status"] == "BREACHED":
                breached_count += 1
            else:
                within_sla_active += 1
                if sla["sla_status"] == "At Risk":
                    at_risk_count += 1
                else:
                    on_track_count += 1

    open_tickets = by_status["Open"] + by_status["Assigned"] + by_status["In Progress"]
    avg_res_mins = round(sum(resolution_minutes_list) / len(resolution_minutes_list), 2) if resolution_minutes_list else 0.0
    avg_res_hours = round(avg_res_mins / 60.0, 2) if resolution_minutes_list else 0.0

    sla_compliance_pct = (
        round(((met_sla_resolved + within_sla_active) / total_tickets) * 100.0, 2)
        if total_tickets > 0
        else 100.0
    )
    resolved_sla_compliance_pct = (
        round((met_sla_resolved / resolved_total) * 100.0, 2)
        if resolved_total > 0
        else 100.0
    )

    return {
        "total_tickets": total_tickets,
        "open_tickets": open_tickets,
        "unassigned_open_tickets": by_status["Open"],
        "assigned_tickets": by_status["Assigned"],
        "in_progress_tickets": by_status["In Progress"],
        "resolved_tickets": resolved_total,
        "avg_resolution_minutes": avg_res_mins,
        "avg_resolution_hours": avg_res_hours,
        "sla_compliance_pct": sla_compliance_pct,
        "resolved_sla_compliance_pct": resolved_sla_compliance_pct,
        "breached_count": breached_count,
        "at_risk_count": at_risk_count,
        "on_track_count": on_track_count,
        "by_status": by_status,
        "by_category": by_category,
        "by_priority": by_priority,
        "by_department": by_department,
        "by_technician": list(tech_stats.values()),
    }
