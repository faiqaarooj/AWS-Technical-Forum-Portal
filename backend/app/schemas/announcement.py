"""Announcement schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class AnnouncementCreate(BaseModel):
    """Create an announcement."""
    title: str
    body: str
    link_url: Optional[str] = None
    link_text: Optional[str] = None
    audience: Optional[str] = "all"
    domain_id: Optional[int] = None
    is_published: Optional[bool] = True


class AnnouncementUpdate(BaseModel):
    """Update an announcement."""
    title: Optional[str] = None
    body: Optional[str] = None
    link_url: Optional[str] = None
    link_text: Optional[str] = None
    audience: Optional[str] = None
    domain_id: Optional[int] = None
    is_published: Optional[bool] = None
    is_archived: Optional[bool] = None


class AnnouncementResponse(BaseModel):
    """Announcement response."""
    id: int
    title: str
    body: str
    link_url: Optional[str] = None
    link_text: Optional[str] = None
    audience: Optional[str] = None
    domain_id: Optional[int] = None
    is_published: bool = True
    is_archived: bool = False
    published_at: datetime
    created_by: Optional[int] = None
    created_at: datetime

    model_config = {"from_attributes": True}
