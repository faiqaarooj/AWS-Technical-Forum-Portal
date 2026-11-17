"""Announcement schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class AnnouncementCreate(BaseModel):
    """Create an announcement."""
    title: str
    body: str
    audience: Optional[str] = "all"


class AnnouncementUpdate(BaseModel):
    """Update an announcement."""
    title: Optional[str] = None
    body: Optional[str] = None
    audience: Optional[str] = None


class AnnouncementResponse(BaseModel):
    """Announcement response."""
    id: int
    title: str
    body: str
    audience: Optional[str] = None
    published_at: datetime
    created_by: Optional[int] = None
    created_at: datetime

    model_config = {"from_attributes": True}
