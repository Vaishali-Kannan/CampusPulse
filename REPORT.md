# CampusPulse OS — Smart Campus & Lab Resource Issue Tracker
**Event:** IT HAPPENS @ RAALE #15 (3-Hour Engineering Hackathon)  
**Target Campus:** Rathinam Technical Campus (RAALE)

---

## 1. What We Built
**CampusPulse OS** is a zero-friction, full-stack campus and laboratory resource issue tracking system built with **FastAPI**, **SQLite (WAL mode + strict ACID transactions)**, **Pydantic v2**, and a responsive **Mission Control Single-Page Application (SPA)** served directly by FastAPI at `/` with zero Node.js/npm build step.

### Core & Competitive Capabilities
- **Role-Based Mission Control Workspaces:** Tailored dashboards and 1-click Demo Login switching for **Reporters** (Student & Faculty), **Technicians** (`CSE (AI&ML)`, `ECE`, `Facilities`), and **Admin** (`Administration`).
- **Strict Server-Side State Machine & RBAC:** Enforces `Open → Assigned → In Progress → Resolved` (plus Admin-only `Assigned/In Progress → Open` return with mandatory reason) at the API/service layer.
- **Optimistic & Transaction-Safe Concurrency Control:** Uses `BEGIN IMMEDIATE` transactions paired with `version` checks (`WHERE ticket_id = ? AND status = 'Open' AND version = ?`) so simultaneous admin assignments resolve cleanly with `200 OK` for the winner and `409 Conflict` for the loser.
- **Hardened Image Attachment Pipeline:** Validates `.jpg`, `.jpeg`, `.png`, and `.webp` uploads by file extension, MIME type, binary magic-byte signatures, and a strict `5 MB` limit (`HTTP 400` on invalid/oversized files).
- **Non-Blocking Duplicate Radar:** `GET /tickets/duplicate-check` scans active tickets (`Open`, `Assigned`, `In Progress`) by normalized campus location and category + keyword overlap, surfacing clickable warning matches before submission.
- **QR Workstation Tag Generator & Scanner Simulator:** Slide-over drawer to scan/simulate workstation QR codes (e.g. `QR-CSE-AI-12`) to auto-fill `location`, `department`, and `category`, or print new campus asset stickers.
- **Smart Technician Load-Balancer:** Admin assignment modal ranks technicians by department match and lowest active workload (`Assigned` + `In Progress`), highlighting the **Best Match / Lowest Load** candidate.
- **Live SLA Countdown & Breach Radar:** Client-side 1-second live SLA countdown badges (`On Track`, `At Risk < 30m`, `BREACHED`) synced with server-computed SLA deadlines and an `SLA Breached Only` filter.
- **Interactive Lab & Campus Health Matrix + Chart.js Analytics:** Live Green/Amber/Red zone cards (`CSE AI Lab`, `Networking Lab`, `Main Auditorium`, `Library Server Room`, `ECE Embedded Lab`, `Rathinam Innovation Hub`) alongside Category, Priority, and Technician Workload charts.
- **Post-Resolution Reporter Feedback & Persist Flag:** Reporters can rate resolved fixes (1–5 stars), add feedback comments, and flag `issue_persists` to alert command staff.

---

## 2. Roles & Permissions

Seeded Rathinam Technical Campus demo personas (password for all demo accounts: `CampusPulse@2026`):

| User ID | Name | Email | Role | Department |
| :--- | :--- | :--- | :--- | :--- |
| `USR-REP-01` | Aarav Nair | `aarav.nair@rathinam.in` | `reporter` | `CSE (AI&ML)` |
| `USR-REP-02` | Dr. Kavitha S | `kavitha.s@rathinam.in` | `reporter` | `ECE` |
| `USR-TECH-01` | Karthik M | `karthik.m@rathinam.in` | `technician` | `CSE (AI&ML)` |
| `USR-TECH-02` | Priya R | `priya.r@rathinam.in` | `technician` | `ECE` |
| `USR-TECH-03` | Rajesh K | `rajesh.k@rathinam.in` | `technician` | `Facilities` |
| `USR-ADM-01` | Meenakshi V | `meenakshi.v@rathinam.in` | `admin` | `Administration` |

### Server-Side Permission Matrix

