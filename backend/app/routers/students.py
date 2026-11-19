"""Student management router — CRUD, status changes, CSV bulk import with strict domain scoping."""

import hashlib
import uuid
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from sqlalchemy.orm import Session
from sqlalchemy import or_, func as sa_func
from pydantic import BaseModel

from app.database import get_db
from app.config import settings
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.team import Team
from app.models.role import Role
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.task import Task, AssignmentType
from app.models.task_assignment import TaskAssignment
from app.models.task_progress import StudentTaskProgress, StudentChecklistProgress
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.models.review import Review
from app.models.curriculum import (
    CurriculumPhase,
    CurriculumResource,
    ProjectSubmission,
    StudentPhaseProgress,
    StudentStarAward,
)
from app.models.badge import Badge, StudentBadge
from app.models.event import Event
from app.models.announcement import Announcement
from app.models.notification_log import NotificationLog
from app.models.email_notification import EmailNotification
from app.models.audit_log import AuditLog
from app.schemas.student import StudentUpdate
from app.middleware.auth import (
    require_active,
    require_admin,
    require_main_or_super_admin,
    require_super_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
)
from app.services.auth_service import create_access_token
from app.services.audit_service import log_audit
from app.services.email_service import email_service
from app.services.file_service import delete_file, get_file_path
from app.services.task_progress_service import get_student_task_progress
from app.utils.csv_parser import parse_students_csv

router = APIRouter(prefix="/students", tags=["Student Management"])


class StatusChangeRequest(BaseModel):
    status: str  # pending, active, disabled, invitation_expired


class BulkInviteRequest(BaseModel):
    students: List[dict]
    domain_id: Optional[int] = None


class PermanentDeleteStudentRequest(BaseModel):
    confirm_identifier: str
    explicit_confirm: bool = False


def _ensure_admin_can_access_student(admin_user: User, student_user_id: int, db: Session):
    """Ensure Domain Admins can only inspect/edit students enrolled in their assigned domain(s)."""
    auth_ids = get_authorized_domain_ids(admin_user, db)
    if auth_ids is None:
        return True
    if not auth_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Domain Permission: You have no assigned domains.",
        )
    shared = (
        db.query(DomainMembership.id)
        .filter(
            DomainMembership.user_id == student_user_id,
            DomainMembership.domain_id.in_(auth_ids),
            DomainMembership.status == MembershipStatus.active,
        )
        .first()
    )
    if not shared:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Domain Permission: This student is not enrolled in your assigned domain.",
        )
    return True


