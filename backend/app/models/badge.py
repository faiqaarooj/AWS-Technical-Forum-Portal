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
    category = Column(String(100), nullable=False, default="Technical Milestone")
    skill_competency = Column(String(255), nullable=True)
    criteria = Column(Text, nullable=True)
    difficulty_level = Column(String(50), nullable=False, default="Beginner")
    status = Column(String(32), nullable=False, default="published", index=True)  # draft | published | archived
    image_stored_path = Column(String(500), nullable=True)
    image_original_name = Column(String(255), nullable=True)
    image_mime_type = Column(String(100), nullable=True)
    image_size_bytes = Column(Integer, nullable=True)
    image_updated_at = Column(DateTime(timezone=True), nullable=True)
    canva_template_url = Column(String(512), nullable=True)
    badge_icon = Column(String(64), nullable=True, default="award")
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=True)

    # Relationships
    domain = relationship("Domain")
    creator = relationship("User", foreign_keys=[created_by])
    updater = relationship("User", foreign_keys=[updated_by])
    student_badges = relationship("StudentBadge", back_populates="badge", cascade="all, delete-orphan")

    @property
    def artwork_url(self):
        if not self.image_stored_path:
            return None
        ts = int(self.image_updated_at.timestamp()) if self.image_updated_at else 1
        return f"/api/v1/badges/{self.id}/artwork?v={ts}"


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