| Action / Endpoint | Reporter | Technician | Admin |
| :--- | :--- | :--- | :--- |
| `POST /tickets` (Create ticket) | Allowed | Allowed | Allowed |
| `GET /tickets` (List tickets) | Own tickets only | Assigned tickets only | All campus tickets |
| `GET /tickets/{id}` (Ticket detail) | Own ticket (`403` otherwise) | Assigned ticket (`403` otherwise) | All tickets |
| `GET /tickets/duplicate-check` | Allowed (summary metadata) | Allowed | Allowed |
| `POST /tickets/{id}/attachments` | Own ticket (`403` otherwise) | Assigned ticket (`403` otherwise) | Allowed |
| `PATCH /tickets/{id}/assign` | `403 Forbidden` | `403 Forbidden` | Allowed (`Open → Assigned`) |
| `PATCH /tickets/{id}/status` (`→ In Progress`) | `403 Forbidden` | Assigned technician only | Allowed (override) |
| `PATCH /tickets/{id}/status` (`→ Resolved`) | `403 Forbidden` | Assigned technician only | `403 Forbidden` |
| `PATCH /tickets/{id}/status` (`→ Open` return) | `403 Forbidden` | `403 Forbidden` | Allowed (mandatory `reason`) |
| `POST /tickets/{id}/feedback` | Ticket reporter (on `Resolved`) | `403 Forbidden` | Allowed |

---

## 3. Data Model

Defined in `app/database.py` with `PRAGMA foreign_keys = ON` and SQLite WAL mode:

1. **`users`**: `user_id` (PK), `name`, `email` (UNIQUE), `password_hash` (PBKDF2-HMAC-SHA256), `role` (`reporter`/`technician`/`admin`), `department`, `persona_label`, `created_at`.
2. **`ticket_seq`**: Singleton atomic counter (`id = 1`, `next_num`) generating sequential `TKT-101`, `TKT-102`, ... IDs inside `BEGIN IMMEDIATE`.
3. **`tickets`**: `ticket_id` (PK), `title`, `description`, `category` (`Hardware`, `Software`, `Network`, `Facility`), `priority` (`Low`, `Medium`, `High`, `Critical`), `location`, `department`, `reporter_id` (FK), `technician_id` (nullable FK), `status` (`Open`, `Assigned`, `In Progress`, `Resolved`), `sla_deadline`, `version` (integer optimistic lock), `created_at`, `updated_at`.
4. **`attachments`**: `attachment_id` (PK), `ticket_id` (FK), `file_name`, `file_type`, `file_path`, `file_size`, `uploaded_at`.
5. **`ticket_history`**: `history_id` (PK), `ticket_id` (FK), `changed_by` (FK), `old_status`, `new_status`, `note`, `changed_at`. Protected at the database level by `BEFORE UPDATE` and `BEFORE DELETE` triggers (`trg_ticket_history_no_update`, `trg_ticket_history_no_delete`) enforcing strict append-only immutability.
6. **`resolutions`**: `resolution_id` (PK), `ticket_id` (FK), `technician_id` (FK), `resolution_note`, `resolved_at`.
7. **`ticket_feedback`**: `feedback_id` (PK), `ticket_id` (UNIQUE FK), `reporter_id` (FK), `rating` (1–5), `comment`, `issue_persists` (0/1), `created_at`.

---

## 4. Ticket Workflow

```text
[Create POST /tickets]
         │ (sets priority SLA: Critical 2h, High 6h, Medium 24h, Low 48h)
         ▼
      [Open] ◄───────────────────────────────────────────┐
         │                                               │
         │ PATCH /tickets/{id}/assign (Admin only)       │ PATCH /tickets/{id}/status -> Open
         │ Atomic version check -> 200 or 409 Conflict   │ (Admin only + mandatory reason)
         ▼                                               │
    [Assigned] ──────────────────────────────────────────┤
         │                                               │
         │ PATCH /tickets/{id}/status -> In Progress     │
         │ (Assigned Technician / Admin)                 │
         ▼                                               │
   [In Progress] ────────────────────────────────────────┘
         │
         │ PATCH /tickets/{id}/status -> Resolved
         │ (Assigned Technician only + mandatory resolution_note)
         ▼
    [Resolved] ──► [Optional POST /tickets/{id}/feedback (1–5 stars + persist flag)]
```

---

## 5. Dashboard Metrics Formulas

Implemented in `app/services.py` (`get_dashboard_metrics`):

- **`open_tickets`**:
  $$\text{open\_tickets} = \text{count}(\text{status} \in \{\text{Open}, \text{Assigned}, \text{In Progress}\})$$
