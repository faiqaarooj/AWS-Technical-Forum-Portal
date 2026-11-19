"""Task model — assignments created by admins."""

import enum
from sqlalchemy import Column, Integer, String, DateTime, Enum, ForeignKey, func, Text, JSON, Boolean
from sqlalchemy.orm import relationship
from app.database import Base


class TaskPriority(str, enum.Enum):
    low = "low"
    medium = "medium"
    high = "high"
    urgent = "urgent"


class TaskStatus(str, enum.Enum):
    not_started = "not_started"
    in_progress = "in_progress"
    submitted = "submitted"
    under_review = "under_review"
    revision_required = "revision_required"
    approved = "approved"
    overdue = "overdue"


class AssignmentType(str, enum.Enum):
    individual = "individual"
    team = "team"
    selected = "selected"
    all = "all"


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    priority = Column(Enum(TaskPriority), nullable=False, default=TaskPriority.medium)
    deadline = Column(DateTime(timezone=True), nullable=True)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="SET NULL"), nullable=True, index=True)
    status = Column(Enum(TaskStatus), nullable=False, default=TaskStatus.not_started)
    assignment_type = Column(Enum(AssignmentType), nullable=False, default=AssignmentType.individual)
    requirement_doc_name = Column(String(255), nullable=True)
    requirement_doc_stored_path = Column(String(500), nullable=True)
    requirement_doc_mime_type = Column(String(100), nullable=True)
    requirement_doc_size_bytes = Column(Integer, nullable=True)
    checklist = Column(JSON, nullable=True, default=list)  # list of {"id": int, "text": str, "completed": bool}
    phase_number = Column(Integer, default=1, nullable=False)
    week_number = Column(Integer, default=1, nullable=False)
    is_mandatory = Column(Boolean, default=True, nullable=False)
    learning_objectives = Column(Text, nullable=True)
    tools_required = Column(String(255), nullable=True)
    expected_outcome = Column(Text, nullable=True)
    session_id = Column(Integer, ForeignKey("learning_sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    submission_format = Column(String(100), default="github_or_link", nullable=True)
    related_resource_id = Column(String(100), nullable=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    order_index = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    creator = relationship("User", back_populates="created_tasks", foreign_keys=[created_by])
    domain = relationship("Domain", back_populates="tasks")
    session = relationship("LearningSession", foreign_keys=[session_id])
    assignments = relationship("TaskAssignment", back_populates="task", cascade="all, delete-orphan")
    submissions = relationship("Submission", back_populates="task", cascade="all, delete-orphan")
