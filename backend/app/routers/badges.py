"""Badges and Achievements router — Badge Management, Artwork Uploads, Awarding, and Public Verification."""

import re
import uuid
from pathlib import Path
from typing import Optional, List
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import func
from pydantic import BaseModel

from app.database import get_db
from app.models.badge import Badge, StudentBadge
from app.models.domain import Domain
from app.models.task import Task
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.user import User, UserRole, ADMIN_ROLES, GLOBAL_ADMIN_ROLES
from app.middleware.auth import (
    get_current_user_flexible,
    require_active,
    require_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
    get_student_enrolled_domain_ids,
    resolve_user_from_ticket_or_credentials,
)
from app.services.audit_service import log_audit
from app.services.email_service import email_service
from app.services.file_service import (
    save_upload,
    get_file_path,
    delete_file,
    get_file_response,
    is_storage_key,
)

router = APIRouter(prefix="/badges", tags=["Badges & Achievements"])
_badge_bearer = HTTPBearer(auto_error=False)

ALLOWED_BADGE_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_BADGE_IMAGE_MIMES = {"image/png", "image/jpeg", "image/webp"}
BADGE_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
}
MAX_BADGE_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB

VALID_BADGE_STATUSES = {"draft", "published", "archived"}
VALID_DIFFICULTY_LEVELS = {"Beginner", "Intermediate", "Advanced"}
DEFAULT_BADGE_CATEGORIES = [
    "Technical Milestone",
    "Completion",
    "Excellence",
    "Skill Mastery",
    "Community Impact",
    "Capstone",
]


class AwardBadgeRequest(BaseModel):
    badge_id: Optional[int] = None
    badge_code: Optional[str] = None
    user_id: int
    domain_id: int
    canva_export_url: Optional[str] = None


class RevokeBadgeRequest(BaseModel):
    revocation_reason: Optional[str] = None
    reason: Optional[str] = None


class BadgeUpdateRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    category: Optional[str] = None
    skill_competency: Optional[str] = None
    criteria: Optional[str] = None
    difficulty_level: Optional[str] = None
    domain_id: Optional[int] = None
    clear_domain: Optional[bool] = False
    canva_template_url: Optional[str] = None


class BadgeStatusUpdateRequest(BaseModel):
    status: str


def _generate_unique_badge_code(db: Session, title: str) -> str:
    """Create a URL-safe unique badge code from the badge title."""
    slug = re.sub(r"[^a-z0-9]+", "_", (title or "badge").lower()).strip("_")
    slug = (slug[:42] or "badge").strip("_")
    candidate = slug
    if not db.query(Badge).filter(Badge.code == candidate).first():
        return candidate
    for _ in range(10):
        candidate = f"{slug}_{uuid.uuid4().hex[:6]}"
        if not db.query(Badge).filter(Badge.code == candidate).first():
            return candidate
    return f"badge_{uuid.uuid4().hex[:12]}"


def _validate_and_save_artwork_sync_check(file: UploadFile) -> None:
    """Validate uploaded badge artwork extension and MIME type before writing to disk."""
    filename = file.filename or ""
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_BADGE_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported badge artwork format. Please upload a PNG, JPG/JPEG, or WebP image.",
        )
    content_type = (file.content_type or "").lower()
    if content_type and content_type not in ALLOWED_BADGE_IMAGE_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image MIME type. Only PNG, JPEG, and WebP images are permitted.",
        )


def _assert_can_manage_badge(admin_user: User, badge: Badge, db: Session) -> None:
    """Ensure the admin has write authority over the badge's domain scope."""
    if admin_user.role in GLOBAL_ADMIN_ROLES:
        return
    if badge.domain_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Main Admins or Super Admins can modify global badges.",
        )
    require_domain_admin_access(admin_user, badge.domain_id, db)