- **`resolved_tickets`**:
  $$\text{resolved\_tickets} = \text{count}(\text{status} = \text{Resolved})$$
- **`avg_resolution_minutes`** (and `avg_resolution_hours = avg_resolution_minutes / 60`):
  $$\text{avg\_resolution\_minutes} = \frac{1}{N_{\text{res}}} \sum_{i=1}^{N_{\text{res}}} \max\left(0, \frac{\text{resolved\_at}_i - \text{created\_at}_i}{60\text{s}}\right)$$
  (Returns `0.0` when $N_{\text{res}} = 0$.)
- **`sla_compliance_pct`** (overall campus SLA compliance across all tickets; `100.0` if total = 0):
  $$\text{sla\_compliance\_pct} = \text{round}\left(\frac{N_{\text{resolved\_on\_time}} + N_{\text{active\_within\_sla}}}{N_{\text{total}}} \times 100, 2\right)$$
  where a resolved ticket meets SLA iff $\text{resolved\_at} \le \text{sla\_deadline}$, and an active ticket is within SLA iff $\text{now} \le \text{sla\_deadline}$.
- **`resolved_sla_compliance_pct`**:
  $$\text{resolved\_sla\_compliance\_pct} = \text{round}\left(\frac{N_{\text{resolved\_on\_time}}}{N_{\text{resolved}}} \times 100, 2\right)$$
- **SLA Countdown Classification (`compute_sla_state`)**:
  - `BREACHED`: active ticket with $\text{sla\_deadline} - \text{now} \le 0$
  - `At Risk`: active ticket with $0 < \text{sla\_deadline} - \text{now} \le 1800\text{s}$ (`< 30m`)
  - `On Track`: active ticket with $\text{sla\_deadline} - \text{now} > 1800\text{s}$

---

## 6. Methods & Architecture Decisions

1. **Zero-Build SPA Served by FastAPI:** Serving `app/static/index.html` and `app/static/app.js` directly from FastAPI using Tailwind CDN, Lucide, Chart.js, and QRCode.js removes all Node/bundler overhead so the complete stack launches from one `uvicorn` command.
2. **Direct `sqlite3` with Explicit `BEGIN IMMEDIATE` Transactions:** Rather than relying on implicit ORM autocommit behavior, write paths open explicit `BEGIN IMMEDIATE` transactions with `WAL` journal mode and `busy_timeout = 10000`. Combined with conditional `UPDATE ... WHERE ticket_id = ? AND status = ? AND version = ?` and `cur.rowcount == 1` checks, concurrent assignment races cleanly serialize and return `409 Conflict` to losing requests.
3. **Database-Enforced Append-Only Audit Trail:** SQLite triggers block `UPDATE` and `DELETE` on `ticket_history`, guaranteeing audit integrity even outside application routes.
4. **Dual-Format `POST /tickets` Endpoint:** Inspects `Content-Type` so both JSON API clients (`application/json`) and browser photo uploads (`multipart/form-data`) share the exact same `TicketCreate` Pydantic validation and transactional persistence.
5. **Defense-in-Depth File Validation:** Attachment uploads are verified in memory before touching the DB or disk (extension allowlist + MIME allowlist + binary magic bytes + 5 MB cap), with rollback cleanup if persistence fails.
6. **Zero-Dependency HS256 Auth + PBKDF2:** Password hashing uses `hashlib.pbkdf2_hmac("sha256", ..., 120000)` with 16-byte random salts, and bearer tokens use standard HS256 HMAC-SHA256 signatures verified with `hmac.compare_digest`.

---

## 7. Test Results Table

Executed via `.venv/bin/pytest -v` (`tests/test_workflow.py`) after the final code edit: **15 passed in 0.55s**.

