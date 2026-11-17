"""EmailNotification model — tracks all email dispatch events, statuses, and delivery audits."""

from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text, func
from sqlalchemy.orm import relationship
from app.database import Base


class EmailNotification(Base):
    __tablename__ = "email_notifications"

    id = Column(Integer, primary_key=True, index=True)
    recipient_email = Column(String(255), nullable=False, index=True)
    recipient_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    event_type = Column(String(64), nullable=False, index=True)
    subject = Column(String(255), nullable=False)
    template_name = Column(String(64), nullable=False)
    status = Column(String(32), nullable=False, default="queued", index=True)  # queued, sending, sent, failed, delivered_mock
    provider = Column(String(32), nullable=False, default="mock")  # smtp, resend, ses, mock
    provider_message_id = Column(String(128), nullable=True)
    idempotency_key = Column(String(128), unique=True, index=True, nullable=True)
    attempt_count = Column(Integer, default=0, nullable=False)
    failure_reason = Column(Text, nullable=True)
    html_content = Column(Text, nullable=True)
    text_content = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    recipient_user = relationship("User", foreign_keys=[recipient_user_id])

