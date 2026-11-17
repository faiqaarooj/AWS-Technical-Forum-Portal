"""Team schemas."""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel


class TeamCreate(BaseModel):
    """Create a new team."""
    name: str
    description: Optional[str] = None
    team_lead_id: Optional[int] = None


class TeamUpdate(BaseModel):
    """Update team fields."""
    name: Optional[str] = None
    description: Optional[str] = None
    team_lead_id: Optional[int] = None


class TeamResponse(BaseModel):
    """Team response."""
    id: int
    name: str
    description: Optional[str] = None
    team_lead_id: Optional[int] = None
    created_at: datetime

    model_config = {"from_attributes": True}
