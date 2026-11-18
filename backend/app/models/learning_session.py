"""Learning session model — scheduled sessions for learning tracks."""

from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Boolean, Text, JSON, func
from sqlalchemy.orm import relationship
from app.database import Base


class LearningSession(Base):
    __tablename__ = "learning_sessions"

    id = Column(Integer, primary_key=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    phase_number = Column(Integer, default=1, nullable=False)
    week_number = Column(Integer, default=1, nullable=False)
    session_number = Column(Integer, nullable=False)  # 1 or 2 for Week 1
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    scheduled_at = Column(DateTime(timezone=True), nullable=True)
    duration_minutes = Column(Integer, nullable=True)
    objectives = Column(Text, nullable=True)
    agenda = Column(Text, nullable=True)
    instructor_name = Column(String(255), nullable=True)
    practical_activities = Column(Text, nullable=True)
    completion_criteria = Column(Text, nullable=True)
    resources = Column(JSON, nullable=True, default=list)  # list of {"title": str, "url": str}
    meeting_link = Column(String(512), nullable=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    domain = relationship("Domain")