def _serialize_badge(badge: Badge, db: Session) -> dict:
    """Serialize a Badge record without ever exposing filesystem paths."""
    active_awards = (
        db.query(func.count(StudentBadge.id))
        .filter(StudentBadge.badge_id == badge.id, StudentBadge.revoked_at.is_(None))
        .scalar()
        or 0
    )
    total_awards = (
        db.query(func.count(StudentBadge.id))
        .filter(StudentBadge.badge_id == badge.id)
        .scalar()
        or 0
    )

    return {
        "id": badge.id,
        "code": badge.code,
        "title": badge.title,
        "description": badge.description or "",
        "category": badge.category or "Technical Milestone",
        "skill_competency": badge.skill_competency or "",
        "criteria": badge.criteria or "",
        "difficulty_level": badge.difficulty_level or "Beginner",
        "status": badge.status or "published",
        "domain_id": badge.domain_id,
        "domain_name": badge.domain.name if badge.domain else "All Domains (Global)",
        "domain_code": badge.domain.code if badge.domain else None,
        "artwork_url": badge.artwork_url,
        "has_artwork": bool(badge.image_stored_path),
        "image_original_name": badge.image_original_name,
        "image_mime_type": badge.image_mime_type,
        "image_size_bytes": badge.image_size_bytes,
        "image_updated_at": badge.image_updated_at.isoformat() if badge.image_updated_at else None,
        "canva_template_url": badge.canva_template_url,
        "badge_icon": badge.badge_icon,
        "award_count": active_awards,
        "total_award_records": total_awards,
        "can_delete": total_awards == 0,
        "created_by": badge.created_by,
        "updated_by": badge.updated_by,
        "created_at": badge.created_at.isoformat() if badge.created_at else None,
        "updated_at": (badge.updated_at or badge.created_at).isoformat() if (badge.updated_at or badge.created_at) else None,
    }


