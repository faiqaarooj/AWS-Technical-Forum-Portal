"""Submission and Review schemas."""

from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel


class SubmissionCreate(BaseModel):
    """Create a new submission."""
    task_id: int
    text_content: Optional[str] = None
    link: Optional[str] = None
    note: Optional[str] = None


class SubmissionFileResponse(BaseModel):
    """Submission file info."""
    id: int
    original_name: str
    mime_type: Optional[str] = None
    size_bytes: Optional[int] = None

    model_config = {"from_attributes": True}


class SubmissionResponse(BaseModel):
    """Submission response."""
    id: int
    task_id: int
    submitted_by: int
    submitted_at: datetime
    text_content: Optional[str] = None
    link: Optional[str] = None
    version: int
    note: Optional[str] = None
    files: List[SubmissionFileResponse] = []
    created_at: datetime

    model_config = {"from_attributes": True}


class ReviewCreate(BaseModel):
    """Create a review on a submission."""
    decision: str
    feedback: Optional[str] = None


class ReviewResponse(BaseModel):
    """Review response."""
    id: int
    submission_id: int
    reviewer_id: Optional[int] = None
    decision: str
    feedback: Optional[str] = None
    reviewed_at: datetime

    model_config = {"from_attributes": True}
