"""Announcement model — admin announcements to students."""

from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Boolean, func, Text
from sqlalchemy.orm import relationship
from app.database import Base


class Announcement(Base):
    __tablename__ = "announcements"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    link_url = Column(String(512), nullable=True)
    link_text = Column(String(100), nullable=True)
    audience = Column(String(50), nullable=True, default="all")
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="SET NULL"), nullable=True, index=True)
    is_published = Column(Boolean, default=True, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    published_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    # Relationships
    creator = relationship("User", back_populates="announcements")
    domain = relationship("Domain")
