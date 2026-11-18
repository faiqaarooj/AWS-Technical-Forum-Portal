"""Event schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class EventCreate(BaseModel):
    """Create an event."""
    title: str
    description: Optional[str] = None
    starts_at: datetime
    ends_at: Optional[datetime] = None
    venue_or_link: str
    registration_url: Optional[str] = None
    audience: Optional[str] = "all"
    domain_id: Optional[int] = None
    is_published: Optional[bool] = True


class EventUpdate(BaseModel):
    """Update an event."""
    title: Optional[str] = None
    description: Optional[str] = None
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    venue_or_link: Optional[str] = None
    registration_url: Optional[str] = None
    audience: Optional[str] = None
    domain_id: Optional[int] = None
    is_published: Optional[bool] = None
    is_archived: Optional[bool] = None


class EventResponse(BaseModel):
    """Event response."""
    id: int
    title: str
    description: Optional[str] = None
    starts_at: datetime
    ends_at: Optional[datetime] = None
    venue_or_link: str
    registration_url: Optional[str] = None
    audience: Optional[str] = "all"
    domain_id: Optional[int] = None
    created_by: Optional[int] = None
    is_published: bool = True
    is_archived: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}