@router.get("", response_model=dict)
def list_students(
    search: Optional[str] = None,
    team_id: Optional[int] = None,
    domain_id: Optional[int] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin: List students with search, team, domain, and status filters (domain-scoped for Domain Admins)."""
    auth_ids = get_authorized_domain_ids(admin_user, db)

    if domain_id is not None:
        require_domain_admin_access(admin_user, domain_id, db)

    query = (
        db.query(StudentProfile, User)
        .join(User, StudentProfile.user_id == User.id)
    )

    if domain_id is not None:
        domain_user_ids = [
            m.user_id
            for m in db.query(DomainMembership.user_id)
            .filter(
                DomainMembership.domain_id == domain_id,
                DomainMembership.status == MembershipStatus.active,
            )
            .all()
        ]
        query = query.filter(User.id.in_(domain_user_ids)) if domain_user_ids else query.filter(User.id == -1)
    elif auth_ids is not None:
        if not auth_ids:
            query = query.filter(User.id == -1)
        else:
            scoped_user_ids = [
                m.user_id
                for m in db.query(DomainMembership.user_id)
                .filter(
                    DomainMembership.domain_id.in_(auth_ids),
                    DomainMembership.status == MembershipStatus.active,
                )
                .distinct()
                .all()
            ]
            query = query.filter(User.id.in_(scoped_user_ids)) if scoped_user_ids else query.filter(User.id == -1)

    if status_filter:
        query = query.filter(User.account_status == status_filter)

    if team_id:
        query = query.filter(StudentProfile.team_id == team_id)

    if search:
        search_pattern = f"%{search}%"
        query = query.filter(
            (StudentProfile.full_name.ilike(search_pattern))
            | (StudentProfile.student_id.ilike(search_pattern))
            | (User.email.ilike(search_pattern))
        )

    total = query.count()
    offset = (page - 1) * page_size
    records = query.order_by(StudentProfile.id.desc()).offset(offset).limit(page_size).all()

    items = []
    for sp, u in records:
        team_name = sp.team.name if sp.team else None
        role_name = sp.role.name if sp.role else None
        enrolled_domains = [
            {
                "id": m.domain.id,
                "name": m.domain.name,
                "code": m.domain.code,
                "status": m.status.value,
                "role": m.role.value,
            }
            for m in u.domain_memberships
            if m.domain and m.status == MembershipStatus.active
        ]
        items.append({
            "id": sp.id,
            "user_id": u.id,
            "full_name": sp.full_name,
            "student_id": sp.student_id,
            "email": u.email,
            "avatar_url": u.avatar_url,
            "phone": sp.phone,
            "team_id": sp.team_id,
            "team_name": team_name,
            "role_id": sp.role_id,
            "role_name": role_name,
            "enrolled_domains": enrolled_domains,
            "account_status": u.account_status.value,
            "last_login": u.last_login,
            "created_at": sp.created_at,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size,
    }


def resolve_student_display_name(student_user: Optional[User], profile: Optional[StudentProfile] = None) -> str:
    """Resolve student display name according to approved 3-step priority:
    1. Valid, non-empty student_profiles.full_name
    2. Valid, non-empty users.full_name
    3. 'Profile Pending'
    Never fabricates a student's name from their email address.
    """
    if profile and profile.full_name and profile.full_name.strip():
        return profile.full_name.strip()
    if student_user:
        sp = getattr(student_user, "student_profile", None) or profile
        if sp and sp.full_name and sp.full_name.strip():
            return sp.full_name.strip()
        if student_user.full_name and student_user.full_name.strip():
            return student_user.full_name.strip()
    return "Profile Pending"


def _derive_student_progress_status(
    tasks_total: int,
    tasks_approved: int,
    pending_review: int,
    changes_requested: int,
    overdue: int,
    in_progress: int,
) -> str:
    """Deterministic progress status label matching approved specification."""
    if tasks_total > 0 and tasks_approved >= tasks_total:
        return "Completed"
    if changes_requested > 0 or overdue > 0:
        return "Needs Attention"
    if pending_review > 0:
        return "Pending Review"
    if tasks_approved > 0 or in_progress > 0:
        return "In Progress"
    return "Not Started"


def _compute_student_domain_progress(
    db: Session,
    student_user: User,
    team_id: Optional[int],
    domain: Domain,
    phase_title_map: Dict[tuple, str],
    include_task_details: bool = False,
) -> Dict[str, Any]:
    """Compute verified practical progress for a single student within a single domain.
    Strictly reuses get_student_task_progress():
    - Only ReviewDecision.approved counts toward completion %.
    - Submitted / under_review, changes_requested / rejected, overdue, in_progress, not_started stay separated.
    """
    assignment_subq = db.query(TaskAssignment.task_id).filter(
        or_(
            TaskAssignment.user_id == student_user.id,
            TaskAssignment.team_id == team_id if team_id else False,
        )
    )
    domain_tasks = (
        db.query(Task)
        .filter(
            Task.domain_id == domain.id,
            Task.is_published == True,
            Task.is_archived == False,
            or_(Task.assignment_type == AssignmentType.all, Task.id.in_(assignment_subq)),
        )
        .order_by(Task.phase_number.asc(), Task.week_number.asc(), Task.order_index.asc(), Task.id.asc())
        .all()
    )

    mandatory_tasks = [t for t in domain_tasks if t.is_mandatory is not False]
    completion_scope = mandatory_tasks if len(mandatory_tasks) > 0 else domain_tasks
    completion_scope_ids = {t.id for t in completion_scope}

    tasks_total = len(completion_scope)
    tasks_approved = 0
    pending_review = 0
    changes_requested = 0
    overdue = 0
    in_progress = 0
    not_started = 0
    last_activity_dt: Optional[datetime] = None

    def _bump_activity(dt: Optional[datetime]):
        nonlocal last_activity_dt
        if not dt:
            return
        dt_naive = dt.replace(tzinfo=None) if dt.tzinfo else dt
        if last_activity_dt is None or dt_naive > last_activity_dt:
            last_activity_dt = dt_naive

    phase_buckets: Dict[tuple, Dict[str, Any]] = {}
    outstanding_items: List[Dict[str, Any]] = []

    for t in domain_tasks:
        derived_status, latest_sub, latest_rev = get_student_task_progress(db, student_user.id, t)
        if latest_sub and latest_sub.submitted_at:
            _bump_activity(latest_sub.submitted_at)
        if latest_rev and latest_rev.reviewed_at:
            _bump_activity(latest_rev.reviewed_at)

        in_scope = t.id in completion_scope_ids
        if in_scope:
            if derived_status == "approved":
                tasks_approved += 1
            elif derived_status in ("submitted", "under_review"):
                pending_review += 1
            elif derived_status in ("changes_requested", "rejected"):
                changes_requested += 1
            elif derived_status == "overdue":
                overdue += 1
            elif derived_status == "in_progress":
                in_progress += 1
            else:
                not_started += 1

        p_num = t.phase_number or 1
        w_num = t.week_number or 1
        p_key = (p_num, w_num)
        if p_key not in phase_buckets:
            phase_buckets[p_key] = {
                "phase_number": p_num,
                "phase_title": phase_title_map.get((domain.id, p_num), f"Phase {p_num}"),
                "week_number": w_num,
                "tasks_total": 0,
                "tasks_approved": 0,
                "pending_review_count": 0,
                "changes_requested_count": 0,
                "overdue_count": 0,
                "tasks": [],
            }
        bucket = phase_buckets[p_key]
        if in_scope:
            bucket["tasks_total"] += 1
            if derived_status == "approved":
                bucket["tasks_approved"] += 1
            elif derived_status in ("submitted", "under_review"):
                bucket["pending_review_count"] += 1
            elif derived_status in ("changes_requested", "rejected"):
                bucket["changes_requested_count"] += 1
            elif derived_status == "overdue":
                bucket["overdue_count"] += 1

        if include_task_details:
            rev_payload = None
            if latest_rev:
                rev_payload = {
                    "id": latest_rev.id,
                    "decision": latest_rev.decision.value,
                    "feedback": latest_rev.feedback,
                    "star_rating": latest_rev.star_rating,
                    "is_outstanding": bool(latest_rev.is_outstanding),
                    "reviewed_at": latest_rev.reviewed_at.isoformat() if latest_rev.reviewed_at else None,
                }
            task_entry = {
                "task_id": t.id,
                "title": t.title,
                "priority": t.priority.value if t.priority else "medium",
                "is_mandatory": t.is_mandatory is not False,
                "phase_number": p_num,
                "week_number": w_num,
                "deadline": t.deadline.isoformat() if t.deadline else None,
                "status": derived_status,
                "submission_id": latest_sub.id if latest_sub else None,
                "submission_version": latest_sub.version if latest_sub else None,
                "submitted_at": latest_sub.submitted_at.isoformat() if (latest_sub and latest_sub.submitted_at) else None,
                "submission_link": latest_sub.link if latest_sub else None,
                "latest_review": rev_payload,
                "domain_id": domain.id,
                "domain_name": domain.name,
            }
            bucket["tasks"].append(task_entry)
            if derived_status in ("changes_requested", "rejected", "overdue", "submitted", "under_review"):
                outstanding_items.append(task_entry)

    # Active badges earned in this domain
    earned_badges_count = (
        db.query(StudentBadge.id)
        .filter(
            StudentBadge.user_id == student_user.id,
            StudentBadge.domain_id == domain.id,
            StudentBadge.revoked_at.is_(None),
        )
        .count()
    )

    progress_percent = round((tasks_approved / tasks_total) * 100) if tasks_total > 0 else 0
    derived_label = _derive_student_progress_status(
        tasks_total=tasks_total,
        tasks_approved=tasks_approved,
        pending_review=pending_review,
        changes_requested=changes_requested,
        overdue=overdue,
        in_progress=in_progress,
    )

    # Determine current phase (first phase with unapproved tasks, or highest phase, or Phase 1)
    sorted_phase_keys = sorted(phase_buckets.keys())
    phases_list = []
    current_phase_num = 1
    current_phase_title = phase_title_map.get((domain.id, 1), "Phase 1")
    found_active_phase = False

    for pk in sorted_phase_keys:
        b = phase_buckets[pk]
        b["is_completed"] = b["tasks_total"] > 0 and b["tasks_approved"] >= b["tasks_total"]
        if not found_active_phase and not b["is_completed"]:
            current_phase_num = b["phase_number"]
            current_phase_title = b["phase_title"]
            found_active_phase = True
        phases_list.append(b)

    if not found_active_phase and phases_list:
        current_phase_num = phases_list[-1]["phase_number"]
        current_phase_title = phases_list[-1]["phase_title"]

    if student_user.last_login:
        _bump_activity(student_user.last_login)

    result = {
        "domain_id": domain.id,
        "domain_name": domain.name,
        "domain_code": domain.code,
        "current_phase_number": current_phase_num,
        "current_phase_title": current_phase_title,
        "tasks_approved": tasks_approved,
        "tasks_total": tasks_total,
        "total_assigned_tasks": len(domain_tasks),
        "uses_mandatory_scope": len(mandatory_tasks) > 0,
        "progress_percent": progress_percent,
        "pending_review_count": pending_review,
        "changes_requested_count": changes_requested,
        "overdue_count": overdue,
        "in_progress_count": in_progress,
        "not_started_count": not_started,
        "needs_attention_count": changes_requested + overdue,
        "earned_badges_count": earned_badges_count,
        "status": derived_label,
        "last_activity_at": last_activity_dt.isoformat() if last_activity_dt else None,
    }
    if include_task_details:
        result["phases"] = phases_list
        result["outstanding_tasks"] = outstanding_items
    return result


@router.get("/progress", response_model=dict)
def list_student_progress(
    domain_id: Optional[int] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Authorized Admin: Real database-backed Student Progress overview with strict 4-role domain isolation."""
    auth_ids = get_authorized_domain_ids(admin_user, db)
    if domain_id is not None:
        require_domain_admin_access(admin_user, domain_id, db)

    if auth_ids is not None and len(auth_ids) == 0:
        return {
            "summary": {
                "total_students": 0,
                "actively_progressing": 0,
                "pending_reviews": 0,
                "outstanding_work": 0,
            },
            "items": [],
        }

    # Resolve target domains for scoping
    domain_q = db.query(Domain).filter(Domain.is_active == True)
    if domain_id is not None:
        domain_q = domain_q.filter(Domain.id == domain_id)
    elif auth_ids is not None:
        domain_q = domain_q.filter(Domain.id.in_(auth_ids))
    scoped_domains = domain_q.all()
    scoped_domain_map = {d.id: d for d in scoped_domains}
    scoped_domain_ids = list(scoped_domain_map.keys())

    if not scoped_domain_ids:
        return {
            "summary": {
                "total_students": 0,
                "actively_progressing": 0,
                "pending_reviews": 0,
                "outstanding_work": 0,
            },
            "items": [],
        }

    phase_title_map = {
        (p.domain_id, p.phase_number): p.title
        for p in db.query(CurriculumPhase)
        .filter(CurriculumPhase.domain_id.in_(scoped_domain_ids), CurriculumPhase.is_archived == False)
        .all()
    }

    # Find students actively enrolled in scoped domain(s)
    memberships = (
        db.query(DomainMembership, User)
        .join(User, DomainMembership.user_id == User.id)
        .filter(
            DomainMembership.domain_id.in_(scoped_domain_ids),
            DomainMembership.status == MembershipStatus.active,
            User.role == UserRole.student,
        )
        .all()
    )

    student_domains_map: Dict[int, List[Domain]] = {}
    student_users_map: Dict[int, User] = {}
    for m, u in memberships:
        dom = scoped_domain_map.get(m.domain_id)
        if not dom:
            continue
        student_users_map[u.id] = u
        student_domains_map.setdefault(u.id, []).append(dom)

    all_rows = []
    for uid, stu in student_users_map.items():
        sp = stu.student_profile
        team_id = sp.team_id if sp else None
        full_name = resolve_student_display_name(stu, sp)
        student_reg_id = sp.student_id if sp else "N/A"
        doms = student_domains_map.get(uid, [])

        dom_results = [
            _compute_student_domain_progress(db, stu, team_id, d, phase_title_map, include_task_details=False)
            for d in doms
        ]

        total_approved = sum(r["tasks_approved"] for r in dom_results)
        total_tasks = sum(r["tasks_total"] for r in dom_results)
        total_pending = sum(r["pending_review_count"] for r in dom_results)
        total_changes = sum(r["changes_requested_count"] for r in dom_results)
        total_overdue = sum(r["overdue_count"] for r in dom_results)
        total_in_prog = sum(r["in_progress_count"] for r in dom_results)
        total_badges = sum(r["earned_badges_count"] for r in dom_results)
        overall_percent = round((total_approved / total_tasks) * 100) if total_tasks > 0 else 0
        overall_status = _derive_student_progress_status(
            tasks_total=total_tasks,
            tasks_approved=total_approved,
            pending_review=total_pending,
            changes_requested=total_changes,
            overdue=total_overdue,
            in_progress=total_in_prog,
        )

        # Latest activity across domains
        act_dates = [r["last_activity_at"] for r in dom_results if r["last_activity_at"]]
        last_activity_at = max(act_dates) if act_dates else (stu.last_login.isoformat() if stu.last_login else None)
        primary_phase = dom_results[0]["current_phase_title"] if dom_results else "Phase 1"

        all_rows.append({
            "user_id": stu.id,
            "profile_id": sp.id if sp else None,
            "full_name": full_name,
            "email": stu.email,
            "student_id": student_reg_id,
            "avatar_url": stu.avatar_url,
            "account_status": stu.account_status.value,
            "team_name": sp.team.name if (sp and sp.team) else None,
            "enrolled_domains": [{"id": d.id, "name": d.name, "code": d.code} for d in doms],
            "current_phase_title": primary_phase,
            "tasks_approved": total_approved,
            "tasks_total": total_tasks,
            "progress_percent": overall_percent,
            "pending_review_count": total_pending,
            "changes_requested_count": total_changes,
            "overdue_count": total_overdue,
            "needs_attention_count": total_changes + total_overdue,
            "earned_badges_count": total_badges,
            "last_activity_at": last_activity_at,
            "status": overall_status,
        })

    # Real summary counts across the domain-scoped student cohort (before search/status table filters)
    summary = {
        "total_students": len(all_rows),
        "actively_progressing": sum(
            1 for r in all_rows
            if r["status"] in ("In Progress", "Pending Review", "Completed") or r["tasks_approved"] > 0
        ),
        "pending_reviews": sum(1 for r in all_rows if r["pending_review_count"] > 0),
        "outstanding_work": sum(1 for r in all_rows if r["needs_attention_count"] > 0),
    }

    # Apply table search & status filters
    filtered = all_rows
    if status_filter and status_filter.strip():
        sf = status_filter.strip().lower()
        filtered = [r for r in filtered if r["status"].lower() == sf]
    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            r for r in filtered
            if q in (r["full_name"] or "").lower()
            or q in (r["email"] or "").lower()
            or q in (r["student_id"] or "").lower()
            or q in (r["current_phase_title"] or "").lower()
        ]

    # Sort: Needs Attention & Pending Review first, then by progress descending, then name
    priority_rank = {
        "Needs Attention": 0,
        "Pending Review": 1,
        "In Progress": 2,
        "Completed": 3,
        "Not Started": 4,
    }
    filtered.sort(key=lambda r: (priority_rank.get(r["status"], 9), -r["progress_percent"], (r["full_name"] or "").lower()))

    return {
        "summary": summary,
        "items": filtered,
    }


