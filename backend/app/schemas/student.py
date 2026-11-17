"""Student profile schemas."""

from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel


class StudentCreate(BaseModel):
    """Create student profile (used internally during registration)."""
    full_name: str
    student_id: str
    phone: Optional[str] = None
    team_id: Optional[int] = None
    role_id: Optional[int] = None


class StudentUpdate(BaseModel):
    """Update student profile fields."""
    full_name: Optional[str] = None
    phone: Optional[str] = None
    team_id: Optional[int] = None
    role_id: Optional[int] = None


class StudentResponse(BaseModel):
    """Student profile response."""
    id: int
    user_id: int
    full_name: str
    student_id: str
    phone: Optional[str] = None
    team_id: Optional[int] = None
    role_id: Optional[int] = None
    email: Optional[str] = None
    account_status: Optional[str] = None
    enrolled_domains: Optional[List[dict]] = []
    created_at: datetime

    model_config = {"from_attributes": True}


class StudentCSVRow(BaseModel):
    """Single row from student CSV import."""
    full_name: str
    student_id: str
    email: str
    phone: Optional[str] = None
    team_name: Optional[str] = None


class CSVImportResult(BaseModel):
    """Result of CSV import operation."""
    total_rows: int
    successful: int
    failed: int
    errors: List[dict]