| Test ID | Test Case Name | What Was Verified | Result |
| :--- | :--- | :--- | :--- |
| `T1` | `test_t01_valid_ticket_creation_with_sla_and_attachment` | `POST /tickets` returns `201`, `Open` status, exact 2h Critical SLA, `v1`, PNG attachment saved, initial history entry | **PASSED** |
| `T2` | `test_t02_missing_required_fields_rejected` | `POST /tickets` missing required fields returns `422` | **PASSED** |
| `T3` | `test_t03_invalid_category_rejected` | `POST /tickets` with `"Plumbing"` category returns `422` | **PASSED** |
| `T4` | `test_t04_invalid_and_oversized_photo_rejected` | `.txt` upload, spoofed `.jpg` magic bytes, and `>5MB` PNG all rejected with `400` | **PASSED** |
| `T5` | `test_t05_duplicate_warning_non_blocking` | `GET /tickets/duplicate-check` returns `duplicate_warning: true` with matching `TKT-101` | **PASSED** |
| `T6` | `test_t06_reporter_forbidden_from_assigning` | Reporter calling `PATCH /tickets/TKT-102/assign` returns `403` | **PASSED** |
| `T7` | `test_t07_valid_admin_assignment` | Admin assigns `TKT-102` to `USR-TECH-01` → `200`, `Assigned`, `v2`, history logged | **PASSED** |
| `T8` | `test_t08_assigning_to_non_technician_rejected` | Admin assigning to reporter or admin returns `400` | **PASSED** |
| `T9` | `test_t09_valid_status_progression_end_to_end` | Full `Open → Assigned → In Progress → Resolved` lifecycle + `Resolution` + 4 history rows | **PASSED** |
| `T10` | `test_t10_invalid_status_jump_open_to_resolved` | `Open → Resolved` and `Assigned → Resolved` jumps rejected (`400`/`403`) | **PASSED** |
| `T11` | `test_t11_resolve_without_resolution_note_rejected` | Blank `resolution_note` on `In Progress → Resolved` returns `400` | **PASSED** |
| `T12` | `test_t12_exact_dashboard_metrics_calculation` | Deterministic 3-ticket fixture confirms `open=1`, `resolved=2`, `avg_resolution_minutes=120.0`, `sla_compliance_pct=66.67` | **PASSED** |
| `T13` | `test_t13_unknown_ticket_id_returns_404` | Unknown `TKT-9999` returns `404` across `GET`, `/assign`, and `/status` | **PASSED** |
| `T14` | `test_t14_concurrent_assignment_conflict_returns_409` | Two concurrent `ThreadPoolExecutor` admin assigns on `TKT-102` produce `[200, 409]` and 1 history row | **PASSED** |
| `Extra` | `test_extra_rbac_visibility_return_feedback_and_append_only_audit` | Reporter cross-access `403`, Admin return-to-open validation, feedback, QR resolve, append-only SQLite trigger enforcement | **PASSED** |

---

## 8. Team Ownership

| Role / Track | Responsibility |
| :--- | :--- |
| **Backend & Concurrency Lead** | FastAPI routes, SQLite WAL schema, `BEGIN IMMEDIATE` optimistic locking, SLA engine, file signature validation |
| **Frontend & UX Lead** | Mission Control dark/light SPA, live SLA countdowns, Smart Load-Balancer UI, Lab Health Matrix, Chart.js analytics, QR Scanner/Tag Generator |
| **QA & Verification Lead** | Automated `pytest` + `httpx` workflow suite (`T1`–`T14`), RBAC & concurrency race testing, `REPORT.md` documentation |

---

## 9. Limitations & Next Steps
- **QR Camera Feed:** The QR drawer currently provides a code scanner simulator + printable QR generator (`qrcodejs`) rather than live WebRTC camera decoding (`jsQR` / `BarcodeDetector` can be plugged directly into `simulateQrScan()`).
- **Single-Node SQLite Persistence:** Ideal for campus-scale hackathon/department deployment; scaling to multi-instance cloud replicas would swap `app/database.py` to PostgreSQL with `SELECT ... FOR UPDATE` / optimistic `version` locking.
- **Realtime Push Notifications:** Currently uses explicit Sync + 1-second client SLA ticks; adding WebSockets or Server-Sent Events (SSE) would push instant ticket assignment alerts to technicians.
- **Demo Secret Configuration:** Production deployments should inject `CAMPUSPULSE_SECRET_KEY` via environment variable and disable or guard `/auth/demo-users`.

---

## 10. Exact How-To-Run Instructions

### Option A — Using the Created Virtual Environment (Recommended)
```bash
cd "/Users/vaishalikannan/It Happens"
.venv/bin/uvicorn app.main:app --reload
```
Open **[http://127.0.0.1:8000](http://127.0.0.1:8000)** in your browser (or visit `/docs` for interactive Swagger API docs).

### Option B — Fresh Environment Setup (Python 3.11+)
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### Run the Automated Test Suite
```bash
.venv/bin/pytest -v
```
