"""Realistic Rathinam Technical Campus (RAALE) seed data for CampusPulse OS."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.auth import hash_password
from app.database import get_db, transaction

DEMO_PASSWORD = "CampusPulse@2026"


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def seed_database() -> None:
    """Populate initial campus users and realistic sample tickets if DB is empty."""
    with get_db() as conn:
        existing_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if existing_count > 0:
            return

        now = datetime.now(timezone.utc)
        pw_hash = hash_password(DEMO_PASSWORD)

        users = [
            (
                "USR-REP-01",
                "Aarav Nair",
                "aarav.nair@rathinam.in",
                pw_hash,
                "reporter",
                "CSE (AI&ML)",
                "Student • III Year AI&ML",
                _iso(now - timedelta(days=30)),
            ),
            (
                "USR-REP-02",
                "Dr. Kavitha S",
                "kavitha.s@rathinam.in",
                pw_hash,
                "reporter",
                "ECE",
                "Faculty • Assoc. Professor",
                _iso(now - timedelta(days=30)),
            ),
            (
                "USR-TECH-01",
                "Karthik M",
                "karthik.m@rathinam.in",
                pw_hash,
                "technician",
                "CSE (AI&ML)",
                "Senior Systems & GPU Lab Tech",
                _iso(now - timedelta(days=30)),
            ),
            (
                "USR-TECH-02",
                "Priya R",
                "priya.r@rathinam.in",
                pw_hash,
                "technician",
                "ECE",
                "Network & Embedded Systems Tech",
                _iso(now - timedelta(days=30)),
            ),
            (
                "USR-TECH-03",
                "Rajesh K",
                "rajesh.k@rathinam.in",
                pw_hash,
                "technician",
                "Facilities",
                "Campus Electrical & HVAC Engineer",
                _iso(now - timedelta(days=30)),
            ),
            (
                "USR-ADM-01",
                "Meenakshi V",
                "meenakshi.v@rathinam.in",
                pw_hash,
                "admin",
                "Administration",
                "Campus Operations Command Lead",
                _iso(now - timedelta(days=30)),
            ),
        ]

        # Realistic campus incidents spanning Open, Assigned, In Progress, Resolved
        tickets = [
            {
                "ticket_id": "TKT-101",
                "title": "CUDA driver mismatch on Deep Learning Rig 12",
                "description": "PyTorch reports CUDA initialization error 804 after overnight OS security patch on Rig 12. Students cannot run model training.",
                "category": "Software",
                "priority": "High",
                "location": "CSE AI Lab - Rig 12",
                "department": "CSE (AI&ML)",
                "reporter_id": "USR-REP-01",
                "technician_id": "USR-TECH-01",
                "status": "In Progress",
                "created_at": now - timedelta(hours=3, minutes=10),
                "sla_hours": 6,
                "version": 3,
                "history": [
                    ("USR-REP-01", None, "Open", "Ticket created via QR scan (QR-CSE-AI-12).", timedelta(hours=3, minutes=10)),
                    ("USR-ADM-01", "Open", "Assigned", "Assigned to Karthik M (CSE AI&ML match).", timedelta(hours=2, minutes=50)),
                    ("USR-TECH-01", "Assigned", "In Progress", "Reinstalling NVIDIA driver 550.x and verifying cuDNN.", timedelta(hours=1, minutes=45)),
                ],
            },
            {
                "ticket_id": "TKT-102",
                "title": "Core switch port flapping on Rack B uplink",
                "description": "Packet loss spikes to 38% across benches 1-10 in Networking Lab every 4 minutes; SFP transceiver temperature warning LED is amber.",
                "category": "Network",
                "priority": "Critical",
                "location": "Networking Lab - Rack B",
                "department": "CSE (AI&ML)",
                "reporter_id": "USR-REP-01",
                "technician_id": None,
                "status": "Open",
                "created_at": now - timedelta(hours=1, minutes=38),
                "sla_hours": 2,
                "version": 1,
                "history": [
                    ("USR-REP-01", None, "Open", "Urgent network instability reported during lab assessment.", timedelta(hours=1, minutes=38)),
                ],
            },
            {
                "ticket_id": "TKT-103",
                "title": "Main Auditorium wireless mic receiver & HDMI matrix no signal",
                "description": "Stage podium HDMI output is blank on main LED wall and wireless receiver channel B drops audio intermittently.",
                "category": "Hardware",
                "priority": "Critical",
                "location": "Main Auditorium",
                "department": "Facilities",
                "reporter_id": "USR-REP-02",
                "technician_id": "USR-TECH-03",
                "status": "Assigned",
                "created_at": now - timedelta(hours=2, minutes=20),
                "sla_hours": 2,  # Intentionally BREACHED by 20m for demo SLA Breach Radar!
                "version": 2,
                "history": [
                    ("USR-REP-02", None, "Open", "Reported ahead of afternoon guest lecture.", timedelta(hours=2, minutes=20)),
                    ("USR-ADM-01", "Open", "Assigned", "Escalated to Rajesh K for AV & power check.", timedelta(hours=2, minutes=5)),
                ],
            },
            {
                "ticket_id": "TKT-104",
                "title": "Library Server Room UPS cooling fan rattling & ambient temp 29C",
                "description": "Auxiliary split AC unit in Library Server Room is blowing warm air; rack sensor shows ambient rising from 21C to 29C.",
                "category": "Facility",
                "priority": "High",
                "location": "Library Server Room",
                "department": "Facilities",
                "reporter_id": "USR-REP-02",
                "technician_id": None,
                "status": "Open",
                "created_at": now - timedelta(hours=1, minutes=15),
                "sla_hours": 6,
                "version": 1,
                "history": [
                    ("USR-REP-02", None, "Open", "Thermal alert observed on server room door monitor.", timedelta(hours=1, minutes=15)),
                ],
            },
            {
                "ticket_id": "TKT-105",
                "title": "Oscilloscope CH2 probe calibration drift on Bench 04",
                "description": "Tektronix DSO CH2 shows +0.4V DC offset even with grounded reference input during VLSI signal verification.",
                "category": "Hardware",
                "priority": "Medium",
                "location": "ECE Embedded Lab - Bench 04",
                "department": "ECE",
                "reporter_id": "USR-REP-02",
                "technician_id": "USR-TECH-02",
                "status": "In Progress",
                "created_at": now - timedelta(hours=5),
                "sla_hours": 24,
                "version": 3,
                "history": [
                    ("USR-REP-02", None, "Open", "Reported during ECE III-semester lab.", timedelta(hours=5)),
                    ("USR-ADM-01", "Open", "Assigned", "Assigned to Priya R (ECE specialist).", timedelta(hours=4, minutes=30)),
                    ("USR-TECH-02", "Assigned", "In Progress", "Running self-calibration & inspecting BNC cable impedance.", timedelta(hours=2)),
                ],
            },
            {
                "ticket_id": "TKT-106",
                "title": "FPGA Vivado license server timeout on ECE workstations",
                "description": "Floating license checkout fails with FLEXnet error -15 on 6 machines in Embedded Lab.",
                "category": "Software",
                "priority": "High",
                "location": "ECE Embedded Lab - Bench 07",
                "department": "ECE",
                "reporter_id": "USR-REP-02",
                "technician_id": "USR-TECH-02",
                "status": "Resolved",
                "created_at": now - timedelta(hours=18),
                "sla_hours": 6,
                "resolved_at": now - timedelta(hours=15, minutes=40),
                "resolution_note": "Restarted lmgrd license daemon on ece-lic01 and renewed firewall port 2100 exception.",
                "version": 4,
                "history": [
                    ("USR-REP-02", None, "Open", "Vivado unable to reach license server.", timedelta(hours=18)),
                    ("USR-ADM-01", "Open", "Assigned", "Assigned to Priya R.", timedelta(hours=17, minutes=45)),
                    ("USR-TECH-02", "Assigned", "In Progress", "Checking FLEXnet daemon logs on ece-lic01.", timedelta(hours=17)),
                    ("USR-TECH-02", "In Progress", "Resolved", "Restarted lmgrd license daemon on ece-lic01 and renewed firewall port 2100 exception.", timedelta(hours=15, minutes=40)),
                ],
                "feedback": ("USR-REP-02", 5, "Quick fix before our afternoon lab batch started!", 0, timedelta(hours=14)),
            },
            {
                "ticket_id": "TKT-107",
                "title": "Workstation 08 dual-boot GRUB menu corrupted",
                "description": "PC boots straight to grub rescue> prompt after Windows feature update overwrote EFI partition.",
                "category": "Software",
                "priority": "Medium",
                "location": "CSE AI Lab - Rig 08",
                "department": "CSE (AI&ML)",
                "reporter_id": "USR-REP-01",
                "technician_id": "USR-TECH-01",
                "status": "Resolved",
                "created_at": now - timedelta(hours=28),
                "sla_hours": 24,
                "resolved_at": now - timedelta(hours=24, minutes=30),
                "resolution_note": "Restored Ubuntu EFI entry via efibootmgr and locked Windows Fast Startup.",
                "version": 4,
                "history": [
                    ("USR-REP-01", None, "Open", "Rig 08 stuck in grub rescue.", timedelta(hours=28)),
                    ("USR-ADM-01", "Open", "Assigned", "Assigned to Karthik M.", timedelta(hours=27, minutes=20)),
                    ("USR-TECH-01", "Assigned", "In Progress", "Booted live USB to repair EFI boot order.", timedelta(hours=26)),
                    ("USR-TECH-01", "In Progress", "Resolved", "Restored Ubuntu EFI entry via efibootmgr and locked Windows Fast Startup.", timedelta(hours=24, minutes=30)),
                ],
            },
            {
                "ticket_id": "TKT-108",
                "title": "Edusat Wi-Fi AP-04 intermittent auth drops in Innovation Hub",
                "description": "Students on 5GHz SSID experience RADIUS re-authentication loops every 10 minutes.",
                "category": "Network",
                "priority": "Low",
                "location": "Rathinam Innovation Hub",
                "department": "CSE (AI&ML)",
                "reporter_id": "USR-REP-01",
                "technician_id": "USR-TECH-01",
                "status": "Resolved",
                "created_at": now - timedelta(hours=40),
                "sla_hours": 48,
                "resolved_at": now - timedelta(hours=34),
                "resolution_note": "Updated AP-04 firmware and switched channel width to 40MHz to eliminate co-channel interference.",
                "version": 4,
                "history": [
                    ("USR-REP-01", None, "Open", "Wi-Fi drops reported near west wing desks.", timedelta(hours=40)),
                    ("USR-ADM-01", "Open", "Assigned", "Assigned to Karthik M.", timedelta(hours=38)),
                    ("USR-TECH-01", "Assigned", "In Progress", "Inspecting Aruba controller logs.", timedelta(hours=36)),
                    ("USR-TECH-01", "In Progress", "Resolved", "Updated AP-04 firmware and switched channel width to 40MHz to eliminate co-channel interference.", timedelta(hours=34)),
                ],
            },
            {
                "ticket_id": "TKT-109",
                "title": "Lab overhead projector lamp flickering in CSE Seminar Hall",
                "description": "Epson projector dims randomly after 15 minutes and flashes amber lamp indicator.",
                "category": "Hardware",
                "priority": "Low",
                "location": "CSE AI Lab - Projector 01",
                "department": "CSE (AI&ML)",
                "reporter_id": "USR-REP-01",
                "technician_id": None,
                "status": "Open",
                "created_at": now - timedelta(minutes=45),
                "sla_hours": 48,
                "version": 1,
                "history": [
                    ("USR-REP-01", None, "Open", "Reported flickering during project review.", timedelta(minutes=45)),
                ],
            },
        ]

        with transaction(conn, immediate=True):
            conn.executemany(
                """
                INSERT INTO users (user_id, name, email, password_hash, role, department, persona_label, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                users,
            )

            for idx, t in enumerate(tickets, start=1):
                created_dt = t["created_at"]
                sla_dt = created_dt + timedelta(hours=t["sla_hours"])
                updated_dt = t.get("resolved_at") or (now - t["history"][-1][4])
                conn.execute(
                    """
                    INSERT INTO tickets (
                        ticket_id, title, description, category, priority, location, department,
                        reporter_id, technician_id, status, sla_deadline, version, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        t["ticket_id"],
                        t["title"],
                        t["description"],
                        t["category"],
                        t["priority"],
                        t["location"],
                        t["department"],
                        t["reporter_id"],
                        t["technician_id"],
                        t["status"],
                        _iso(sla_dt),
                        t["version"],
                        _iso(created_dt),
                        _iso(updated_dt),
                    ),
                )

                for h_idx, (changed_by, old_st, new_st, note, ago) in enumerate(t["history"], start=1):
                    conn.execute(
                        """
                        INSERT INTO ticket_history (history_id, ticket_id, changed_by, old_status, new_status, note, changed_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            f"HIST-{t['ticket_id']}-{h_idx}",
                            t["ticket_id"],
                            changed_by,
                            old_st,
                            new_st,
                            note,
                            _iso(now - ago),
                        ),
                    )

                if t["status"] == "Resolved":
                    conn.execute(
                        """
                        INSERT INTO resolutions (resolution_id, ticket_id, technician_id, resolution_note, resolved_at)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (
                            f"RES-{t['ticket_id']}",
                            t["ticket_id"],
                            t["technician_id"],
                            t["resolution_note"],
                            _iso(t["resolved_at"]),
                        ),
                    )
                    if "feedback" in t:
                        rep_id, rating, comment, persists, ago = t["feedback"]
                        conn.execute(
                            """
                            INSERT INTO ticket_feedback (feedback_id, ticket_id, reporter_id, rating, comment, issue_persists, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                f"FB-{t['ticket_id']}",
                                t["ticket_id"],
                                rep_id,
                                rating,
                                comment,
                                persists,
                                _iso(now - ago),
                            ),
                        )

            conn.execute("UPDATE ticket_seq SET next_num = 110 WHERE id = 1")
