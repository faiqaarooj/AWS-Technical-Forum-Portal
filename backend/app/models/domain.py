"""Domain model — tracks technical domains (Web Development, Cloud Computing, DevOps)."""

from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, func
from sqlalchemy.orm import relationship
from app.database import Base


class Domain(Base):
    __tablename__ = "domains"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    code = Column(String(50), unique=True, nullable=False, index=True)  # web, cloud, devops
    description = Column(Text, nullable=True)
    icon = Column(String(50), nullable=True, default="layers")
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    # Relationships
    memberships = relationship("DomainMembership", back_populates="domain", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="domain")

