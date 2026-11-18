"""Badges and Achievements router — Week 1 recognition, Canva rewards, and public verification."""

import uuid
from typing import Optional, List
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.badge import Badge, StudentBadge
from app.models.task import Task, TaskStatus
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.middleware.auth import (
    require_active,
    require_admin,
    require_domain_admin_access,
)
from app.services.audit_service import log_audit
from app.services.email_service import email_service

router = APIRouter(prefix="/badges", tags=["Badges & Achievements"])


class AwardBadgeRequest(BaseModel):
    badge_code: str
    user_id: int
    domain_id: int
    canva_export_url: Optional[str] = None


class RevokeBadgeRequest(BaseModel):
    revocation_reason: str


@router.get("")
def list_badges(
    domain_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List available badges."""
    if domain_id is not None and current_user.role == UserRole.domain_admin:
        require_domain_admin_access(current_user, domain_id, db)
    query = db.query(Badge)
    if domain_id:
        query = query.filter((Badge.domain_id == domain_id) | (Badge.domain_id.is_(None)))
    badges = query.all()

    return {
        "items": [
            {
                "id": b.id,
                "code": b.code,
                "title": b.title,
                "description": b.description,
                "canva_template_url": b.canva_template_url,
                "badge_icon": b.badge_icon,
                "domain_id": b.domain_id,
            }
            for b in badges
        ]
    }


@router.get("/my-badges")
def get_my_badges(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student views their own awarded achievement badges and Canva reward links."""
    badges = (
        db.query(StudentBadge)
        .filter(StudentBadge.user_id == current_user.id, StudentBadge.revoked_at.is_(None))
        .order_by(StudentBadge.awarded_at.desc())
        .all()
    )

    items = []
    for sb in badges:
        b = sb.badge
        dom = sb.domain
        items.append({
            "id": sb.id,
            "badge_code": b.code,
            "badge_title": b.title,
            "badge_description": b.description,
            "badge_icon": b.badge_icon,
            "domain_name": dom.name if dom else "Technical Track",
            "domain_code": dom.code if dom else None,
            "verification_id": sb.verification_id,
            "canva_export_url": sb.canva_export_url or b.canva_template_url,
            "awarded_at": sb.awarded_at.isoformat() if sb.awarded_at else None,
            "issuer": "AWS Student Builder Group — Lahore Garrison University",
        })

    return {"items": items, "total": len(items)}


@router.get("/domain/{domain_id}/eligible")
def get_eligible_students(
    domain_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin inspects Week 1 completion eligibility for enrolled students:
    - All mandatory Phase 1 Week 1 tasks must be approved.
    - Also reports 5-star ratings and existing awarded badges.
    """
    require_domain_admin_access(admin_user, domain_id, db)

    memberships = (
        db.query(DomainMembership)
        .join(User, User.id == DomainMembership.user_id)
        .filter(
            DomainMembership.domain_id == domain_id,
            DomainMembership.status == MembershipStatus.active,
            User.role == UserRole.student,
        )
        .all()
    )

    # Get all mandatory Week 1 tasks for this domain
    mandatory_tasks = (
        db.query(Task)
        .filter(
            Task.domain_id == domain_id,
            Task.phase_number == 1,
            Task.week_number == 1,
            Task.is_mandatory == True,
        )
        .all()
    )
    mandatory_task_ids = [t.id for t in mandatory_tasks]
    total_mandatory = len(mandatory_task_ids)

    # Week 1 completion badge
    completion_badge = db.query(Badge).filter(Badge.code == "week1_completion").first()
    badge_id = completion_badge.id if completion_badge else None

    # Already awarded student badges in this domain
    awarded_map = {}
    if badge_id:
        for sb in db.query(StudentBadge).filter(
            StudentBadge.badge_id == badge_id,
            StudentBadge.domain_id == domain_id,
            StudentBadge.revoked_at.is_(None),
        ).all():
            awarded_map[sb.user_id] = sb

    students_list = []
    eligible_count = 0

    for m in memberships:
        u = m.user
        sp = u.student_profile

        # Count approved mandatory tasks for this student
        approved_mandatory_count = 0
        if total_mandatory > 0:
            approved_subs = (
                db.query(Submission)
                .join(Review, Review.submission_id == Submission.id)
                .filter(
                    Submission.task_id.in_(mandatory_task_ids),
                    Submission.submitted_by == u.id,
                    Review.decision == ReviewDecision.approved,
                )
                .all()
            )
            # Distinct tasks approved
            approved_task_ids = {s.task_id for s in approved_subs}
            approved_mandatory_count = len(approved_task_ids)

        is_eligible = total_mandatory > 0 and approved_mandatory_count >= total_mandatory
        if is_eligible:
            eligible_count += 1

        existing_sb = awarded_map.get(u.id)

        # Check for outstanding / 5-star projects
        five_star_reviews = (
            db.query(Review)
            .join(Submission, Review.submission_id == Submission.id)
            .join(Task, Submission.task_id == Task.id)
            .filter(
                Task.domain_id == domain_id,
                Submission.submitted_by == u.id,
                (Review.star_rating == 5) | (Review.is_outstanding == True),
            )
            .count()
        )

        students_list.append({
            "user_id": u.id,
            "full_name": sp.full_name if sp else u.email.split("@")[0],
            "student_id": sp.student_id if sp else "N/A",
            "email": u.email,
            "avatar_url": u.avatar_url,
            "team_name": sp.team.name if sp and sp.team else None,
            "approved_mandatory_count": approved_mandatory_count,
            "total_mandatory_count": total_mandatory,
            "is_eligible": is_eligible,
            "is_awarded": existing_sb is not None,
            "awarded_at": existing_sb.awarded_at.isoformat() if existing_sb else None,
            "student_badge_id": existing_sb.id if existing_sb else None,
            "verification_id": existing_sb.verification_id if existing_sb else None,
            "five_star_count": five_star_reviews,
        })

    # Sort: eligible and un-awarded first
    students_list.sort(key=lambda s: (not s["is_eligible"], s["is_awarded"], s["full_name"]))

    return {
        "domain_id": domain_id,
        "total_enrolled": len(memberships),
        "total_mandatory_challenges": total_mandatory,
        "eligible_count": eligible_count,
        "students": students_list,
    }


@router.post("/award", status_code=status.HTTP_201_CREATED)
def award_badge(
    req: AwardBadgeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin formally awards an achievement badge with optional Canva reward link."""
    require_domain_admin_access(admin_user, req.domain_id, db)

    badge = db.query(Badge).filter(Badge.code == req.badge_code).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge definition not found")

    student = db.query(User).filter(User.id == req.user_id).first()
    if not student:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")

    # Ensure student is enrolled in the target domain
    enrolled = db.query(DomainMembership).filter(
        DomainMembership.user_id == req.user_id,
        DomainMembership.domain_id == req.domain_id,
        DomainMembership.status == MembershipStatus.active,
    ).first()
    if not enrolled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target student is not actively enrolled in this domain.",
        )

    # Check if active badge already awarded
    existing = db.query(StudentBadge).filter(
        StudentBadge.badge_id == badge.id,
        StudentBadge.user_id == req.user_id,
        StudentBadge.domain_id == req.domain_id,
        StudentBadge.revoked_at.is_(None),
    ).first()

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{badge.title} has already been awarded to this student.",
        )

    verification_id = uuid.uuid4().hex[:16].upper()

    sb = StudentBadge(
        badge_id=badge.id,
        user_id=req.user_id,
        domain_id=req.domain_id,
        awarded_by=admin_user.id,
        verification_id=verification_id,
        canva_export_url=req.canva_export_url,
    )
    db.add(sb)
    db.flush()
    log_audit(
        db,
        actor_id=admin_user.id,
        action="AWARD_BADGE",
        entity_type="student_badge",
        entity_id=sb.id,
        details={"badge_code": badge.code, "user_id": req.user_id, "domain_id": req.domain_id, "verification_id": verification_id},
    )
    db.commit()
    db.refresh(sb)

    # Dispatch email notification to student
    try:
        sp = student.student_profile
        dom = sb.domain
        email_service.dispatch_email(
            db=db,
            event_type="badge_awarded",
            recipient_email=student.email,
            template_data={
                "name": sp.full_name if sp else student.email.split("@")[0],
                "badge_title": badge.title,
                "domain_name": dom.name if dom else "Technical Track",
                "verification_id": verification_id,
                "canva_url": req.canva_export_url or badge.canva_template_url,
            },
            recipient_user_id=student.id,
            idempotency_key=f"badge-award-{sb.id}",
        )
    except Exception as e:
        print(f"[BADGES] Failed to dispatch badge award email: {e}")

    return {
        "message": f"Successfully awarded {badge.title}",
        "id": sb.id,
        "verification_id": verification_id,
    }