@router.get("/{user_id}/progress", response_model=dict)
def get_student_progress_detail(
    user_id: int,
    domain_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Authorized Admin: Detailed individual student progress across authorized enrolled domains."""
    student_user = db.query(User).filter(User.id == user_id, User.role == UserRole.student).first()
    if not student_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")

    _ensure_admin_can_access_student(admin_user, student_user.id, db)

    auth_ids = get_authorized_domain_ids(admin_user, db)
    if domain_id is not None:
        require_domain_admin_access(admin_user, domain_id, db)

    memberships_q = (
        db.query(DomainMembership, Domain)
        .join(Domain, DomainMembership.domain_id == Domain.id)
        .filter(
            DomainMembership.user_id == student_user.id,
            DomainMembership.status == MembershipStatus.active,
            Domain.is_active == True,
        )
    )
    if domain_id is not None:
        memberships_q = memberships_q.filter(Domain.id == domain_id)
    elif auth_ids is not None:
        memberships_q = memberships_q.filter(Domain.id.in_(auth_ids))

    enrolled_domains = [d for _, d in memberships_q.all()]
    enrolled_domain_ids = [d.id for d in enrolled_domains]

    phase_title_map = {
        (p.domain_id, p.phase_number): p.title
        for p in db.query(CurriculumPhase)
        .filter(CurriculumPhase.domain_id.in_(enrolled_domain_ids), CurriculumPhase.is_archived == False)
        .all()
    } if enrolled_domain_ids else {}

    sp = student_user.student_profile
    team_id = sp.team_id if sp else None

    domain_cards = []
    all_outstanding = []
    for d in enrolled_domains:
        card = _compute_student_domain_progress(
            db, student_user, team_id, d, phase_title_map, include_task_details=True
        )
        all_outstanding.extend(card.pop("outstanding_tasks", []))
        domain_cards.append(card)

    # Achievement History (scoped to authorized domains)
    badges_q = db.query(StudentBadge).filter(
        StudentBadge.user_id == student_user.id,
        StudentBadge.revoked_at.is_(None),
    )
    if domain_id is not None:
        badges_q = badges_q.filter(StudentBadge.domain_id == domain_id)
    elif auth_ids is not None:
        badges_q = badges_q.filter(StudentBadge.domain_id.in_(auth_ids))

    achievements = []
    for sb in badges_q.order_by(StudentBadge.awarded_at.desc()).all():
        b = sb.badge
        dom = sb.domain
        achievements.append({
            "id": sb.id,
            "badge_id": b.id if b else None,
            "badge_title": b.title if b else "Achievement Badge",
            "badge_description": b.description if b else "",
            "category": b.category if b else "Technical Milestone",
            "difficulty_level": b.difficulty_level if b else "Beginner",
            "artwork_url": b.artwork_url if b else None,
            "domain_name": dom.name if dom else "Technical Track",
            "verification_id": sb.verification_id,
            "awarded_at": sb.awarded_at.isoformat() if sb.awarded_at else None,
        })

    # Read-only Phase/Week Star Awards (strictly separate from task progress % and badges)
    star_rows = (
        db.query(StudentStarAward)
        .filter(
            StudentStarAward.student_id == student_user.id,
            StudentStarAward.domain_id.in_(enrolled_domain_ids),
        )
        .order_by(StudentStarAward.awarded_at.desc(), StudentStarAward.id.desc())
        .all()
    ) if enrolled_domain_ids else []
    star_awards = [
        {
            "id": sa.id,
            "domain_id": sa.domain_id,
            "domain_name": sa.domain.name if sa.domain else None,
            "target_type": sa.target_type,
            "phase_number": sa.phase_number,
            "week_number": sa.week_number,
            "target_title": sa.target_title_snapshot,
            "stars": sa.stars,
            "reason": sa.reason,
            "awarded_by_name": sa.awarded_by_user.display_name if sa.awarded_by_user else None,
            "awarded_at": sa.awarded_at.isoformat() if sa.awarded_at else None,
            "updated_at": sa.updated_at.isoformat() if sa.updated_at else None,
        }
        for sa in star_rows
    ]

    return {
        "student": {
            "user_id": student_user.id,
            "profile_id": sp.id if sp else None,
            "full_name": resolve_student_display_name(student_user, sp),
            "email": student_user.email,
            "student_id": sp.student_id if sp else "N/A",
            "avatar_url": student_user.avatar_url,
            "account_status": student_user.account_status.value,
            "team_name": sp.team.name if (sp and sp.team) else "Unassigned",
            "role_name": sp.role.name if (sp and sp.role) else "Member",
            "last_login": student_user.last_login.isoformat() if student_user.last_login else None,
        },
        "domains": domain_cards,
        "outstanding_work": all_outstanding,
        "achievements": achievements,
        "star_awards": star_awards,
        "total_stars": sum(sa["stars"] for sa in star_awards),
    }


@router.get("/{student_id_or_profile_id}")
def get_student(
    student_id_or_profile_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get single student profile.
    - Super/Main Admin: any student.
    - Domain Admin: students enrolled in their assigned domain(s) only.
    - Student: own profile only.
    """
    sp = db.query(StudentProfile).filter(StudentProfile.id == student_id_or_profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    if current_user.is_admin:
        _ensure_admin_can_access_student(current_user, sp.user_id, db)
    elif sp.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    u = sp.user
    return {
        "id": sp.id,
        "user_id": u.id,
        "full_name": sp.full_name,
        "student_id": sp.student_id,
        "email": u.email,
        "avatar_url": u.avatar_url,
        "phone": sp.phone,
        "team_id": sp.team_id,
        "team_name": sp.team.name if sp.team else None,
        "role_id": sp.role_id,
        "role_name": sp.role.name if sp.role else None,
        "account_status": u.account_status.value,
        "last_login": u.last_login,
        "created_at": sp.created_at,
    }


@router.put("/{profile_id}")
def update_student(
    profile_id: int,
    update_data: StudentUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin updates student details (scoped to assigned domains for Domain Admins)."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    _ensure_admin_can_access_student(admin_user, sp.user_id, db)

    if update_data.full_name is not None:
        cleaned_name = update_data.full_name.strip()
        if not cleaned_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Student name cannot be empty or whitespace only.",
            )
        sp.full_name = cleaned_name
        if sp.user:
            sp.user.full_name = cleaned_name
    if update_data.phone is not None:
        sp.phone = update_data.phone
    if update_data.team_id is not None:
        sp.team_id = update_data.team_id
    if update_data.role_id is not None:
        sp.role_id = update_data.role_id

    try:
        log_audit(
            db,
            actor_id=admin_user.id,
            action="UPDATE_STUDENT_PROFILE",
            entity_type="student_profile",
            entity_id=sp.id,
            details={"user_id": sp.user_id, "full_name": sp.full_name, "team_id": sp.team_id},
        )
        db.commit()
        db.refresh(sp)
    except Exception:
        db.rollback()
        raise
    return {"message": "Student profile updated successfully", "id": sp.id}


@router.patch("/{profile_id}/status")
def change_student_status(
    profile_id: int,
    req: StatusChangeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin only: Modify a student's global account status (active, disabled, pending)."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    valid_statuses = [s.value for s in AccountStatus]
    if req.status not in valid_statuses:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid status. Must be one of {valid_statuses}")

    user = sp.user
    old_status = user.account_status.value
    user.account_status = AccountStatus(req.status)

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_USER_STATUS",
        entity_type="user",
        entity_id=user.id,
        details={"old_status": old_status, "new_status": req.status},
    )
    db.commit()

    return {"message": f"Account status updated to {req.status}"}


@router.post("/{profile_id}/resend-invitation")
def resend_invitation(
    profile_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin regenerates an activation link for a pending/expired student only."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    _ensure_admin_can_access_student(admin_user, sp.user_id, db)

    user = sp.user
    if user.account_status == AccountStatus.active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This student account is already active. Use password reset instead of re-sending an invitation.",
        )
    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This student account is disabled.",
        )

    token = create_access_token(data={"sub": user.email, "type": "activation"})
    notif = email_service.dispatch_email(
        db=db,
        event_type="student_invitation",
        recipient_email=user.email,
        template_data={
            "name": sp.full_name,
            "student_id": sp.student_id,
            "token": token,
        },
        recipient_user_id=user.id,
        idempotency_key=f"invite-resend-{user.id}-{uuid.uuid4().hex[:8]}",
    )
    email_sent = notif.status == "sent"
    log_audit(
        db,
        actor_id=admin_user.id,
        action="RESEND_STUDENT_INVITATION",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "email_sent": email_sent, "email_log_id": notif.id},
    )
    db.commit()

    return {
        "message": (
            f"Invitation email sent to {user.email}"
            if email_sent
            else f"Invitation regenerated for {user.email}, but email delivery failed. Check Email Logs to retry."
        ),
        "email_sent": email_sent,
        "email_error": notif.failure_reason if not email_sent else None,
        "email_log_id": notif.id,
    }


