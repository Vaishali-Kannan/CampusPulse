"""SQLite database configuration, schema initialization, and ACID transaction helpers."""

from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

BASE_DIR = Path(__file__).resolve().parent.parent


def _is_vercel() -> bool:
    return bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))


def get_db_path() -> Path:
    if "CAMPUSPULSE_DB_PATH" in os.environ:
        return Path(os.environ["CAMPUSPULSE_DB_PATH"])
    if _is_vercel():
        return Path("/tmp/campuspulse.db")
    return Path(str(BASE_DIR / "campuspulse.db"))


def get_upload_dir() -> Path:
    if "CAMPUSPULSE_UPLOAD_DIR" in os.environ:
        path = Path(os.environ["CAMPUSPULSE_UPLOAD_DIR"])
    elif _is_vercel():
        path = Path("/tmp/uploads")
    else:
        path = Path(str(BASE_DIR / "uploads"))
    path.mkdir(parents=True, exist_ok=True)
    return path


def create_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(
        str(db_path),
        timeout=30.0,
        isolation_level=None,
        check_same_thread=False,
    )
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA busy_timeout = 10000;")
    return conn


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    conn = create_connection()
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def transaction(conn: sqlite3.Connection, immediate: bool = True) -> Iterator[sqlite3.Connection]:
    """Execute statements inside an explicit ACID transaction."""
    begin_stmt = "BEGIN IMMEDIATE" if immediate else "BEGIN"
    conn.execute(begin_stmt)
    try:
        yield conn
        conn.execute("COMMIT")
    except Exception:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('reporter', 'technician', 'admin')),
    department TEXT NOT NULL,
    persona_label TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_seq (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    next_num INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets (
    ticket_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Hardware', 'Software', 'Network', 'Facility')),
    priority TEXT NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
    location TEXT NOT NULL,
    department TEXT NOT NULL,
    reporter_id TEXT NOT NULL REFERENCES users(user_id),
    technician_id TEXT REFERENCES users(user_id),
    status TEXT NOT NULL CHECK (status IN ('Open', 'Assigned', 'In Progress', 'Resolved')),
    sla_deadline TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_reporter ON tickets(reporter_id);
CREATE INDEX IF NOT EXISTS idx_tickets_technician ON tickets(technician_id);
CREATE INDEX IF NOT EXISTS idx_tickets_department ON tickets(department);
CREATE INDEX IF NOT EXISTS idx_tickets_location ON tickets(location);

CREATE TABLE IF NOT EXISTS attachments (
    attachment_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    uploaded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attachments_ticket ON attachments(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_history (
    history_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
    changed_by TEXT NOT NULL REFERENCES users(user_id),
    old_status TEXT,
    new_status TEXT NOT NULL,
    note TEXT NOT NULL,
    changed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_history_ticket ON ticket_history(ticket_id);

CREATE TRIGGER IF NOT EXISTS trg_ticket_history_no_update
BEFORE UPDATE ON ticket_history
BEGIN
    SELECT RAISE(ABORT, 'ticket_history is strictly append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_ticket_history_no_delete
BEFORE DELETE ON ticket_history
BEGIN
    SELECT RAISE(ABORT, 'ticket_history is strictly append-only');
END;

CREATE TABLE IF NOT EXISTS resolutions (
    resolution_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
    technician_id TEXT NOT NULL REFERENCES users(user_id),
    resolution_note TEXT NOT NULL,
    resolved_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_resolutions_ticket ON resolutions(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_feedback (
    feedback_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL UNIQUE REFERENCES tickets(ticket_id) ON DELETE CASCADE,
    reporter_id TEXT NOT NULL REFERENCES users(user_id),
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    issue_persists INTEGER NOT NULL DEFAULT 0 CHECK (issue_persists IN (0, 1)),
    created_at TEXT NOT NULL
);
"""


def init_db() -> None:
    """Create schema tables, indexes, and append-only triggers idempotently."""
    get_upload_dir()
    with get_db() as conn:
        conn.executescript(SCHEMA_SQL)
        conn.execute("INSERT OR IGNORE INTO ticket_seq (id, next_num) VALUES (1, 101)")