@router.post("/{student_badge_id}/revoke")
def revoke_badge(
    student_badge_id: int,
    req: RevokeBadgeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin revokes an incorrectly awarded badge with an audit reason."""
    sb = db.query(StudentBadge).filter(StudentBadge.id == student_badge_id).first()
    if not sb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Awarded badge not found")

    require_domain_admin_access(admin_user, sb.domain_id, db)

    if sb.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge is already revoked")

    sb.revoked_at = datetime.now(timezone.utc)
    sb.revocation_reason = req.revocation_reason
    log_audit(
        db,
        actor_id=admin_user.id,
        action="REVOKE_BADGE",
        entity_type="student_badge",
        entity_id=sb.id,
        details={"user_id": sb.user_id, "domain_id": sb.domain_id, "reason": req.revocation_reason},
    )
    db.commit()

    return {"message": "Badge has been revoked", "id": sb.id}


@router.get("/verify/{verification_id}")
def verify_badge(verification_id: str, db: Session = Depends(get_db)):
    """Public verification endpoint for community badges."""
    sb = db.query(StudentBadge).filter(StudentBadge.verification_id == verification_id.upper()).first()
    if not sb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge verification record not found")

    b = sb.badge
    dom = sb.domain
    sp = sb.student.student_profile if sb.student else None

    is_valid = sb.revoked_at is None

    return {
        "verification_id": sb.verification_id,
        "status": "VALID" if is_valid else "REVOKED",
        "badge_title": b.title,
        "badge_description": b.description,
        "domain_name": dom.name if dom else "Technical Track",
        "recipient_name": sp.full_name if sp else "Community Member",
        "recipient_student_id": sp.student_id if sp else "N/A",
        "awarded_at": sb.awarded_at.isoformat(),
        "issuer": "AWS Student Builder Group — Lahore Garrison University",
        "canva_url": sb.canva_export_url or b.canva_template_url,
        "is_valid": is_valid,
        "revocation_reason": sb.revocation_reason if not is_valid else None,
    }

