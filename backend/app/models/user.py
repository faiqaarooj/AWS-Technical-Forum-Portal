"""User model — core authentication entity."""

import enum
from typing import Optional
from sqlalchemy import Column, Integer, String, DateTime, Enum, func
from sqlalchemy.orm import relationship
from app.database import Base


class UserRole(str, enum.Enum):
    super_admin = "super_admin"
    main_admin = "main_admin"
    domain_admin = "domain_admin"
    student = "student"


ADMIN_ROLES = (UserRole.super_admin, UserRole.main_admin, UserRole.domain_admin)
GLOBAL_ADMIN_ROLES = (UserRole.super_admin, UserRole.main_admin)


def normalize_user_role(raw_role: Optional[str]) -> Optional[UserRole]:
    """Normalize role strings case-insensitively to canonical UserRole values.
    Generic 'admin' is intentionally rejected for new assignments.
    """
    if not raw_role:
        return None
    cleaned = raw_role.strip().lower()
    mapping = {
        "super_admin": UserRole.super_admin,
        "main_admin": UserRole.main_admin,
        "domain_admin": UserRole.domain_admin,
        "student": UserRole.student,
    }
    return mapping.get(cleaned)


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
    role = Column(Enum(UserRole, native_enum=False, length=32), nullable=False, default=UserRole.student)
    account_status = Column(Enum(AccountStatus, native_enum=False, length=32), nullable=False, default=AccountStatus.pending)
    avatar_path = Column(String(500), nullable=True)
    avatar_updated_at = Column(DateTime(timezone=True), nullable=True)
    last_login = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    @property
    def is_super_admin(self) -> bool:
        return self.role == UserRole.super_admin

    @property
    def is_main_admin(self) -> bool:
        return self.role == UserRole.main_admin

    @property
    def is_domain_admin(self) -> bool:
        return self.role == UserRole.domain_admin

    @property
    def is_global_admin(self) -> bool:
        return self.role in GLOBAL_ADMIN_ROLES

    @property
    def is_admin(self) -> bool:
        return self.role in ADMIN_ROLES

    @property
    def display_name(self) -> str:
        """Human-readable display name according to approved priority:
        1. Valid, non-empty student_profiles.full_name (for students)
        2. Valid, non-empty users.full_name
        3. Role-based fallback for admins, or 'Profile Pending' for students.
        Never fabricates a student's name from their email address.
        """
        if self.role == UserRole.student:
            if self.student_profile and self.student_profile.full_name and self.student_profile.full_name.strip():
                return self.student_profile.full_name.strip()
            if self.full_name and self.full_name.strip():
                return self.full_name.strip()
            return "Profile Pending"

        if self.full_name and self.full_name.strip():
            return self.full_name.strip()
        if self.role == UserRole.super_admin:
            return "Super Admin"
        if self.role == UserRole.main_admin:
            return "Main Admin"
        if self.role == UserRole.domain_admin:
            return "Domain Admin"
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