@router.post("/preview-csv")
async def preview_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin uploads CSV for preview and validation before confirming import."""
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File must be a CSV (.csv)")

    content = await file.read()
    csv_text = content.decode("utf-8", errors="replace")

    existing_emails = {u.email for u in db.query(User.email).all()}
    existing_student_ids = {s.student_id for s in db.query(StudentProfile.student_id).all()}
    teams_dict = {t.name.lower(): t.id for t in db.query(Team).all()}
    roles_dict = {r.name.lower(): r.id for r in db.query(Role).all()}

    valid_rows, invalid_rows = parse_students_csv(
        csv_text, existing_emails, existing_student_ids, teams_dict, roles_dict
    )

    return {
        "total_rows": len(valid_rows) + len(invalid_rows),
        "valid_count": len(valid_rows),
        "invalid_count": len(invalid_rows),
        "valid_rows": valid_rows,
        "invalid_rows": invalid_rows,
    }


@router.post("/confirm-bulk-import")
def confirm_bulk_import(
    req: BulkInviteRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin confirms bulk onboarding of validated students (Domain Admins scoped to authorized domain)."""
    target_domain_id = req.domain_id
    if admin_user.role == UserRole.domain_admin:
        if target_domain_id is None:
            auth_ids = get_authorized_domain_ids(admin_user, db) or []
            if len(auth_ids) == 1:
                target_domain_id = auth_ids[0]
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Domain Admins must specify an authorized domain_id for bulk import.",
                )
        require_domain_admin_access(admin_user, target_domain_id, db)

    if target_domain_id is not None:
        if not db.query(Domain).filter(Domain.id == target_domain_id).first():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Domain not found")

    created_count = 0
    created_students = []

    for item in req.students:
        email = item.get("email")
        student_id = item.get("student_id")
        full_name = item.get("full_name")
        team_id = item.get("team_id")
        role_id = item.get("role_id")
        phone = item.get("phone")

        if not email or not student_id or not full_name:
            continue

        if db.query(User).filter(User.email == email).first():
            continue
        if db.query(StudentProfile).filter(StudentProfile.student_id == student_id).first():
            continue

        cleaned_name = full_name.strip() if full_name and full_name.strip() else None
        new_user = User(
            email=email,
            full_name=cleaned_name,
            role=UserRole.student,
            account_status=AccountStatus.pending,
        )
        db.add(new_user)
        db.flush()

        profile = StudentProfile(
            user_id=new_user.id,
            full_name=cleaned_name,
            student_id=student_id,
            phone=phone,
            team_id=team_id,
            role_id=role_id,
        )
        db.add(profile)

        if target_domain_id is not None:
            db.add(DomainMembership(
                user_id=new_user.id,
                domain_id=target_domain_id,
                status=MembershipStatus.active,
                role=DomainRole.member,
            ))

        created_students.append((new_user, full_name, student_id))
        created_count += 1

    log_audit(
        db,
        actor_id=admin_user.id,
        action="BULK_IMPORT_STUDENTS",
        entity_type="student_profile",
        details={"created_count": created_count, "domain_id": target_domain_id},
    )
    db.commit()

    emails_sent = 0
    emails_failed = 0
    for new_user, full_name, student_id in created_students:
        token = create_access_token(data={"sub": new_user.email, "type": "activation"})
        notif = email_service.dispatch_email(
            db=db,
            event_type="student_invitation",
            recipient_email=new_user.email,
            template_data={
                "name": full_name,
                "student_id": student_id,
                "token": token,
            },
            recipient_user_id=new_user.id,
            idempotency_key=f"invite-{new_user.id}",
        )
        if notif.status == "sent":
            emails_sent += 1
        else:
            emails_failed += 1

    return {
        "message": (
            f"Onboarded {created_count} student(s): {emails_sent} invitation email(s) sent"
            + (f", {emails_failed} failed (retry in Email Logs)." if emails_failed else ".")
        ),
        "created_count": created_count,
        "emails_sent": emails_sent,
        "emails_failed": emails_failed,
    }


