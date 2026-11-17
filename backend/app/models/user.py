"""User model — core authentication entity."""

import enum
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Enum, func
from sqlalchemy.orm import relationship
from app.database import Base


class UserRole(str, enum.Enum):
    super_admin = "super_admin"
    admin = "admin"
    student = "student"


class AccountStatus(str, enum.Enum):
    pending = "pending"
    active = "active"
    disabled = "disabled"
    invitation_expired = "invitation_expired"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    auth_uid = Column(String(128), unique=True, nullable=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(200), nullable=True)
    hashed_password = Column(String(255), nullable=True)
    role = Column(Enum(UserRole), nullable=False, default=UserRole.student)
    account_status = Column(Enum(AccountStatus), nullable=False, default=AccountStatus.pending)
    avatar_path = Column(String(500), nullable=True)
    avatar_updated_at = Column(DateTime(timezone=True), nullable=True)
    last_login = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    @property
    def display_name(self) -> str:
        """Human-readable display name from profile or user record; never leaks email or ID."""
        if self.full_name and self.full_name.strip():
            return self.full_name.strip()
        if self.student_profile and self.student_profile.full_name and self.student_profile.full_name.strip():
            return self.student_profile.full_name.strip()
        if self.role in (UserRole.admin, UserRole.super_admin):
            return "Community Admin"
        return "Community Member"

    @property
    def avatar_url(self) -> Optional[str]:
        if not self.avatar_path:
            return None
        ts = 1
        if self.avatar_updated_at:
            ts = int(self.avatar_updated_at.timestamp())
        elif self.updated_at:
            ts = int(self.updated_at.timestamp())
        return f"/api/v1/auth/avatars/{self.id}?v={ts}"

    # Relationships
    student_profile = relationship("StudentProfile", back_populates="user", uselist=False)
    domain_memberships = relationship("DomainMembership", back_populates="user", cascade="all, delete-orphan")
    created_tasks = relationship("Task", back_populates="creator", foreign_keys="Task.created_by")
    submissions = relationship("Submission", back_populates="submitter")
    reviews = relationship("Review", back_populates="reviewer")
    announcements = relationship("Announcement", back_populates="creator")
    notifications = relationship("NotificationLog", back_populates="recipient")
    audit_logs = relationship("AuditLog", back_populates="actor")
