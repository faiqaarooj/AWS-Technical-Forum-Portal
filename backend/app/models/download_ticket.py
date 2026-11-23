"""Download ticket model for secure, ephemeral, single-use resource delivery."""

from datetime import datetime, timezone
from sqlalchemy import Column, String, Integer, DateTime, Boolean, ForeignKey, Index
from sqlalchemy.orm import relationship
from app.database import Base


class DownloadTicket(Base):
    """Download ticket stored in the primary database (PostgreSQL in production, SQLite in local dev).
    Guarantees atomic single-use consumption and replay immunity without local filesystem dependencies.
    """
    __tablename__ = "download_tickets"

    ticket_hash = Column(String(64), primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    resource_type = Column(String(64), nullable=False)
    resource_id = Column(String(128), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    expires_at = Column(DateTime(timezone=True), nullable=False, index=True)
    is_consumed = Column(Boolean, nullable=False, default=False, index=True)
    consumed_at = Column(DateTime(timezone=True), nullable=True)

    user = relationship("User")

    __table_args__ = (
        Index("ix_dt_lookup", "ticket_hash", "is_consumed", "expires_at"),
    )

