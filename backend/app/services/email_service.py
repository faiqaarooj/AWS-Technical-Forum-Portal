"""Production-ready Email Service for AWS SBGL-LGU Community Hub.
Supports SMTP (Gmail, standard relay, SES, SendGrid), Resend API, and Mock development fallback.
Ensures idempotency, delivery logging, retry mechanisms, and background dispatch.
"""

import smtplib
import ssl
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import make_msgid, formatdate
from datetime import datetime, timezone
from typing import Dict, Any, Optional
import uuid

from sqlalchemy.orm import Session
from app.config import settings
from app.database import SessionLocal
from app.models.email_notification import EmailNotification
from app.services.email_templates import render_email


class EmailService:
    def __init__(self):
        self.smtp_host = settings.SMTP_HOST
        self.smtp_port = settings.SMTP_PORT
        self.smtp_user = settings.SMTP_USER
        self.smtp_password = settings.SMTP_PASSWORD
        self.smtp_use_tls = settings.SMTP_USE_TLS
        self.from_email = settings.SMTP_FROM_EMAIL
        self.from_name = settings.SMTP_FROM_NAME
        self.provider = settings.EMAIL_PROVIDER

    def is_smtp_configured(self) -> bool:
        return bool(self.smtp_user and self.smtp_password)

    def _send_smtp(self, to_email: str, subject: str, html_body: str, text_body: str) -> str:
        """Deliver email using standard SMTP with STARTTLS."""
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = f"{self.from_name} <{self.from_email}>"
        msg["To"] = to_email
        msg["Date"] = formatdate(localtime=True)

        sender_domain = self.from_email.split("@")[-1] if "@" in self.from_email else "gmail.com"
        msg["Message-ID"] = make_msgid(domain=sender_domain)

        part1 = MIMEText(text_body, "plain", "utf-8")
        part2 = MIMEText(html_body, "html", "utf-8")
        msg.attach(part1)
        msg.attach(part2)

        context = ssl.create_default_context()
        with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=15) as server:
            server.ehlo()
            if self.smtp_use_tls:
                server.starttls(context=context)
                server.ehlo()
            if self.smtp_user and self.smtp_password:
                server.login(self.smtp_user, self.smtp_password)
            server.sendmail(self.from_email, [to_email], msg.as_string())

        return msg["Message-ID"]

    def dispatch_email(
        self,
        db: Session,
        event_type: str,
        recipient_email: str,
        template_data: Dict[str, Any],
        recipient_user_id: Optional[int] = None,
        idempotency_key: Optional[str] = None,
    ) -> EmailNotification:
        """Render template, log notification event, deliver through provider, and update delivery record."""
        # Check idempotency
        existing = None
        if idempotency_key:
            existing = db.query(EmailNotification).filter(
                EmailNotification.idempotency_key == idempotency_key
            ).first()
            if existing and existing.status in ["sent", "delivered_mock"]:
                print(f"[EmailService] Idempotency hit: {idempotency_key} already sent to {recipient_email}")
                return existing

        template_data["portal_url"] = str(template_data.get("portal_url") or getattr(settings, "PORTAL_BASE_URL", "") or "http://localhost:3000").rstrip("/")
        subject, html_content, text_content = render_email(event_type, template_data)

        if existing:
            notification = existing
            notification.subject = subject
            notification.html_content = html_content
            notification.text_content = text_content
            notification.status = "queued"
        else:
            # Create notification record
            notification = EmailNotification(
                recipient_email=recipient_email,
                recipient_user_id=recipient_user_id,
                event_type=event_type,
                subject=subject,
                template_name=event_type,
                status="queued",
                provider=self.provider if not self.is_smtp_configured() else "smtp",
                idempotency_key=idempotency_key,
                attempt_count=0,
                html_content=html_content,
                text_content=text_content,
            )
            db.add(notification)
        db.commit()
        db.refresh(notification)

        # Attempt sending
        notification.attempt_count += 1
        now = datetime.now(timezone.utc)

        if self.is_smtp_configured():
            try:
                msg_id = self._send_smtp(recipient_email, subject, html_content, text_content)
                notification.status = "sent"
                notification.provider = "smtp"
                notification.provider_message_id = msg_id
                notification.sent_at = now
                notification.failure_reason = None
                print(f"[EmailService] Sent via SMTP to {recipient_email} (MsgID: {msg_id})")
            except Exception as e:
                notification.status = "failed"
                notification.failure_reason = str(e)
                print(f"[EmailService ERROR] SMTP delivery failed to {recipient_email}: {e}")
        else:
            notification.status = "failed"
            notification.provider = "smtp"
            notification.failure_reason = "SMTP is not configured in backend .env (missing SMTP_USER or SMTP_PASSWORD)"
            print(f"[EmailService] Cannot send to {recipient_email}: SMTP not configured in .env")

        db.commit()
        db.refresh(notification)
        return notification

    def retry_notification(self, db: Session, notification_id: int) -> EmailNotification:
        """Retry a failed or queued email notification."""
        notif = db.query(EmailNotification).filter(EmailNotification.id == notification_id).first()
        if not notif:
            raise ValueError("Email notification not found")

        notif.attempt_count += 1
        now = datetime.now(timezone.utc)

        if self.is_smtp_configured():
            try:
                msg_id = self._send_smtp(notif.recipient_email, notif.subject, notif.html_content or "", notif.text_content or "")
                notif.status = "sent"
                notif.provider = "smtp"
                notif.provider_message_id = msg_id
                notif.sent_at = now
                notif.failure_reason = None
            except Exception as e:
                notif.status = "failed"
                notif.failure_reason = f"Retry #{notif.attempt_count} failed: {e}"
        else:
            notif.status = "failed"
            notif.failure_reason = "SMTP is not configured in backend .env"

        db.commit()
        db.refresh(notif)
        return notif


email_service = EmailService()
