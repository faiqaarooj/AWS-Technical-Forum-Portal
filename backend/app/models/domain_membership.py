"""Domain membership model — maps users to domains with specific status and roles."""

import enum
from sqlalchemy import Column, Integer, String, DateTime, Enum, ForeignKey, UniqueConstraint, func
from sqlalchemy.orm import relationship
from app.database import Base


class MembershipStatus(str, enum.Enum):
    active = "active"
    pending = "pending"
    suspended = "suspended"
    removed = "removed"


class DomainRole(str, enum.Enum):
    member = "member"
    domain_admin = "domain_admin"


class DomainMembership(Base):
    __tablename__ = "domain_memberships"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    domain_id = Column(Integer, ForeignKey("domains.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(Enum(MembershipStatus), nullable=False, default=MembershipStatus.active)
    role = Column(Enum(DomainRole), nullable=False, default=DomainRole.member)
    enrolled_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "domain_id", name="uq_user_domain"),
    )

    # Relationships
    user = relationship("User", back_populates="domain_memberships")
    domain = relationship("Domain", back_populates="memberships")