# ---------------------------------------------------------------------------
# Stage 6: Super Admin Permanent Student Deletion (Strictly SUPER_ADMIN Only)
# Separate from ordinary student deactivation / archiving.
# ---------------------------------------------------------------------------

def _collect_student_deletion_snapshot(db: Session, student_user: User) -> dict:
    """Gather exact real-time dependency counts and candidate student-owned file paths."""
    uid = student_user.id
    email_lower = (student_user.email or "").strip().lower()
    sp = student_user.student_profile

    sub_ids = [r[0] for r in db.query(Submission.id).filter(Submission.submitted_by == uid).all()]
    sub_files = (
        db.query(SubmissionFile).filter(SubmissionFile.submission_id.in_(sub_ids)).all()
        if sub_ids
        else []
    )
    reviews_count = (
        db.query(Review).filter(Review.submission_id.in_(sub_ids)).count()
        if sub_ids
        else 0
    )

    domain_memberships_count = db.query(DomainMembership).filter(DomainMembership.user_id == uid).count()
    task_assignments_count = db.query(TaskAssignment).filter(TaskAssignment.user_id == uid).count()
    task_progress_count = db.query(StudentTaskProgress).filter(StudentTaskProgress.user_id == uid).count()
    checklist_progress_count = db.query(StudentChecklistProgress).filter(StudentChecklistProgress.user_id == uid).count()
    project_submissions_count = db.query(ProjectSubmission).filter(ProjectSubmission.student_id == uid).count()
    phase_progress_count = db.query(StudentPhaseProgress).filter(StudentPhaseProgress.student_id == uid).count()
    star_awards_count = db.query(StudentStarAward).filter(StudentStarAward.student_id == uid).count()
    earned_badges_count = db.query(StudentBadge).filter(StudentBadge.user_id == uid).count()
    notifications_count = db.query(NotificationLog).filter(NotificationLog.recipient_id == uid).count()
    email_logs_count = db.query(EmailNotification).filter(
        or_(
            EmailNotification.recipient_user_id == uid,
            sa_func.lower(EmailNotification.recipient_email) == email_lower,
        )
    ).count()
    team_lead_refs_count = db.query(Team).filter(Team.team_lead_id == uid).count()

    has_avatar = bool(student_user.avatar_path)
    candidate_files = []
    if student_user.avatar_path:
        candidate_files.append(("avatar", student_user.avatar_path))
    for sf in sub_files:
        if sf.stored_path:
            candidate_files.append(("submission_file", sf.stored_path))

    counts = {
        "user_account": 1,
        "student_profile": 1 if sp else 0,
        "domain_memberships": domain_memberships_count,
        "task_assignments": task_assignments_count,
        "task_progress": task_progress_count,
        "checklist_progress": checklist_progress_count,
        "submissions": len(sub_ids),
        "submission_files": len(sub_files),
        "reviews": reviews_count,
        "project_submissions": project_submissions_count,
        "phase_progress": phase_progress_count,
        "star_awards": star_awards_count,
        "earned_badges": earned_badges_count,
        "notifications": notifications_count,
        "email_logs": email_logs_count,
        "uploaded_files_total": len(candidate_files),
        "avatar_file": 1 if has_avatar else 0,
    }

    return {
        "submission_ids": sub_ids,
        "candidate_files": candidate_files,
        "counts": counts,
        "nullified_references": {
            "team_lead_links": team_lead_refs_count,
        },
        "accepted_identifiers": [
            x for x in [student_user.email, sp.student_id if sp else None] if x
        ],
    }


