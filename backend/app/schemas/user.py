"""User and auth schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, EmailStr


class UserCreate(BaseModel):
    """Admin creates a user invitation."""
    email: EmailStr
    role: str = "student"
    full_name: str
    student_id: str


class UserLogin(BaseModel):
    """Login credentials."""
    email: EmailStr
    password: str


class UserResponse(BaseModel):
    """User data returned by API."""
    id: int
    email: str
    full_name: Optional[str] = None
    role: str
    account_status: str
    avatar_url: Optional[str] = None
    last_login: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class InviteStudentResponse(UserResponse):
    """Response returned when inviting a student, including email delivery status."""
    email_sent: bool = False
    email_error: Optional[str] = None
    email_log_id: Optional[int] = None


class TokenResponse(BaseModel):
    """JWT token response."""
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class ActivateAccount(BaseModel):
    """Student sets password to activate account."""
    email: EmailStr
    password: str
    token: str
