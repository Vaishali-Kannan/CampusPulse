"""Automated end-to-end verification suite for CampusPulse OS (T1–T14 + RBAC/Extras)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
import pytest
from fastapi.testclient import TestClient

from app.database import get_db, init_db
from app.main import app
from app.seed import DEMO_PASSWORD, seed_database


# Minimal valid 1x1 PNG bytes
VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n"
    b"\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b"\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef"
    b"\x00\x00\x00\x00IEND\xaeB`\x82"
)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_campuspulse.db"
    upload_dir = tmp_path / "uploads"
    monkeypatch.setenv("CAMPUSPULSE_DB_PATH", str(db_file))
    monkeypatch.setenv("CAMPUSPULSE_UPLOAD_DIR", str(upload_dir))

    init_db()
    seed_database()

    with TestClient(app) as tc:
        yield tc


def _login_headers(client: TestClient, email: str) -> dict[str, str]:
    resp = client.post("/auth/login", json={"email": email, "password": DEMO_PASSWORD})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_t01_valid_ticket_creation_with_sla_and_attachment(client: TestClient):
    """T1: Valid ticket creation sets Open status, priority SLA, history, and optional PNG upload."""
    headers = _login_headers(client, "aarav.nair@rathinam.in")
    resp = client.post(
        "/tickets",
        headers=headers,
        data={
            "title": "GPU Rig 04 thermal throttling",
            "description": "RTX 4090 hits 92C within 2 minutes of training run.",
            "category": "Hardware",
            "priority": "Critical",
            "location": "CSE AI Lab - Rig 04",
            "department": "CSE (AI&ML)",
        },
        files={"file": ("thermal.png", VALID_PNG_BYTES, "image/png")},
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert data["ticket_id"].startswith("TKT-")
    assert data["status"] == "Open"
    assert data["version"] == 1
    assert len(data["attachments"]) == 1
    assert data["attachments"][0]["file_name"] == "thermal.png"
    assert len(data["history"]) == 1
    assert data["history"][0]["new_status"] == "Open"

    created = datetime.fromisoformat(data["created_at"])
    deadline = datetime.fromisoformat(data["sla_deadline"])
    assert abs((deadline - created) - timedelta(hours=2)) < timedelta(seconds=2)


def test_t02_missing_required_fields_rejected(client: TestClient):
    """T2: Missing required fields returns 422 validation error."""
    headers = _login_headers(client, "aarav.nair@rathinam.in")
    resp = client.post(
        "/tickets",
        headers=headers,
        json={
            "title": "Broken monitor",
            "category": "Hardware",
            "priority": "Medium",
            # missing description, location, department
        },
    )
    assert resp.status_code == 422


def test_t03_invalid_category_rejected(client: TestClient):
    """T3: Invalid category is rejected by Pydantic schema."""
    headers = _login_headers(client, "aarav.nair@rathinam.in")
    resp = client.post(
        "/tickets",
        headers=headers,
        json={
            "title": "Water dispenser leak",
            "description": "Leak near corridor fountain",
            "category": "Plumbing",
            "priority": "Low",
            "location": "Main Corridor",
            "department": "Facilities",
        },
    )
    assert resp.status_code == 422


def test_t04_invalid_and_oversized_photo_rejected(client: TestClient):
    """T4: Invalid file types, spoofed headers, and >5MB uploads are rejected with HTTP 400."""
    headers = _login_headers(client, "aarav.nair@rathinam.in")

    # 1. Invalid extension & MIME
    resp_txt = client.post(
        "/tickets",
        headers=headers,
        data={
            "title": "Test bad file",
            "description": "Trying to upload a text script",
            "category": "Software",
            "priority": "Low",
            "location": "CSE AI Lab - Rig 02",
            "department": "CSE (AI&ML)",
        },
        files={"file": ("malware.txt", b"echo hello", "text/plain")},
    )
    assert resp_txt.status_code == 400

    # 2. Spoofed .jpg extension with non-JPEG magic bytes
    resp_spoof = client.post(
        "/tickets",
        headers=headers,
        data={
            "title": "Test spoofed jpeg",
            "description": "Uploading text disguised as jpg",
            "category": "Software",
            "priority": "Low",
            "location": "CSE AI Lab - Rig 03",
            "department": "CSE (AI&ML)",
        },
        files={"file": ("fake.jpg", b"not-a-jpeg-file", "image/jpeg")},
    )
    assert resp_spoof.status_code == 400

    # 3. Oversized (> 5MB) PNG upload
    oversized = VALID_PNG_BYTES + (b"\x00" * (5 * 1024 * 1024 + 10))
    resp_big = client.post(
        "/tickets/TKT-101/attachments",
        headers=headers,
        files={"file": ("huge.png", oversized, "image/png")},
    )
    assert resp_big.status_code == 400


def test_t05_duplicate_warning_non_blocking(client: TestClient):
    """T5: Duplicate check detects active tickets at the same location or matching category+keywords."""
    headers = _login_headers(client, "aarav.nair@rathinam.in")
    resp = client.get(
        "/tickets/duplicate-check",
        headers=headers,
        params={
            "location": "cse ai lab - rig 12",
            "category": "Software",
            "title": "CUDA driver failure on Rig 12",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["duplicate_warning"] is True
    assert any(m["ticket_id"] == "TKT-101" for m in body["matches"])


def test_t06_reporter_forbidden_from_assigning(client: TestClient):
    """T6: Reporter attempting to assign a ticket receives HTTP 403 Forbidden."""
    rep_headers = _login_headers(client, "aarav.nair@rathinam.in")
    resp = client.patch(
        "/tickets/TKT-102/assign",
        headers=rep_headers,
        json={"technician_id": "USR-TECH-01"},
    )
    assert resp.status_code == 403


def test_t07_valid_admin_assignment(client: TestClient):
    """T7: Admin assigns Open ticket to valid technician -> Assigned + version + history."""
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")
    resp = client.patch(
        "/tickets/TKT-102/assign",
        headers=admin_headers,
        json={"technician_id": "USR-TECH-01", "version": 1, "note": "Urgent network dispatch"},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["status"] == "Assigned"
    assert data["technician_id"] == "USR-TECH-01"
    assert data["version"] == 2
    assert data["history"][-1]["new_status"] == "Assigned"
    assert "Urgent network dispatch" in data["history"][-1]["note"]


def test_t08_assigning_to_non_technician_rejected(client: TestClient):
    """T8: Admin assigning a ticket to a reporter or admin returns HTTP 400."""
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")
    resp_rep = client.patch(
        "/tickets/TKT-102/assign",
        headers=admin_headers,
        json={"technician_id": "USR-REP-01"},
    )
    assert resp_rep.status_code == 400

    resp_adm = client.patch(
        "/tickets/TKT-102/assign",
        headers=admin_headers,
        json={"technician_id": "USR-ADM-01"},
    )
    assert resp_adm.status_code == 400


def test_t09_valid_status_progression_end_to_end(client: TestClient):
    """T9: Full lifecycle Open -> Assigned -> In Progress -> Resolved creates Resolution and history."""
    rep_headers = _login_headers(client, "aarav.nair@rathinam.in")
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")
    tech_headers = _login_headers(client, "karthik.m@rathinam.in")

    created = client.post(
        "/tickets",
        headers=rep_headers,
        json={
            "title": "JupyterHub kernel crash on Rig 09",
            "description": "Python 3.11 kernel dies immediately upon importing torch.",
            "category": "Software",
            "priority": "High",
            "location": "CSE AI Lab - Rig 09",
            "department": "CSE (AI&ML)",
        },
    ).json()
    tid = created["ticket_id"]

    assigned = client.patch(
        f"/tickets/{tid}/assign",
        headers=admin_headers,
        json={"technician_id": "USR-TECH-01", "version": 1},
    )
    assert assigned.status_code == 200
    assert assigned.json()["status"] == "Assigned"

    in_prog = client.patch(
        f"/tickets/{tid}/status",
        headers=tech_headers,
        json={"status": "In Progress", "version": 2},
    )
    assert in_prog.status_code == 200
    assert in_prog.json()["status"] == "In Progress"

    resolved = client.patch(
        f"/tickets/{tid}/status",
        headers=tech_headers,
        json={
            "status": "Resolved",
            "resolution_note": "Rebuilt conda virtual environment and pinned torch 2.5.",
            "version": 3,
        },
    )
    assert resolved.status_code == 200, resolved.text
    res_data = resolved.json()
    assert res_data["status"] == "Resolved"
    assert res_data["resolution"] is not None
    assert "pinned torch 2.5" in res_data["resolution"]["resolution_note"]
    assert [h["new_status"] for h in res_data["history"]] == ["Open", "Assigned", "In Progress", "Resolved"]


def test_t10_invalid_status_jump_open_to_resolved(client: TestClient):
    """T10: Jumping directly from Open to Resolved is rejected (400/403)."""
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")
    tech_headers = _login_headers(client, "karthik.m@rathinam.in")

    # TKT-102 is Open
    resp_tech = client.patch(
        "/tickets/TKT-102/status",
        headers=tech_headers,
        json={"status": "Resolved", "resolution_note": "Skipping workflow"},
    )
    assert resp_tech.status_code in (400, 403, 409)

    # Assign TKT-102 to Karthik, then attempt Assigned -> Resolved directly (skipping In Progress)
    client.patch("/tickets/TKT-102/assign", headers=admin_headers, json={"technician_id": "USR-TECH-01"})
    resp_jump = client.patch(
        "/tickets/TKT-102/status",
        headers=tech_headers,
        json={"status": "Resolved", "resolution_note": "Skipped In Progress"},
    )
    assert resp_jump.status_code == 400


def test_t11_resolve_without_resolution_note_rejected(client: TestClient):
    """T11: Resolving an In Progress ticket without a non-empty resolution_note returns HTTP 400."""
    tech_headers = _login_headers(client, "karthik.m@rathinam.in")
    # TKT-101 is In Progress assigned to Karthik M
    resp_empty = client.patch(
        "/tickets/TKT-101/status",
        headers=tech_headers,
        json={"status": "Resolved", "resolution_note": "   "},
    )
    assert resp_empty.status_code == 400


def test_t12_exact_dashboard_metrics_calculation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """T12: Verify exact open count, resolved count, avg resolution time, and SLA compliance %."""
    db_file = tmp_path / "metrics_exact.db"
    upload_dir = tmp_path / "uploads_m"
    monkeypatch.setenv("CAMPUSPULSE_DB_PATH", str(db_file))
    monkeypatch.setenv("CAMPUSPULSE_UPLOAD_DIR", str(upload_dir))
    init_db()

    now = datetime.now(timezone.utc)
    # Seed 2 users + 3 deterministic tickets directly to verify exact math
    with get_db() as conn:
        from app.auth import hash_password

        pw = hash_password(DEMO_PASSWORD)
        conn.execute(
            "INSERT INTO users VALUES ('U-ADM', 'Admin', 'adm@rathinam.in', ?, 'admin', 'Administration', '', ?)",
            (pw, now.isoformat()),
        )
        conn.execute(
            "INSERT INTO users VALUES ('U-TEC', 'Tech', 'tec@rathinam.in', ?, 'technician', 'CSE (AI&ML)', '', ?)",
            (pw, now.isoformat()),
        )
        # Ticket 1: Resolved in 60 mins, SLA deadline 120 mins (Met SLA)
        t1_c = now - timedelta(minutes=100)
        t1_r = now - timedelta(minutes=40)
        t1_s = t1_c + timedelta(minutes=120)
        conn.execute(
            "INSERT INTO tickets VALUES ('TKT-1','A','Desc A','Hardware','Critical','Loc A','CSE (AI&ML)','U-ADM','U-TEC','Resolved',?,1,?,?)",
            (t1_s.isoformat(), t1_c.isoformat(), t1_r.isoformat()),
        )
        conn.execute(
            "INSERT INTO resolutions VALUES ('R-1','TKT-1','U-TEC','Fixed',?)",
            (t1_r.isoformat(),),
        )
        # Ticket 2: Resolved in 180 mins, SLA deadline 120 mins (Missed SLA)
        t2_c = now - timedelta(minutes=200)
        t2_r = now - timedelta(minutes=20)
        t2_s = t2_c + timedelta(minutes=120)
        conn.execute(
            "INSERT INTO tickets VALUES ('TKT-2','B','Desc B','Software','Critical','Loc B','CSE (AI&ML)','U-ADM','U-TEC','Resolved',?,1,?,?)",
            (t2_s.isoformat(), t2_c.isoformat(), t2_r.isoformat()),
        )
        conn.execute(
            "INSERT INTO resolutions VALUES ('R-2','TKT-2','U-TEC','Fixed late',?)",
            (t2_r.isoformat(),),
        )
        # Ticket 3: Open, within SLA (deadline +6h)
        t3_c = now - timedelta(minutes=10)
        t3_s = t3_c + timedelta(hours=6)
        conn.execute(
            "INSERT INTO tickets VALUES ('TKT-3','C','Desc C','Network','High','Loc C','ECE','U-ADM',NULL,'Open',?,1,?,?)",
            (t3_s.isoformat(), t3_c.isoformat(), t3_c.isoformat()),
        )

    with TestClient(app) as tc:
        headers = _login_headers(tc, "adm@rathinam.in")
        resp = tc.get("/dashboard/metrics", headers=headers)
        assert resp.status_code == 200
        m = resp.json()

        assert m["total_tickets"] == 3
        assert m["open_tickets"] == 1
        assert m["resolved_tickets"] == 2
        assert m["avg_resolution_minutes"] == 120.0  # (60 + 180) / 2
        assert m["avg_resolution_hours"] == 2.0
        # 1 resolved met SLA + 1 active within SLA = 2 / 3 = 66.67%
        assert m["sla_compliance_pct"] == 66.67
        assert m["resolved_sla_compliance_pct"] == 50.0


def test_t13_unknown_ticket_id_returns_404(client: TestClient):
    """T13: Unknown ticket ID returns HTTP 404 across read and mutation endpoints."""
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")
    assert client.get("/tickets/TKT-9999", headers=admin_headers).status_code == 404
    assert (
        client.patch("/tickets/TKT-9999/assign", headers=admin_headers, json={"technician_id": "USR-TECH-01"}).status_code
        == 404
    )
    assert (
        client.patch(
            "/tickets/TKT-9999/status",
            headers=admin_headers,
            json={"status": "Open", "reason": "N/A"},
        ).status_code
        == 404
    )


def test_t14_concurrent_assignment_conflict_returns_409(client: TestClient):
    """T14: Two concurrent admin assignments on the same Open ticket yield one 200 and one 409."""
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")

    def attempt_assign(tech_id: str) -> int:
        r = client.patch(
            "/tickets/TKT-102/assign",
            headers=admin_headers,
            json={"technician_id": tech_id, "version": 1},
        )
        return r.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(attempt_assign, ["USR-TECH-01", "USR-TECH-02"]))

    assert sorted(results) == [200, 409], f"Expected [200, 409], got {results}"

    detail = client.get("/tickets/TKT-102", headers=admin_headers).json()
    assign_events = [h for h in detail["history"] if h["new_status"] == "Assigned"]
    assert len(assign_events) == 1


def test_extra_rbac_visibility_return_feedback_and_append_only_audit(client: TestClient):
    """Verify privacy isolation (403), Admin Return-to-Open with mandatory reason, feedback, and append-only DB trigger."""
    rep1_headers = _login_headers(client, "aarav.nair@rathinam.in")
    admin_headers = _login_headers(client, "meenakshi.v@rathinam.in")

    # TKT-103 belongs to Dr. Kavitha S (USR-REP-02) -> Aarav (USR-REP-01) gets 403
    assert client.get("/tickets/TKT-103", headers=rep1_headers).status_code == 403

    # Admin return without reason -> 400
    assert (
        client.patch("/tickets/TKT-103/status", headers=admin_headers, json={"status": "Open", "reason": ""}).status_code
        == 400
    )

    # Admin return with valid reason -> 200, clears technician_id
    ret = client.patch(
        "/tickets/TKT-103/status",
        headers=admin_headers,
        json={"status": "Open", "reason": "Reallocating to ECE AV team"},
    )
    assert ret.status_code == 200
    assert ret.json()["status"] == "Open"
    assert ret.json()["technician_id"] is None

    # Reporter feedback on resolved TKT-107 (belongs to Aarav)
    fb = client.post(
        "/tickets/TKT-107/feedback",
        headers=rep1_headers,
        json={"rating": 4, "comment": "Boots cleanly now", "issue_persists": False},
    )
    assert fb.status_code == 200
    assert fb.json()["feedback"]["rating"] == 4

    # QR resolver check
    qr = client.get("/qr/resolve/QR-CSE-AI-12", headers=rep1_headers)
    assert qr.status_code == 200
    assert qr.json()["department"] == "CSE (AI&ML)"

    # 3D Digital Twin synchronized state endpoint (respects RBAC can_open while exposing zone health)
    twin_rep = client.get("/campus/twin-state", headers=rep1_headers)
    assert twin_rep.status_code == 200
    twin_data = twin_rep.json()
    assert len(twin_data["zones"]) == 6
    assert len(twin_data["assets"]) == 6
    # Verify TKT-103 (owned by Dr. Kavitha S) has can_open=False for Aarav Nair
    aud_zone = next(z for z in twin_data["zones"] if z["zone_id"] == "main-auditorium")
    assert any(t["ticket_id"] == "TKT-103" and t["can_open"] is False for t in aud_zone["tickets"])

    # Append-only trigger blocks UPDATE/DELETE on ticket_history
    with get_db() as conn:
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute("UPDATE ticket_history SET note = 'tampered'")
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            conn.execute("DELETE FROM ticket_history")