@router.get("/{user_id}/deletion-preview", response_model=dict)
def get_student_deletion_preview(
    user_id: int,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """SUPER_ADMIN ONLY: Inspect exact real dependency counts before permanent student deletion."""
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student account not found.")
    if target.id == super_admin.id or target.role != UserRole.student:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Permanent student deletion can only target student accounts.",
        )

    sp = target.student_profile
    dom_rows = (
        db.query(Domain.name)
        .join(DomainMembership, DomainMembership.domain_id == Domain.id)
        .filter(DomainMembership.user_id == target.id)
        .all()
    )
    snap = _collect_student_deletion_snapshot(db, target)

    return {
        "student": {
            "user_id": target.id,
            "profile_id": sp.id if sp else None,
            "full_name": resolve_student_display_name(target, sp),
            "email": target.email,
            "student_id": sp.student_id if sp else None,
            "account_status": target.account_status.value,
            "enrolled_domains": [r[0] for r in dom_rows],
            "created_at": target.created_at.isoformat() if target.created_at else None,
        },
        "dependencies": snap["counts"],
        "shared_records_preserved": {
            "team_lead_links_to_nullify": snap["nullified_references"]["team_lead_links"],
            "note": "Shared projects, shared curriculum resources, badge definitions, teams, other students' records, and institutional audit logs are never deleted.",
        },
        "accepted_identifiers": snap["accepted_identifiers"],
    }