@router.get("")
def list_badges(
    domain_id: Optional[int] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List badges with strict role-based visibility and real database summary metrics.
    - Students: published badges only, scoped to enrolled domains + global published badges.
    - Domain Admins: scoped to authorized domains (+ global published badges read-only when viewing a domain); 0-domain admins fail closed.
    - Main / Super Admins: all badges across all domains (or filtered by domain_id).
    """
    is_student = current_user.role == UserRole.student
    query = db.query(Badge)

    if is_student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        query = query.filter(Badge.status == "published")
        if domain_id is not None:
            if domain_id not in enrolled_ids:
                return {
                    "items": [],
                    "stats": {"total": 0, "published": 0, "draft": 0, "archived": 0, "total_awards": 0, "unique_recipients": 0},
                    "categories": DEFAULT_BADGE_CATEGORIES,
                }
            query = query.filter((Badge.domain_id == domain_id) | (Badge.domain_id.is_(None)))
        else:
            if enrolled_ids:
                query = query.filter((Badge.domain_id.in_(enrolled_ids)) | (Badge.domain_id.is_(None)))
            else:
                query = query.filter(Badge.domain_id.is_(None))
    elif current_user.role == UserRole.domain_admin:
        authorized_ids = get_authorized_domain_ids(current_user, db)
        if not authorized_ids:
            if domain_id is not None:
                require_domain_admin_access(current_user, domain_id, db)
            return {
                "items": [],
                "stats": {"total": 0, "published": 0, "draft": 0, "archived": 0, "total_awards": 0, "unique_recipients": 0},
                "categories": DEFAULT_BADGE_CATEGORIES,
            }
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter((Badge.domain_id == domain_id) | ((Badge.domain_id.is_(None)) & (Badge.status == "published")))
        else:
            query = query.filter((Badge.domain_id.in_(authorized_ids)) | ((Badge.domain_id.is_(None)) & (Badge.status == "published")))
    else:
        # Super Admin / Main Admin
        if domain_id is not None:
            query = query.filter((Badge.domain_id == domain_id) | (Badge.domain_id.is_(None)))

    # Compute summary stats on the domain-scoped set BEFORE status/category/search filters
    scoped_badges = query.order_by(Badge.created_at.desc(), Badge.id.desc()).all()
    scoped_ids = [b.id for b in scoped_badges]

    total_count = len(scoped_badges)
    published_count = sum(1 for b in scoped_badges if (b.status or "published") == "published")
    draft_count = sum(1 for b in scoped_badges if b.status == "draft")
    archived_count = sum(1 for b in scoped_badges if b.status == "archived")

    total_awards = 0
    unique_recipients = 0
    if scoped_ids:
        awards_q = db.query(StudentBadge).filter(
            StudentBadge.badge_id.in_(scoped_ids),
            StudentBadge.revoked_at.is_(None),
        )
        if domain_id is not None:
            awards_q = awards_q.filter(StudentBadge.domain_id == domain_id)
        active_award_rows = awards_q.all()
        total_awards = len(active_award_rows)
        unique_recipients = len({r.user_id for r in active_award_rows})

    # Distinct categories available for filtering
    db_categories = sorted({b.category for b in scoped_badges if b.category})
    all_categories = list(dict.fromkeys(DEFAULT_BADGE_CATEGORIES + db_categories))

    # Apply client filters (for students, status is already locked to published)
    filtered = scoped_badges
    if not is_student and status_filter and status_filter in VALID_BADGE_STATUSES:
        filtered = [b for b in filtered if (b.status or "published") == status_filter]
    if category and category.strip():
        cat_lower = category.strip().lower()
        filtered = [b for b in filtered if (b.category or "").lower() == cat_lower]
    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            b
            for b in filtered
            if q in (b.title or "").lower()
            or q in (b.description or "").lower()
            or q in (b.category or "").lower()
            or q in (b.skill_competency or "").lower()
            or q in (b.criteria or "").lower()
        ]

    return {
        "items": [_serialize_badge(b, db) for b in filtered],
        "stats": {
            "total": total_count,
            "published": published_count,
            "draft": draft_count,
            "archived": archived_count,
            "total_awards": total_awards,
            "unique_recipients": unique_recipients,
        },
        "categories": all_categories,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_badge(
    title: str = Form(...),
    description: str = Form(...),
    category: str = Form("Technical Milestone"),
    skill_competency: Optional[str] = Form(None),
    criteria: Optional[str] = Form(None),
    difficulty_level: str = Form("Beginner"),
    badge_status: str = Form("draft", alias="status"),
    domain_id: Optional[str] = Form(None),
    canva_template_url: Optional[str] = Form(None),
    artwork: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Create a new badge definition with optional uploaded badge artwork (PNG/JPG/WebP)."""
    clean_title = (title or "").strip()
    clean_desc = (description or "").strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge name is required.")
    if not clean_desc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge description is required.")

    clean_status = (badge_status or "draft").strip().lower()
    if clean_status not in ("draft", "published"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Initial badge status must be 'draft' or 'published'.")

    clean_category = (category or "Technical Milestone").strip()[:100] or "Technical Milestone"
    clean_difficulty = (difficulty_level or "Beginner").strip()
    if clean_difficulty not in VALID_DIFFICULTY_LEVELS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Difficulty level must be Beginner, Intermediate, or Advanced.",
        )

    parsed_domain_id: Optional[int] = None
    if domain_id is not None and str(domain_id).strip() not in ("", "null", "none", "global"):
        try:
            parsed_domain_id = int(str(domain_id).strip())
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid domain_id.")
        dom = db.query(Domain).filter(Domain.id == parsed_domain_id).first()
        if not dom:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected domain not found.")

    # Authorization: Domain Admins must create badges strictly within an authorized domain
    if admin_user.role == UserRole.domain_admin:
        if parsed_domain_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Domain Admins must assign a badge to one of their authorized domains.",
            )
        require_domain_admin_access(admin_user, parsed_domain_id, db)

    saved_artwork = None
    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("badge_artwork")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork object not found in storage.")
        saved_artwork = {
            "stored_path": storage_key,
            "original_name": Path(storage_key).name,
            "mime_type": "image/png",
            "size_bytes": 0,
        }
    elif artwork is not None and artwork.filename:
        _validate_and_save_artwork_sync_check(artwork)
        try:
            saved_artwork = await save_upload(artwork, subfolder="badges", max_bytes=MAX_BADGE_IMAGE_BYTES, category="badge_artwork")
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    now = datetime.now(timezone.utc)
    code = _generate_unique_badge_code(db, clean_title)

    badge = Badge(
        domain_id=parsed_domain_id,
        code=code,
        title=clean_title,
        description=clean_desc,
        category=clean_category,
        skill_competency=(skill_competency or "").strip() or None,
        criteria=(criteria or "").strip() or None,
        difficulty_level=clean_difficulty,
        status=clean_status,
        image_stored_path=saved_artwork["stored_path"] if saved_artwork else None,
        image_original_name=saved_artwork["original_name"] if saved_artwork else None,
        image_mime_type=saved_artwork["mime_type"] if saved_artwork else None,
        image_size_bytes=saved_artwork["size_bytes"] if saved_artwork else None,
        image_updated_at=now if saved_artwork else None,
        canva_template_url=(canva_template_url or "").strip() or None,
        badge_icon="award",
        created_by=admin_user.id,
        updated_by=admin_user.id,
        updated_at=now,
    )
    db.add(badge)
    try:
        db.flush()
        log_audit(
            db,
            actor_id=admin_user.id,
            action="CREATE_BADGE",
            entity_type="badge",
            entity_id=badge.id,
            details={
                "code": badge.code,
                "title": badge.title,
                "category": badge.category,
                "status": badge.status,
                "domain_id": badge.domain_id,
                "has_artwork": bool(saved_artwork),
            },
        )
        db.commit()
        db.refresh(badge)
    except Exception:
        db.rollback()
        if saved_artwork:
            delete_file(saved_artwork["stored_path"])
        raise

    return _serialize_badge(badge, db)


