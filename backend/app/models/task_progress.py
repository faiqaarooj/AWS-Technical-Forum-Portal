"""Student Task & Checklist Progress models — stores individual student progress and checklist completion."""

import enum
from sqlalchemy import Column, Integer, Boolean, DateTime, ForeignKey, UniqueConstraint, func, Enum
from sqlalchemy.orm import relationship
from app.database import Base


class StudentProgressStatus(str, enum.Enum):
    not_started = "not_started"
    in_progress = "in_progress"
    submitted = "submitted"
    under_review = "under_review"
    changes_requested = "changes_requested"
    approved = "approved"
    rejected = "rejected"


class StudentTaskProgress(Base):
    __tablename__ = "student_task_progress"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(Enum(StudentProgressStatus, native_enum=False), nullable=False, default=StudentProgressStatus.not_started)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "task_id", name="uq_student_task_progress"),
    )

    user = relationship("User")
    task = relationship("Task")


class StudentChecklistProgress(Base):
    __tablename__ = "student_checklist_progress"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    item_id = Column(Integer, nullable=False, index=True)
    completed = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "task_id", "item_id", name="uq_student_task_checklist_item"),
    )

    user = relationship("User")
    task = relationship("Task")