@router.post("/{user_id}/permanent-delete", response_model=dict)
def permanently_delete_student(
    user_id: int,
    req: PermanentDeleteStudentRequest,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """SUPER_ADMIN ONLY: Permanently delete a student and all eligible student-specific records & files.
    - Explicit child-before-parent atomic transaction (safe even when SQLite foreign_keys PRAGMA is off).
    - Preserves shared projects, resources, teams, badges, other students, and institutional audit logs.
    - Records minimal PII-free deletion audit trail.
    - Revokes local JWTs (and Firebase session/user if configured) and cleans up disk files post-commit.
    """
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student account not found.")
    if target.id == super_admin.id or target.role != UserRole.student:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Permanent student deletion can only target student accounts.",
        )

    if not req.explicit_confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit confirmation is required before permanently deleting a student.",
        )

    sp = target.student_profile
    provided_id = (req.confirm_identifier or "").strip()
    valid_email = (target.email or "").strip().lower()
    valid_reg = (sp.student_id or "").strip() if sp and sp.student_id else ""

    matches_email = bool(valid_email and provided_id.lower() == valid_email)
    matches_reg = bool(valid_reg and provided_id == valid_reg)
    if not (matches_email or matches_reg):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirmation identifier does not match this student's exact email or student ID.",
        )

    snap = _collect_student_deletion_snapshot(db, target)
    sub_ids = snap["submission_ids"]
    candidate_files = snap["candidate_files"]
    auth_uid_copy = target.auth_uid
    identifier_hash = hashlib.sha256(valid_email.encode("utf-8")).hexdigest()[:16] if valid_email else None

    deleted_counts = {}
    nullified_refs = {}
    audit_entry = None

    try:
        # Step 1: Safely nullify shared institutional FK references (preserve shared records)
        nullified_refs["teams_team_lead"] = (
            db.query(Team).filter(Team.team_lead_id == user_id).update({Team.team_lead_id: None}, synchronize_session=False)
        )
        nullified_refs["tasks_created_by"] = (
            db.query(Task).filter(Task.created_by == user_id).update({Task.created_by: None}, synchronize_session=False)
        )
        nullified_refs["events_created_by"] = (
            db.query(Event).filter(Event.created_by == user_id).update({Event.created_by: None}, synchronize_session=False)
        )
        nullified_refs["announcements_created_by"] = (
            db.query(Announcement).filter(Announcement.created_by == user_id).update({Announcement.created_by: None}, synchronize_session=False)
        )
        nullified_refs["badges_created_by"] = (
            db.query(Badge).filter(Badge.created_by == user_id).update({Badge.created_by: None}, synchronize_session=False)
        )
        nullified_refs["badges_updated_by"] = (
            db.query(Badge).filter(Badge.updated_by == user_id).update({Badge.updated_by: None}, synchronize_session=False)
        )
        nullified_refs["resources_uploaded_by"] = (
            db.query(CurriculumResource).filter(CurriculumResource.uploaded_by == user_id).update({CurriculumResource.uploaded_by: None}, synchronize_session=False)
        )
        nullified_refs["reviews_reviewer"] = (
            db.query(Review).filter(Review.reviewer_id == user_id).update({Review.reviewer_id: None}, synchronize_session=False)
        )
        nullified_refs["project_submissions_reviewer"] = (
            db.query(ProjectSubmission).filter(ProjectSubmission.reviewer_id == user_id).update({ProjectSubmission.reviewer_id: None}, synchronize_session=False)
        )
        nullified_refs["student_badges_awarded_by"] = (
            db.query(StudentBadge).filter(StudentBadge.awarded_by == user_id).update({StudentBadge.awarded_by: None}, synchronize_session=False)
        )
        nullified_refs["phase_progress_unlocked_by"] = (
            db.query(StudentPhaseProgress).filter(StudentPhaseProgress.unlocked_by == user_id).update({StudentPhaseProgress.unlocked_by: None}, synchronize_session=False)
        )
        nullified_refs["star_awards_actor"] = (
            db.query(StudentStarAward).filter(StudentStarAward.awarded_by == user_id).update({StudentStarAward.awarded_by: None}, synchronize_session=False)
            + db.query(StudentStarAward).filter(StudentStarAward.updated_by == user_id).update({StudentStarAward.updated_by: None}, synchronize_session=False)
        )
        nullified_refs["audit_logs_actor"] = (
            db.query(AuditLog).filter(AuditLog.actor_id == user_id).update({AuditLog.actor_id: None}, synchronize_session=False)
        )

        # Step 2: Explicit child-before-parent deletion of student-specific records
        deleted_counts["submission_files"] = (
            db.query(SubmissionFile).filter(SubmissionFile.submission_id.in_(sub_ids)).delete(synchronize_session=False)
            if sub_ids else 0
        )
        deleted_counts["reviews"] = (
            db.query(Review).filter(Review.submission_id.in_(sub_ids)).delete(synchronize_session=False)
            if sub_ids else 0
        )
        deleted_counts["submissions"] = (
            db.query(Submission).filter(Submission.submitted_by == user_id).delete(synchronize_session=False)
        )
        deleted_counts["checklist_progress"] = (
            db.query(StudentChecklistProgress).filter(StudentChecklistProgress.user_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["task_progress"] = (
            db.query(StudentTaskProgress).filter(StudentTaskProgress.user_id == user_id).delete(synchronize_session=False)
        )
        # Only delete direct user assignments — NEVER shared team assignments
        deleted_counts["task_assignments"] = (
            db.query(TaskAssignment).filter(TaskAssignment.user_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["project_submissions"] = (
            db.query(ProjectSubmission).filter(ProjectSubmission.student_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["phase_progress"] = (
            db.query(StudentPhaseProgress).filter(StudentPhaseProgress.student_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["star_awards"] = (
            db.query(StudentStarAward).filter(StudentStarAward.student_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["earned_badges"] = (
            db.query(StudentBadge).filter(StudentBadge.user_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["notifications"] = (
            db.query(NotificationLog).filter(NotificationLog.recipient_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["email_logs"] = (
            db.query(EmailNotification).filter(
                or_(
                    EmailNotification.recipient_user_id == user_id,
                    sa_func.lower(EmailNotification.recipient_email) == valid_email,
                )
            ).delete(synchronize_session=False)
        )
        deleted_counts["domain_memberships"] = (
            db.query(DomainMembership).filter(DomainMembership.user_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["student_profile"] = (
            db.query(StudentProfile).filter(StudentProfile.user_id == user_id).delete(synchronize_session=False)
        )
        deleted_counts["user_account"] = (
            db.query(User).filter(User.id == user_id).delete(synchronize_session=False)
        )

        # Step 3: Minimal PII-free institutional deletion audit record
        audit_entry = log_audit(
            db,
            actor_id=super_admin.id,
            action="PERMANENT_DELETE_STUDENT",
            entity_type="user",
            entity_id=user_id,
            details={
                "deleted_user_id": user_id,
                "identifier_hash": identifier_hash,
                "deleted_counts": deleted_counts,
                "nullified_references": nullified_refs,
            },
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Permanent student deletion failed during database transaction. All changes were rolled back and no files were removed.",
        ) from exc

    # Step 4: Post-commit authentication & session revocation
    auth_revocation = {
        "jwt_invalidated": True,
        "activation_links_invalidated": True,
        "firebase": "not_configured",
    }
    if settings.firebase_enabled and auth_uid_copy:
        try:
            from firebase_admin import auth as firebase_auth
            firebase_auth.revoke_refresh_tokens(auth_uid_copy)
            firebase_auth.delete_user(auth_uid_copy)
            auth_revocation["firebase"] = "revoked_and_deleted"
        except Exception:
            auth_revocation["firebase"] = "failed"

    # Step 5: Post-commit safe disk file cleanup (only student-owned files, never shared paths)
    file_cleanup = {
        "attempted": len(candidate_files),
        "deleted": 0,
        "already_missing": 0,
        "skipped_shared": 0,
        "failed": 0,
    }
    seen_paths = set()
    for kind, stored_path in candidate_files:
        if not stored_path or stored_path in seen_paths:
            continue
        seen_paths.add(stored_path)

        # Verify no remaining DB record references this exact stored path
        still_referenced = False
        if kind == "avatar":
            still_referenced = db.query(User.id).filter(User.avatar_path == stored_path).first() is not None
        else:
            still_referenced = db.query(SubmissionFile.id).filter(SubmissionFile.stored_path == stored_path).first() is not None

        if still_referenced:
            file_cleanup["skipped_shared"] += 1
            continue

        try:
            resolved_path = get_file_path(stored_path)
            removed = delete_file(str(resolved_path))
            if removed:
                file_cleanup["deleted"] += 1
            else:
                file_cleanup["failed"] += 1
        except FileNotFoundError:
            file_cleanup["already_missing"] += 1
        except Exception:
            file_cleanup["failed"] += 1

    # Step 6: Post-commit read-back verification (confirm 0 residual rows)
    residual = {
        "users": db.query(User.id).filter(User.id == user_id).count(),
        "student_profiles": db.query(StudentProfile.id).filter(StudentProfile.user_id == user_id).count(),
        "domain_memberships": db.query(DomainMembership.id).filter(DomainMembership.user_id == user_id).count(),
        "task_assignments": db.query(TaskAssignment.id).filter(TaskAssignment.user_id == user_id).count(),
        "task_progress": db.query(StudentTaskProgress.id).filter(StudentTaskProgress.user_id == user_id).count(),
        "checklist_progress": db.query(StudentChecklistProgress.id).filter(StudentChecklistProgress.user_id == user_id).count(),
        "submissions": db.query(Submission.id).filter(Submission.submitted_by == user_id).count(),
        "project_submissions": db.query(ProjectSubmission.id).filter(ProjectSubmission.student_id == user_id).count(),
        "phase_progress": db.query(StudentPhaseProgress.id).filter(StudentPhaseProgress.student_id == user_id).count(),
        "star_awards": db.query(StudentStarAward.id).filter(StudentStarAward.student_id == user_id).count(),
        "student_badges": db.query(StudentBadge.id).filter(StudentBadge.user_id == user_id).count(),
        "notification_logs": db.query(NotificationLog.id).filter(NotificationLog.recipient_id == user_id).count(),
        "email_notifications": db.query(EmailNotification.id).filter(
            or_(
                EmailNotification.recipient_user_id == user_id,
                sa_func.lower(EmailNotification.recipient_email) == valid_email,
            )
        ).count(),
    }
    residual_verified = all(v == 0 for v in residual.values())

    # Persist post-commit verification into the PII-free audit entry
    if audit_entry:
        try:
            refreshed_audit = db.query(AuditLog).filter(AuditLog.id == audit_entry.id).first()
            if refreshed_audit:
                refreshed_audit.details = {
                    "deleted_user_id": user_id,
                    "identifier_hash": identifier_hash,
                    "deleted_counts": deleted_counts,
                    "nullified_references": nullified_refs,
                    "file_cleanup": file_cleanup,
                    "auth_revocation": auth_revocation,
                    "residual_records_verified": residual_verified,
                }
                db.commit()
        except Exception:
            db.rollback()

    return {
        "message": (
            "Student permanently deleted and verified."
            if file_cleanup["failed"] == 0
            else "Student permanently deleted from database, but one or more files could not be removed from disk."
        ),
        "deleted_user_id": user_id,
        "deleted_counts": deleted_counts,
        "nullified_references": nullified_refs,
        "file_cleanup": file_cleanup,
        "auth_revocation": auth_revocation,
        "residual_records_verified": residual_verified,
        "audit_log_id": audit_entry.id if audit_entry else None,
    }