@router.get("/my-badges")
def get_my_badges(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student views their own awarded achievement badges (including historical archived badges)."""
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
            "badge_id": b.id,
            "badge_code": b.code,
            "badge_title": b.title,
            "badge_description": b.description,
            "badge_icon": b.badge_icon,
            "artwork_url": b.artwork_url,
            "has_artwork": bool(b.image_stored_path),
            "category": b.category or "Technical Milestone",
            "skill_competency": b.skill_competency or "",
            "criteria": b.criteria or "",
            "difficulty_level": b.difficulty_level or "Beginner",
            "badge_status": b.status or "published",
            "domain_name": dom.name if dom else "Technical Track",
            "domain_code": dom.code if dom else None,
            "verification_id": sb.verification_id,
            "canva_export_url": sb.canva_export_url or b.canva_template_url,
            "awarded_at": sb.awarded_at.isoformat() if sb.awarded_at else None,
            "issuer": "AWS Student Builder Group — Lahore Garrison University",
        })

    return {"items": items, "total": len(items)}


@router.get("/awards")
def list_badge_awards(
    domain_id: Optional[int] = Query(None),
    badge_id: Optional[int] = Query(None),
    include_revoked: bool = Query(True),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin Award History endpoint with strict domain isolation."""
    query = db.query(StudentBadge)

    if admin_user.role == UserRole.domain_admin:
        authorized_ids = get_authorized_domain_ids(admin_user, db)
        if not authorized_ids:
            if domain_id is not None:
                require_domain_admin_access(admin_user, domain_id, db)
            return {"items": [], "total": 0}
        if domain_id is not None:
            require_domain_admin_access(admin_user, domain_id, db)
            query = query.filter(StudentBadge.domain_id == domain_id)
        else:
            query = query.filter(StudentBadge.domain_id.in_(authorized_ids))
    elif domain_id is not None:
        query = query.filter(StudentBadge.domain_id == domain_id)

    if badge_id is not None:
        query = query.filter(StudentBadge.badge_id == badge_id)
    if not include_revoked:
        query = query.filter(StudentBadge.revoked_at.is_(None))

    rows = query.order_by(StudentBadge.awarded_at.desc()).limit(200).all()
    items = []
    for sb in rows:
        b = sb.badge
        stu = sb.student
        sp = stu.student_profile if stu else None
        dom = sb.domain
        awarder = sb.awarded_by_user
        items.append({
            "id": sb.id,
            "badge_id": sb.badge_id,
            "badge_title": b.title if b else "Unknown Badge",
            "badge_code": b.code if b else None,
            "badge_status": b.status if b else None,
            "artwork_url": b.artwork_url if b else None,
            "user_id": sb.user_id,
            "student_name": sp.full_name if sp else (stu.full_name if stu and stu.full_name else (stu.email.split("@")[0] if stu else "Student")),
            "student_email": stu.email if stu else None,
            "student_id": sp.student_id if sp else None,
            "domain_id": sb.domain_id,
            "domain_name": dom.name if dom else "Technical Track",
            "awarded_by_email": awarder.email if awarder else None,
            "verification_id": sb.verification_id,
            "canva_export_url": sb.canva_export_url,
            "awarded_at": sb.awarded_at.isoformat() if sb.awarded_at else None,
            "revoked_at": sb.revoked_at.isoformat() if sb.revoked_at else None,
            "revocation_reason": sb.revocation_reason,
            "is_revoked": sb.revoked_at is not None,
        })

    return {"items": items, "total": len(items)}


@router.get("/domain/{domain_id}/eligible")
def get_eligible_students(
    domain_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin inspects enrolled students & Week 1 completion eligibility."""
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

    completion_badge = db.query(Badge).filter(Badge.code == "week1_completion").first()
    badge_id = completion_badge.id if completion_badge else None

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
            approved_task_ids = {s.task_id for s in approved_subs}
            approved_mandatory_count = len(approved_task_ids)

        is_eligible = total_mandatory > 0 and approved_mandatory_count >= total_mandatory
        if is_eligible:
            eligible_count += 1

        existing_sb = awarded_map.get(u.id)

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
    """Authorized Admin awards a published badge to an actively enrolled student."""
    require_domain_admin_access(admin_user, req.domain_id, db)

    badge = None
    if req.badge_id is not None:
        badge = db.query(Badge).filter(Badge.id == req.badge_id).first()
    elif req.badge_code:
        badge = db.query(Badge).filter(Badge.code == req.badge_code).first()

    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge definition not found")

    if (badge.status or "published") != "published":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only published badges can be awarded. Draft or archived badges cannot be issued.",
        )

    if badge.domain_id is not None and badge.domain_id != req.domain_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This badge belongs to a different domain than the target award domain.",
        )

    student = db.query(User).filter(User.id == req.user_id).first()
    if not student:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")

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
        details={
            "badge_id": badge.id,
            "badge_code": badge.code,
            "user_id": req.user_id,
            "domain_id": req.domain_id,
            "verification_id": verification_id,
        },
    )
    db.commit()
    db.refresh(sb)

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


@router.get("/verify/{verification_id}/artwork")
def get_verified_badge_artwork(verification_id: str, db: Session = Depends(get_db)):
    """Publicly serve badge artwork ONLY for an issued StudentBadge verification record."""
    sb = db.query(StudentBadge).filter(StudentBadge.verification_id == verification_id.upper()).first()
    if not sb or not sb.badge or not sb.badge.image_stored_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork not found")

    try:
        ext = Path(sb.badge.image_stored_path).suffix.lower()
        media_type = BADGE_MEDIA_TYPES.get(ext, "image/png")
        return get_file_response(
            stored_path=sb.badge.image_stored_path,
            filename=sb.badge.image_original_name or f"badge_{sb.badge.id}{ext}",
            download=False,
            media_type=media_type,
            headers={
                "Cache-Control": "public, max-age=3600",
                "X-Content-Type-Options": "nosniff",
            },
        )
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork not found")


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
    ts = int(b.image_updated_at.timestamp()) if b.image_updated_at else 1
    public_artwork_url = f"/api/v1/badges/verify/{sb.verification_id}/artwork?v={ts}" if b.image_stored_path else None

    return {
        "verification_id": sb.verification_id,
        "status": "VALID" if is_valid else "REVOKED",
        "badge_title": b.title,
        "badge_description": b.description,
        "category": b.category or "Technical Milestone",
        "skill_competency": b.skill_competency,
        "difficulty_level": b.difficulty_level or "Beginner",
        "artwork_url": public_artwork_url,
        "domain_name": dom.name if dom else "Technical Track",
        "recipient_name": sp.full_name if sp else "Community Member",
        "recipient_student_id": sp.student_id if sp else "N/A",
        "awarded_at": sb.awarded_at.isoformat(),
        "issuer": "AWS Student Builder Group — Lahore Garrison University",
        "canva_url": sb.canva_export_url or b.canva_template_url,
        "is_valid": is_valid,
        "revocation_reason": sb.revocation_reason if not is_valid else None,
    }


@router.get("/{badge_id}/artwork")
def get_badge_artwork(
    badge_id: int,
    ticket: Optional[str] = Query(None),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_badge_bearer),
    db: Session = Depends(get_db),
):
    """Serve stored badge artwork securely without exposing filesystem paths.
    - Draft badges: authorized admins only (Domain Admins restricted to their domains).
    - Archived badges: authorized admins OR students who earned this badge.
    - Published badges: authenticated active users (students scoped to enrolled domains + global).
    """
    current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="badge_artwork",
        resource_id=badge_id,
        db=db,
    )
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge or not badge.image_stored_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork not found")

    badge_status = badge.status or "published"

    if current_user.role in GLOBAL_ADMIN_ROLES:
        pass
    elif current_user.role == UserRole.domain_admin:
        authorized_ids = get_authorized_domain_ids(current_user, db)
        if badge.domain_id is not None and badge.domain_id not in authorized_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this badge artwork.")
        if badge.domain_id is None and badge_status == "draft":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view global draft badge artwork.")
    else:
        # Student access check
        has_earned = (
            db.query(StudentBadge)
            .filter(
                StudentBadge.badge_id == badge.id,
                StudentBadge.user_id == current_user.id,
                StudentBadge.revoked_at.is_(None),
            )
            .first()
            is not None
        )
        if badge_status == "draft":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Draft badge artwork is restricted to administrators.")
        if badge_status == "archived" and not has_earned:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Archived badge artwork is not publicly available.")
        if badge_status == "published" and badge.domain_id is not None and not has_earned:
            enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
            if badge.domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Badge belongs to a domain you are not enrolled in.")

    try:
        ext = Path(badge.image_stored_path).suffix.lower()
        media_type = BADGE_MEDIA_TYPES.get(ext, "image/png")
        return get_file_response(
            stored_path=badge.image_stored_path,
            filename=badge.image_original_name or f"badge_{badge_id}{ext}",
            download=False,
            media_type=media_type,
            headers={
                "Cache-Control": "private, max-age=3600",
                "X-Content-Type-Options": "nosniff",
            },
        )
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork file not found")


@router.get("/{badge_id}")
def get_badge_detail(
    badge_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Retrieve full metadata for a single badge with strict RBAC visibility."""
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found")

    badge_status = badge.status or "published"

    if current_user.role in GLOBAL_ADMIN_ROLES:
        pass
    elif current_user.role == UserRole.domain_admin:
        authorized_ids = get_authorized_domain_ids(current_user, db)
        if badge.domain_id is not None and badge.domain_id not in authorized_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Permission: Not authorized for this badge.")
        if badge.domain_id is None and badge_status != "published":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view non-published global badges.")
    else:
        has_earned = (
            db.query(StudentBadge)
            .filter(
                StudentBadge.badge_id == badge.id,
                StudentBadge.user_id == current_user.id,
                StudentBadge.revoked_at.is_(None),
            )
            .first()
            is not None
        )
        if badge_status != "published" and not has_earned:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Badge is not available.")
        if badge.domain_id is not None and not has_earned:
            enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
            if badge.domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Badge is outside your enrolled domains.")

    data = _serialize_badge(badge, db)
    data["can_manage"] = (
        current_user.role in GLOBAL_ADMIN_ROLES
        or (current_user.role == UserRole.domain_admin and badge.domain_id is not None)
    )
    return data


def _apply_badge_update(badge: Badge, req: BadgeUpdateRequest, db: Session, admin_user: User) -> dict:
    _assert_can_manage_badge(admin_user, badge, db)

    if req.title is not None:
        clean_title = req.title.strip()
        if not clean_title:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge name cannot be empty.")
        badge.title = clean_title
    if req.description is not None:
        clean_desc = req.description.strip()
        if not clean_desc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge description cannot be empty.")
        badge.description = clean_desc
    if req.category is not None:
        clean_cat = req.category.strip()[:100]
        if clean_cat:
            badge.category = clean_cat
    if req.skill_competency is not None:
        badge.skill_competency = req.skill_competency.strip() or None
    if req.criteria is not None:
        badge.criteria = req.criteria.strip() or None
    if req.difficulty_level is not None:
        clean_diff = req.difficulty_level.strip()
        if clean_diff not in VALID_DIFFICULTY_LEVELS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Difficulty level must be Beginner, Intermediate, or Advanced.",
            )
        badge.difficulty_level = clean_diff
    if req.canva_template_url is not None:
        badge.canva_template_url = req.canva_template_url.strip() or None

    if req.clear_domain:
        if admin_user.role not in GLOBAL_ADMIN_ROLES:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Main Admins or Super Admins can make a badge global.",
            )
        badge.domain_id = None
    elif req.domain_id is not None and req.domain_id != badge.domain_id:
        dom = db.query(Domain).filter(Domain.id == req.domain_id).first()
        if not dom:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target domain not found.")
        require_domain_admin_access(admin_user, req.domain_id, db)
        badge.domain_id = req.domain_id

    badge.updated_by = admin_user.id
    badge.updated_at = datetime.now(timezone.utc)

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_BADGE",
        entity_type="badge",
        entity_id=badge.id,
        details={
            "title": badge.title,
            "category": badge.category,
            "difficulty_level": badge.difficulty_level,
            "domain_id": badge.domain_id,
        },
    )
    db.commit()
    db.refresh(badge)
    return _serialize_badge(badge, db)


