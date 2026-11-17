"""Task schemas."""

from datetime import datetime
from typing import Optional, List, Any
from pydantic import BaseModel


class ChecklistItem(BaseModel):
    id: int
    text: str
    completed: bool = False


class TaskCreate(BaseModel):
    """Create a new task."""
    title: str
    description: Optional[str] = None
    priority: str = "medium"
    deadline: Optional[datetime] = None
    assignment_type: str = "individual"
    domain_id: Optional[int] = None
    requirement_doc_name: Optional[str] = None
    checklist: Optional[List[dict]] = []


class TaskUpdate(BaseModel):
    """Update task fields."""
    title: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[str] = None
    deadline: Optional[datetime] = None
    status: Optional[str] = None
    assignment_type: Optional[str] = None
    domain_id: Optional[int] = None
    requirement_doc_name: Optional[str] = None
    checklist: Optional[List[dict]] = None
    assigned_user_ids: Optional[List[int]] = None
    assigned_team_ids: Optional[List[int]] = None


class TaskResponse(BaseModel):
    """Task response."""
    id: int
    title: str
    description: Optional[str] = None
    priority: str
    deadline: Optional[datetime] = None
    created_by: Optional[int] = None
    domain_id: Optional[int] = None
    domain_name: Optional[str] = None
    domain_code: Optional[str] = None
    status: str
    assignment_type: str
    requirement_doc_name: Optional[str] = None
    checklist: Optional[List[dict]] = []
    created_at: datetime

    model_config = {"from_attributes": True}
