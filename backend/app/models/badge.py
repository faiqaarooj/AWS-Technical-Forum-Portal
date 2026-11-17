"""Badge and StudentBadge models — achievement recognition engine."""

from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text, func
from sqlalchemy.orm import relationship
from app.database import Base


class Badge(Base):
    __tablename__ = "badges"

    id = Column(Integer, primary_key=True, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=True, index=True)
    code = Column(String(64), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    canva_template_url = Column(String(512), nullable=True)
    badge_icon = Column(String(64), nullable=True, default="award")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    domain = relationship("Domain")
    student_badges = relationship("StudentBadge", back_populates="badge", cascade="all, delete-orphan")


class StudentBadge(Base):
    __tablename__ = "student_badges"

    id = Column(Integer, primary_key=True, index=True)
    badge_id = Column(Integer, ForeignKey("badges.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    awarded_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    verification_id = Column(String(64), unique=True, index=True, nullable=False)
    canva_export_url = Column(String(512), nullable=True)
    awarded_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    revocation_reason = Column(Text, nullable=True)

    # Relationships
    badge = relationship("Badge", back_populates="student_badges")
    student = relationship("User", foreign_keys=[user_id])
    awarded_by_user = relationship("User", foreign_keys=[awarded_by])
    domain = relationship("Domain")