@router.put("/{badge_id}")
@router.patch("/{badge_id}")
def update_badge(
    badge_id: int,
    req: BadgeUpdateRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Edit badge metadata without altering badge identity or resetting existing student awards."""
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found")
    return _apply_badge_update(badge, req, db, admin_user)


@router.post("/{badge_id}/artwork")
async def upload_or_replace_badge_artwork(
    badge_id: int,
    artwork: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Upload or replace badge artwork while preserving badge identity and all historical awards.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found")

    _assert_can_manage_badge(admin_user, badge, db)

    if not artwork and not storage_key:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Either 'artwork' or 'storage_key' must be provided.")

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("badge_artwork")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork object not found in storage.")
        saved = {
            "stored_path": storage_key,
            "original_name": Path(storage_key).name,
            "mime_type": "image/png",
            "size_bytes": 0,
        }
    else:
        _validate_and_save_artwork_sync_check(artwork)
        try:
            saved = await save_upload(artwork, subfolder="badges", max_bytes=MAX_BADGE_IMAGE_BYTES, category="badge_artwork", resource_id=str(badge.id))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    old_path = badge.image_stored_path
    now = datetime.now(timezone.utc)
    badge.image_stored_path = saved["stored_path"]
    badge.image_original_name = saved["original_name"]
    badge.image_mime_type = saved["mime_type"]
    badge.image_size_bytes = saved["size_bytes"]
    badge.image_updated_at = now
    badge.updated_by = admin_user.id
    badge.updated_at = now

    try:
        log_audit(
            db,
            actor_id=admin_user.id,
            action="REPLACE_BADGE_ARTWORK" if old_path else "UPLOAD_BADGE_ARTWORK",
            entity_type="badge",
            entity_id=badge.id,
            details={
                "original_name": saved["original_name"],
                "mime_type": saved["mime_type"],
                "size_bytes": saved["size_bytes"],
                "replaced_existing": bool(old_path),
            },
        )
        db.commit()
        db.refresh(badge)
    except Exception:
        db.rollback()
        delete_file(saved["stored_path"])
        raise

    if old_path and old_path != badge.image_stored_path:
        delete_file(old_path)

    return _serialize_badge(badge, db)


@router.patch("/{badge_id}/status")
def update_badge_status(
    badge_id: int,
    req: BadgeStatusUpdateRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Transition a badge between draft, published, and archived states (preserving all historical awards)."""
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found")

    _assert_can_manage_badge(admin_user, badge, db)

    new_status = (req.status or "").strip().lower()
    if new_status not in VALID_BADGE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid badge status. Allowed values: draft, published, archived.",
        )

    previous_status = badge.status or "published"
    badge.status = new_status
    badge.updated_by = admin_user.id
    badge.updated_at = datetime.now(timezone.utc)

    action_map = {
        "published": "PUBLISH_BADGE",
        "draft": "UNPUBLISH_BADGE",
        "archived": "ARCHIVE_BADGE",
    }
    log_audit(
        db,
        actor_id=admin_user.id,
        action=action_map[new_status],
        entity_type="badge",
        entity_id=badge.id,
        details={"previous_status": previous_status, "new_status": new_status, "title": badge.title},
    )
    db.commit()
    db.refresh(badge)
    return _serialize_badge(badge, db)


