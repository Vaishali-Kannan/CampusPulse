"""Pydantic validation schemas and domain enumerations for CampusPulse OS."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator

UserRole = Literal["reporter", "technician", "admin"]
TicketCategory = Literal["Hardware", "Software", "Network", "Facility"]
TicketPriority = Literal["Low", "Medium", "High", "Critical"]
TicketStatus = Literal["Open", "Assigned", "In Progress", "Resolved"]

SLA_HOURS_BY_PRIORITY: dict[str, int] = {
    "Critical": 2,
    "High": 6,
    "Medium": 24,
    "Low": 48,
}


def _strip_required(value: str, field_name: str, min_len: int) -> str:
    cleaned = value.strip()
    if len(cleaned) < min_len:
        raise ValueError(f"{field_name} must be at least {min_len} non-whitespace characters")
    return cleaned


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserSummary(BaseModel):
    user_id: str
    name: str
    email: str
    role: UserRole
    department: str
    persona_label: str = ""


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class TicketCreate(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(min_length=5, max_length=4000)
    category: TicketCategory
    priority: TicketPriority
    location: str = Field(min_length=2, max_length=160)
    department: str = Field(min_length=2, max_length=100)

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        return _strip_required(v, "title", 3)

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str) -> str:
        return _strip_required(v, "description", 5)

    @field_validator("location")
    @classmethod
    def validate_location(cls, v: str) -> str:
        return _strip_required(v, "location", 2)

    @field_validator("department")
    @classmethod
    def validate_department(cls, v: str) -> str:
        return _strip_required(v, "department", 2)


class AssignTicketRequest(BaseModel):
    technician_id: str = Field(min_length=1, max_length=64)
    version: Optional[int] = Field(default=None, ge=1)
    note: Optional[str] = Field(default=None, max_length=500)


class UpdateStatusRequest(BaseModel):
    status: TicketStatus
    resolution_note: Optional[str] = Field(default=None, max_length=2000)
    reason: Optional[str] = Field(default=None, max_length=1000)
    note: Optional[str] = Field(default=None, max_length=1000)
    version: Optional[int] = Field(default=None, ge=1)


class FeedbackRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: Optional[str] = Field(default="", max_length=1000)
    issue_persists: bool = False
