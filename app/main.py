"""FastAPI application entry point for CampusPulse OS."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, Query, Request, UploadFile, status
from fastapi.exceptions import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from starlette.datastructures import UploadFile as StarletteUploadFile

from app.auth import create_access_token, get_current_user, require_roles, verify_password
from app.database import get_db, init_db
from app.models import (
    AssignTicketRequest,
    FeedbackRequest,
    LoginRequest,
    LoginResponse,
    TicketCreate,
    UpdateStatusRequest,
    UserSummary,
)
from app.qr_catalog import QR_ASSET_CATALOG, resolve_qr_code
from app.seed import DEMO_PASSWORD, seed_database
from app.services import (
    add_ticket_attachment,
    assign_ticket_atomic,
    check_duplicate_tickets,
    create_ticket_record,
    get_attachment_file,
    get_campus_health_matrix,
    get_campus_twin_state,
    get_dashboard_metrics,
    get_technician_workloads,
    get_ticket_detail,
    list_tickets_for_user,
    submit_ticket_feedback,
    transition_ticket_status,
    validate_upload_file,
)

STATIC_DIR = Path(__file__).resolve().parent / "static"
_db_ready_lock_flag = {"done": False, "db_path": None}


def ensure_db_ready() -> None:
    """Idempotently initialize schema and seed data (supports both ASGI lifespan and Vercel serverless)."""
    from app.database import get_db_path

    current_path = str(get_db_path())
    if _db_ready_lock_flag["done"] and _db_ready_lock_flag["db_path"] == current_path:
        return
    init_db()
    seed_database()
    _db_ready_lock_flag["done"] = True
    _db_ready_lock_flag["db_path"] = current_path


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_db_ready()
    yield


app = FastAPI(
    title="CampusPulse OS — Smart Campus & Lab Resource Issue Tracker",
    version="1.0.0",
    description="Mission-control campus & lab resource issue tracking system for IT HAPPENS @ RAALE #15.",
    lifespan=lifespan,
)


@app.middleware("http")
async def ensure_ready_middleware(request: Request, call_next):
    ensure_db_ready()
    return await call_next(request)

_default_cors = [
    "capacitor://localhost",
    "ionic://localhost",
    "http://localhost",
    "https://localhost",
    "http://127.0.0.1:8000",
    "http://localhost:8000",
    "http://10.0.2.2:8000",
]
_extra_cors = [o.strip() for o in os.environ.get("CAMPUSPULSE_CORS_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_default_cors + _extra_cors,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+)(:\d+)?$|^https://[a-zA-Z0-9.-]+\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
def serve_spa():
    index_path = STATIC_DIR / "index.html"
    return FileResponse(str(index_path))


@app.get("/health")
def health_check():
    with get_db() as conn:
        conn.execute("SELECT 1").fetchone()
    return {"status": "ok", "service": "CampusPulse OS", "database": "sqlite-wal"}


@app.get("/auth/demo-users")
def list_demo_users():
    """Return seeded campus personas for 1-click live demo role switching."""
    with get_db() as conn:
        rows = conn.execute(
            "SELECT user_id, name, email, role, department, persona_label FROM users ORDER BY role, name"
        ).fetchall()
    return {
        "demo_password": DEMO_PASSWORD,
        "users": [dict(r) for r in rows],
    }


@app.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest):
    with get_db() as conn:
        row = conn.execute(
            "SELECT user_id, name, email, password_hash, role, department, persona_label FROM users WHERE LOWER(email) = LOWER(?)",
            (payload.email,),
        ).fetchone()
    if not row or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid campus email or password",
        )
    user = UserSummary(
        user_id=row["user_id"],
        name=row["name"],
        email=row["email"],
        role=row["role"],
        department=row["department"],
        persona_label=row["persona_label"],
    )
    token = create_access_token(user)
    return LoginResponse(access_token=token, user=user)


@app.get("/auth/me", response_model=UserSummary)
def get_me(current_user: UserSummary = Depends(get_current_user)):
    return current_user


@app.get("/qr/catalog")
def get_qr_catalog(current_user: UserSummary = Depends(get_current_user)):
    return {"assets": QR_ASSET_CATALOG}


@app.get("/qr/resolve/{code}")
def resolve_qr(code: str, current_user: UserSummary = Depends(get_current_user)):
    asset = resolve_qr_code(code)
    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unrecognized QR code '{code}'. Expected format like QR-CSE-AI-12.",
        )
    return asset


@app.get("/technicians/workload")
def technician_workload(
    department: Optional[str] = Query(default=None),
    current_user: UserSummary = Depends(get_current_user),
):
    return {"technicians": get_technician_workloads(department)}


@app.get("/campus/health-matrix")
def campus_health_matrix(current_user: UserSummary = Depends(get_current_user)):
    return {"zones": get_campus_health_matrix()}


@app.get("/campus/twin-state")
def campus_twin_state(current_user: UserSummary = Depends(get_current_user)):
    return get_campus_twin_state(current_user)


@app.get("/dashboard/metrics")
def dashboard_metrics(current_user: UserSummary = Depends(get_current_user)):
    return get_dashboard_metrics()


@app.get("/tickets/duplicate-check")
def duplicate_check(
    location: str = Query(default="", min_length=0),
    category: Optional[str] = Query(default=None),
    title: Optional[str] = Query(default=None),
    current_user: UserSummary = Depends(get_current_user),
):
    return check_duplicate_tickets(location=location, category=category, title=title)


@app.post("/tickets", status_code=status.HTTP_201_CREATED)
async def create_ticket(
    request: Request,
    current_user: UserSummary = Depends(get_current_user),
):
    """Create a ticket from either application/json or multipart/form-data (with optional image)."""
    content_type = (request.headers.get("content-type") or "").lower()
    validated_attachment = None

    if "multipart/form-data" in content_type:
        form = await request.form()
        raw_data = {
            "title": form.get("title", ""),
            "description": form.get("description", ""),
            "category": form.get("category", ""),
            "priority": form.get("priority", ""),
            "location": form.get("location", ""),
            "department": form.get("department", ""),
        }
        maybe_file = form.get("file")
        if isinstance(maybe_file, StarletteUploadFile) and maybe_file.filename:
            validated_attachment = await validate_upload_file(maybe_file)
    else:
        try:
            raw_data = await request.json()
            if not isinstance(raw_data, dict):
                raise ValueError("JSON body must be an object")
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JSON request body") from exc

    try:
        payload = TicketCreate(**raw_data)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail=exc.errors()) from exc

    return create_ticket_record(payload, current_user, validated_attachment)


@app.get("/tickets")
def list_tickets(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    department: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    overdue_only: bool = Query(default=False),
    current_user: UserSummary = Depends(get_current_user),
):
    tickets = list_tickets_for_user(
        current_user=current_user,
        status_filter=status_filter,
        priority_filter=priority,
        category_filter=category,
        department_filter=department,
        search=search,
        overdue_only=overdue_only,
    )
    return {"tickets": tickets, "count": len(tickets)}


@app.get("/tickets/{ticket_id}")
def get_ticket(ticket_id: str, current_user: UserSummary = Depends(get_current_user)):
    return get_ticket_detail(ticket_id, current_user)


@app.patch("/tickets/{ticket_id}/assign")
def assign_ticket(
    ticket_id: str,
    payload: AssignTicketRequest,
    admin_user: UserSummary = Depends(require_roles("admin")),
):
    return assign_ticket_atomic(ticket_id, payload, admin_user)


@app.patch("/tickets/{ticket_id}/status")
def update_status(
    ticket_id: str,
    payload: UpdateStatusRequest,
    current_user: UserSummary = Depends(get_current_user),
):
    return transition_ticket_status(ticket_id, payload, current_user)


@app.post("/tickets/{ticket_id}/attachments", status_code=status.HTTP_201_CREATED)
async def upload_attachment(
    ticket_id: str,
    file: UploadFile = File(...),
    current_user: UserSummary = Depends(get_current_user),
):
    validated = await validate_upload_file(file)
    return add_ticket_attachment(ticket_id, current_user, validated)


@app.get("/tickets/{ticket_id}/attachments/{attachment_id}")
def download_attachment(
    ticket_id: str,
    attachment_id: str,
    current_user: UserSummary = Depends(get_current_user),
):
    path, media_type, file_name = get_attachment_file(ticket_id, attachment_id, current_user)
    return FileResponse(path=str(path), media_type=media_type, filename=file_name)


@app.post("/tickets/{ticket_id}/feedback")
def post_feedback(
    ticket_id: str,
    payload: FeedbackRequest,
    current_user: UserSummary = Depends(get_current_user),
):
    return submit_ticket_feedback(ticket_id, payload, current_user)