@router.delete("/{badge_id}")
def delete_badge(
    badge_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Permanently delete a badge ONLY if it has zero historical student award records."""
    badge = db.query(Badge).filter(Badge.id == badge_id).first()
    if not badge:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found")

    _assert_can_manage_badge(admin_user, badge, db)

    award_records = db.query(StudentBadge).filter(StudentBadge.badge_id == badge.id).count()
    if award_records > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a badge with existing student award records. Archive the badge instead to preserve award history.",
        )

    old_path = badge.image_stored_path
    badge_title = badge.title
    badge_code = badge.code
    db.delete(badge)
    log_audit(
        db,
        actor_id=admin_user.id,
        action="DELETE_BADGE",
        entity_type="badge",
        entity_id=badge_id,
        details={"code": badge_code, "title": badge_title},
    )
    db.commit()

    if old_path:
        delete_file(old_path)

    return {"message": f"Badge '{badge_title}' deleted", "id": badge_id}


@router.post("/{student_badge_id}/revoke")
def revoke_badge(
    student_badge_id: int,
    req: RevokeBadgeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Authorized Admin revokes an incorrectly awarded badge with an audit reason."""
    sb = db.query(StudentBadge).filter(StudentBadge.id == student_badge_id).first()
    if not sb:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Awarded badge not found")

    require_domain_admin_access(admin_user, sb.domain_id, db)

    if sb.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Badge is already revoked")

    reason = (req.revocation_reason or req.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Revocation reason is required.")

    sb.revoked_at = datetime.now(timezone.utc)
    sb.revocation_reason = reason
    log_audit(
        db,
        actor_id=admin_user.id,
        action="REVOKE_BADGE",
        entity_type="student_badge",
        entity_id=sb.id,
        details={"user_id": sb.user_id, "domain_id": sb.domain_id, "reason": reason},
    )
    db.commit()

    return {"message": "Badge has been revoked", "id": sb.id}
