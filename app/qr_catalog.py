"""Pre-registered QR Workstation & Lab Asset Tag catalog for Rathinam Technical Campus."""

from __future__ import annotations

QR_ASSET_CATALOG: list[dict[str, str]] = [
    {
        "qr_code": "QR-CSE-AI-12",
        "asset_name": "Deep Learning GPU Workstation #12 (RTX 4090)",
        "location": "CSE AI Lab - Rig 12",
        "department": "CSE (AI&ML)",
        "category": "Hardware",
        "building": "Academic Block A • Floor 2",
    },
    {
        "qr_code": "QR-CSE-AI-08",
        "asset_name": "AI Inference Workstation #08",
        "location": "CSE AI Lab - Rig 08",
        "department": "CSE (AI&ML)",
        "category": "Software",
        "building": "Academic Block A • Floor 2",
    },
    {
        "qr_code": "QR-NET-RACK-B",
        "asset_name": "Cisco Catalyst Core Distribution Rack B",
        "location": "Networking Lab - Rack B",
        "department": "CSE (AI&ML)",
        "category": "Network",
        "building": "Academic Block A • Floor 3",
    },
    {
        "qr_code": "QR-ECE-EMB-04",
        "asset_name": "Tektronix DSO & FPGA Bench #04",
        "location": "ECE Embedded Lab - Bench 04",
        "department": "ECE",
        "category": "Hardware",
        "building": "ECE Block • Floor 1",
    },
    {
        "qr_code": "QR-AUD-AV-01",
        "asset_name": "Main Auditorium Podium AV & HDMI Matrix",
        "location": "Main Auditorium",
        "department": "Facilities",
        "category": "Hardware",
        "building": "Central Block • Ground Floor",
    },
    {
        "qr_code": "QR-LIB-SRV-01",
        "asset_name": "Library Server Room Precision Cooling & UPS",
        "location": "Library Server Room",
        "department": "Facilities",
        "category": "Facility",
        "building": "Central Library • Annex",
    },
]

QR_CATALOG_BY_CODE = {item["qr_code"]: item for item in QR_ASSET_CATALOG}


def resolve_qr_code(code: str) -> dict[str, str] | None:
    """Look up a registered QR code or parse structured QR-<DEPT>-<ASSET> tags."""
    normalized = code.strip().upper()
    if normalized in QR_CATALOG_BY_CODE:
        return QR_CATALOG_BY_CODE[normalized]

    # Dynamic fallback for freshly printed QR tags formatted as QR-<DEPT>-<LOCATION>
    if normalized.startswith("QR-") and len(normalized.split("-")) >= 3:
        parts = normalized.split("-", 2)
        dept_key = parts[1]
        asset_suffix = parts[2].replace("-", " ").title()
        dept_map = {
            "CSE": ("CSE (AI&ML)", "CSE AI Lab", "Hardware"),
            "NET": ("CSE (AI&ML)", "Networking Lab", "Network"),
            "ECE": ("ECE", "ECE Embedded Lab", "Hardware"),
            "FAC": ("Facilities", "Main Auditorium", "Facility"),
            "LIB": ("Facilities", "Library Server Room", "Facility"),
        }
        dept, lab, cat = dept_map.get(dept_key, ("Facilities", f"{dept_key} Block", "Facility"))
        return {
            "qr_code": normalized,
            "asset_name": f"Tagged Asset ({asset_suffix})",
            "location": f"{lab} - {asset_suffix}",
            "department": dept,
            "category": cat,
            "building": "Rathinam Technical Campus",
        }
    return None
