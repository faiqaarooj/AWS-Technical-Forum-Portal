"""Email Logs router — Super Admin & Main Admin email delivery monitoring (with token redaction)."""

import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import or_, desc
from pydantic import BaseModel, EmailStr

from app.database import get_db
from app.models import EmailNotification, User
from app.models.user import UserRole
from app.middleware.auth import require_main_or_super_admin
from app.services.audit_service import log_audit
from app.services.email_service import email_service
from app.config import settings

router = APIRouter(prefix="/email-logs", tags=["Email Monitoring"])

SENSITIVE_TOKEN_RX = re.compile(
    r"(token=[^\"'\s<&]+|/activate/[^\"'\s<&]+|/reset-password[^\"'\s<&]*)",
    re.IGNORECASE,
)


def _redact_tokens(text: Optional[str]) -> Optional[str]:
    if not text:
        return text
    return SENSITIVE_TOKEN_RX.sub("[REDACTED_SECURE_LINK]", text)


class TestEmailRequest(BaseModel):
    recipient_email: EmailStr
    event_type: str = "domain_enrollment"
    recipient_name: Optional[str] = "Builder"


@router.get("")
def list_email_logs(
    status: Optional[str] = None,
    search: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin: List email notification logs with search and filtering."""
    query = db.query(EmailNotification)

    if status and status.strip():
        query = query.filter(EmailNotification.status == status.strip())

    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                EmailNotification.recipient_email.ilike(term),
                EmailNotification.subject.ilike(term),
                EmailNotification.event_type.ilike(term),
            )
        )

    total = query.count()
    offset = (page - 1) * page_size
    records = query.order_by(desc(EmailNotification.created_at)).offset(offset).limit(page_size).all()

    items = []
    for r in records:
        items.append({
            "id": r.id,
            "recipient_email": r.recipient_email,
            "recipient_user_id": r.recipient_user_id,
            "event_type": r.event_type,
            "subject": r.subject,
            "template_name": r.template_name,
            "status": r.status,
            "provider": r.provider,
            "provider_message_id": r.provider_message_id,
            "attempt_count": r.attempt_count,
            "failure_reason": r.failure_reason,
            "created_at": r.created_at,
            "sent_at": r.sent_at,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size if total > 0 else 1,
    }


@router.get("/stats")
def get_email_stats(
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin: Get delivery metrics and provider configuration overview."""
    total = db.query(EmailNotification).count()
    sent = db.query(EmailNotification).filter(EmailNotification.status == "sent").count()
    failed = db.query(EmailNotification).filter(EmailNotification.status == "failed").count()
    queued = db.query(EmailNotification).filter(EmailNotification.status == "queued").count()

    return {
        "metrics": {
            "total": total,
            "sent": sent,
            "failed": failed,
            "queued": queued,
            "success_rate": round((sent / total * 100), 1) if total > 0 else 100.0,
        },
        "config": {
            "provider": settings.EMAIL_PROVIDER,
            "smtp_configured": email_service.is_smtp_configured(),
            "smtp_host": settings.SMTP_HOST if admin_user.role == UserRole.super_admin else None,
            "from_email": settings.SMTP_FROM_EMAIL,
            "from_name": settings.SMTP_FROM_NAME,
        },
    }


@router.get("/{id}")
def get_email_detail(
    id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Inspect email payload and failure details.
    Sensitive reset/activation links are redacted for Main Admins (full detail Super Admin only).
    """
    notif = db.query(EmailNotification).filter(EmailNotification.id == id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Email notification record not found")

    is_super = admin_user.role == UserRole.super_admin
    return {
        "id": notif.id,
        "recipient_email": notif.recipient_email,
        "recipient_user_id": notif.recipient_user_id,
        "event_type": notif.event_type,
        "subject": notif.subject,
        "status": notif.status,
        "provider": notif.provider,
        "provider_message_id": notif.provider_message_id,
        "attempt_count": notif.attempt_count,
        "failure_reason": notif.failure_reason,
        "html_content": notif.html_content if is_super else _redact_tokens(notif.html_content),
        "text_content": notif.text_content if is_super else _redact_tokens(notif.text_content),
        "created_at": notif.created_at,
        "sent_at": notif.sent_at,
    }


@router.post("/{id}/retry")
def retry_email(
    id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin: Manually re-attempt delivery for a failed message."""
    try:
        updated = email_service.retry_notification(db, id)
        log_audit(
            db,
            actor_id=admin_user.id,
            action="RETRY_EMAIL",
            entity_type="email_notification",
            entity_id=id,
            details={"recipient": updated.recipient_email, "status": updated.status},
        )
        db.commit()
        return {
            "message": "Retry executed successfully",
            "status": updated.status,
            "attempt_count": updated.attempt_count,
            "provider": updated.provider,
            "failure_reason": updated.failure_reason,
        }
    except ValueError as ve:
        raise HTTPException(status_code=404, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Retry error: {str(e)}")


@router.post("/test-send")
def test_send_email(
    req: TestEmailRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin: Send a test email to verify delivery."""
    sample_data = {
        "name": req.recipient_name or "Builder",
        "domain_name": "Cloud Computing",
        "domain_description": "AWS cloud solutions, Lambda serverless, and IAM security.",
        "student_id": "TEST-2026-001",
        "task_title": "Build a Serverless AWS Lambda API",
        "deadline": "25 November 2026",
        "priority": "High",
        "decision": "Approved",
        "score": 95,
        "feedback": "Outstanding cloud architecture setup and comprehensive unit tests.",
    }

    notif = email_service.dispatch_email(
        db=db,
        event_type=req.event_type,
        recipient_email=req.recipient_email,
        template_data=sample_data,
        recipient_user_id=admin_user.id,
    )
    log_audit(
        db,
        actor_id=admin_user.id,
        action="TEST_SEND_EMAIL",
        entity_type="email_notification",
        entity_id=notif.id,
        details={"recipient": notif.recipient_email, "event_type": req.event_type, "status": notif.status},
    )
    db.commit()

    return {
        "message": f"Email dispatched with status: {notif.status}",
        "id": notif.id,
        "status": notif.status,
        "provider": notif.provider,
        "recipient": notif.recipient_email,
        "subject": notif.subject,
        "failure_reason": notif.failure_reason,
    }
