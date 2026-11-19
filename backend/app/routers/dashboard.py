"""Dashboard router — metrics and overviews for Admin and Student."""

from typing import Optional
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.team import Team
from app.models.task import Task, TaskStatus
from app.models.task_progress import StudentTaskProgress, StudentProgressStatus
from app.models.curriculum import CurriculumPhase
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.task_assignment import TaskAssignment
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.models.learning_session import LearningSession
from app.models.badge import Badge, StudentBadge
from app.models.announcement import Announcement
from app.models.event import Event
from app.routers.sessions import parse_objectives_to_list, normalize_resource_dict
from app.services.task_progress_service import (
    get_student_task_progress,
    get_student_personalized_checklist,
    resolve_task_document,
    get_student_submission_summary,
)
from app.middleware.auth import (
    require_admin,
    require_active,
    get_authorized_domain_ids,
    require_domain_admin_access,
)
from app.utils.helpers import is_task_overdue

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("/admin")
def get_admin_dashboard(
    domain_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin dashboard metrics and overview with strict RBAC domain workspace isolation."""
    auth_ids = get_authorized_domain_ids(admin_user, db)
    if domain_id is not None:
        require_domain_admin_access(admin_user, domain_id, db)

    domain_obj = None
    if domain_id:
        domain_obj = db.query(Domain).filter(Domain.id == domain_id).first()

    now = datetime.now(timezone.utc)
    now_naive = now.replace(tzinfo=None)
    week_ahead_naive = now_naive + timedelta(days=7)

    # Determine effective domain scope (None = global for Super/Main Admin; list = scoped)
    scoped_domain_ids = [domain_id] if domain_obj else auth_ids

    if scoped_domain_ids is not None:
        if not scoped_domain_ids:
            enrolled_user_ids = []
        else:
            enrolled_user_ids = [
                m.user_id
                for m in db.query(DomainMembership.user_id)
                .join(User, User.id == DomainMembership.user_id)
                .filter(
                    DomainMembership.domain_id.in_(scoped_domain_ids),
                    DomainMembership.status == MembershipStatus.active,
                    User.role == UserRole.student,
                )
                .distinct()
                .all()
            ]
        total_students = db.query(User).filter(User.id.in_(enrolled_user_ids)).count() if enrolled_user_ids else 0
        active_students = (
            db.query(User)
            .filter(
                User.id.in_(enrolled_user_ids),
                User.account_status == AccountStatus.active,
            )
            .count()
            if enrolled_user_ids
            else 0
        )
        pending_invitations = (
            db.query(User)
            .filter(
                User.id.in_(enrolled_user_ids),
                User.account_status == AccountStatus.pending,
            )
            .count()
            if enrolled_user_ids
            else 0
        )

        active_teams = (
            db.query(StudentProfile.team_id)
            .filter(
                StudentProfile.user_id.in_(enrolled_user_ids),
                StudentProfile.team_id.isnot(None),
            )
            .distinct()
            .count()
            if enrolled_user_ids
            else 0
        )

        if scoped_domain_ids:
            all_tasks = (
                db.query(Task)
                .filter(
                    Task.domain_id.in_(scoped_domain_ids),
                    Task.is_published == True,
                    Task.is_archived == False,
                )
                .all()
            )
            all_subs = (
                db.query(Submission)
                .join(Task, Submission.task_id == Task.id)
                .filter(Task.domain_id.in_(scoped_domain_ids), Task.is_archived == False)
                .order_by(Submission.submitted_at.desc(), Submission.id.desc())
                .all()
            )
            sessions_list = (
                db.query(LearningSession)
                .filter(
                    LearningSession.domain_id.in_(scoped_domain_ids),
                    LearningSession.is_published == True,
                    LearningSession.is_archived == False,
                )
                .order_by(LearningSession.scheduled_at.asc().nulls_last(), LearningSession.phase_number.asc(), LearningSession.week_number.asc(), LearningSession.session_number.asc())
                .all()
            )
            active_phases_count = (
                db.query(CurriculumPhase)
                .filter(
                    CurriculumPhase.domain_id.in_(scoped_domain_ids),
                    CurriculumPhase.is_published == True,
                    CurriculumPhase.is_archived == False,
                )
                .count()
            )
        else:
            all_tasks = []
            all_subs = []
            sessions_list = []
            active_phases_count = 0
    else:
        enrolled_user_ids = [
            u.id for u in db.query(User.id).filter(User.role == UserRole.student).all()
        ]
        total_students = len(enrolled_user_ids)
        active_students = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.active).count()
        pending_invitations = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.pending).count()
        active_teams = db.query(Team).count()

        all_tasks = (
            db.query(Task)
            .filter(Task.is_published == True, Task.is_archived == False)
            .all()
        )
        all_subs = (
            db.query(Submission)
            .join(Task, Submission.task_id == Task.id)
            .filter(Task.is_archived == False)
            .order_by(Submission.submitted_at.desc(), Submission.id.desc())
            .all()
        )
        sessions_list = (
            db.query(LearningSession)
            .filter(LearningSession.is_published == True, LearningSession.is_archived == False)
            .order_by(LearningSession.scheduled_at.asc().nulls_last(), LearningSession.phase_number.asc(), LearningSession.week_number.asc(), LearningSession.session_number.asc())
            .all()
        )
        active_phases_count = (
            db.query(CurriculumPhase)
            .filter(CurriculumPhase.is_published == True, CurriculumPhase.is_archived == False)
            .count()
        )

    # Deduplicate to latest submission per (task_id, submitted_by) for accurate live review counts
    latest_sub_map = {}
    for s in all_subs:
        key = (s.task_id, s.submitted_by)
        if key not in latest_sub_map or s.version > latest_sub_map[key].version:
            latest_sub_map[key] = s

    pending_review_subs = []
    for s in latest_sub_map.values():
        if not s.reviews:
            pending_review_subs.append(s)
    pending_review_subs.sort(key=lambda x: x.submitted_at or now, reverse=True)
    pending_reviews = len(pending_review_subs)

    open_tasks = len(all_tasks)
    overdue_tasks = 0
    upcoming_deadlines_list = []
    for t in all_tasks:
        is_over = is_task_overdue(t.deadline, "in_progress") if t.deadline else False
        if is_over:
            overdue_tasks += 1
        if t.deadline:
            dl_naive = t.deadline.replace(tzinfo=None) if t.deadline.tzinfo else t.deadline
            sub_count = sum(1 for (tid, _) in latest_sub_map.keys() if tid == t.id)
            upcoming_deadlines_list.append({
                "id": t.id,
                "title": t.title,
                "domain_id": t.domain_id,
                "domain_name": t.domain.name if t.domain else None,
                "deadline": t.deadline.isoformat(),
                "is_overdue": is_over,
                "is_due_soon": (not is_over) and (dl_naive <= week_ahead_naive),
                "phase_number": t.phase_number,
                "week_number": t.week_number,
                "submissions_count": sub_count,
                "priority": t.priority.value if t.priority else "medium",
                "_sort_dt": dl_naive,
            })

    upcoming_deadlines_list.sort(key=lambda item: item["_sort_dt"])
    upcoming_deadlines_count = sum(1 for item in upcoming_deadlines_list if item["is_due_soon"] or item["is_overdue"])
    for item in upcoming_deadlines_list:
        item.pop("_sort_dt", None)

    def _serialize_sub(s: Submission):
        sp = s.submitter.student_profile if s.submitter else None
        latest_rev = sorted(s.reviews, key=lambda r: r.reviewed_at or r.created_at)[-1] if s.reviews else None
        rev_status = latest_rev.decision.value if latest_rev else "submitted"
        return {
            "id": s.id,
            "task_id": s.task_id,
            "task_title": s.task.title if s.task else None,
            "domain_name": s.task.domain.name if (s.task and s.task.domain) else None,
            "domain_code": s.task.domain.code if (s.task and s.task.domain) else None,
            "submitter_name": sp.full_name if sp else (s.submitter.display_name if s.submitter else "Student"),
            "submitter_avatar_url": s.submitter.avatar_url if s.submitter else None,
            "submitted_at": s.submitted_at,
            "version": s.version,
            "task_status": rev_status,
            "review_status": rev_status,
        }

    recent_subs_list = [_serialize_sub(s) for s in (pending_review_subs[:6] if pending_review_subs else all_subs[:6])]

    scheduled_sessions = [
        {
            "id": sess.id,
            "title": sess.title,
            "domain_id": sess.domain_id,
            "domain_name": sess.domain.name if sess.domain else None,
            "phase_number": sess.phase_number,
            "week_number": sess.week_number,
            "session_number": sess.session_number,
            "scheduled_at": sess.scheduled_at.isoformat() if sess.scheduled_at else None,
            "resources_count": len(sess.resources or []),
        }
        for sess in sessions_list[:5]
    ]

    # Students needing follow-up: pending activation OR unresolved revision/rejected work
    followup_map = {}
    if enrolled_user_ids:
        pending_users = (
            db.query(User, StudentProfile)
            .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
            .filter(User.id.in_(enrolled_user_ids), User.account_status == AccountStatus.pending)
            .limit(6)
            .all()
        )
        for u, sp in pending_users:
            followup_map[u.id] = {
                "user_id": u.id,
                "profile_id": sp.id if sp else None,
                "full_name": sp.full_name if sp else u.display_name,
                "student_id": sp.student_id if sp else None,
                "avatar_url": u.avatar_url,
                "reason": "Account activation pending",
                "status_badge": "pending",
            }

        revision_subs = [
            s for s in latest_sub_map.values()
            if s.reviews and sorted(s.reviews, key=lambda r: r.reviewed_at or r.created_at)[-1].decision in (ReviewDecision.revision_required, ReviewDecision.rejected)
        ]
        for s in revision_subs:
            u = s.submitter
            if not u or u.id in followup_map or u.account_status != AccountStatus.active:
                continue
            sp = u.student_profile
            dec = sorted(s.reviews, key=lambda r: r.reviewed_at or r.created_at)[-1].decision.value
            followup_map[u.id] = {
                "user_id": u.id,
                "profile_id": sp.id if sp else None,
                "full_name": sp.full_name if sp else u.display_name,
                "student_id": sp.student_id if sp else None,
                "avatar_url": u.avatar_url,
                "reason": f"Needs revision on {s.task.title}" if s.task else "Revision required",
                "status_badge": "changes_requested" if dec == "revision_required" else "rejected",
            }

    students_needing_followup = list(followup_map.values())[:6]

    domain_info = None
    if domain_obj:
        domain_info = {
            "id": domain_obj.id,
            "code": domain_obj.code,
            "name": domain_obj.name,
            "description": domain_obj.description,
            "icon": domain_obj.icon,
        }

    return {
        "domain_info": domain_info,
        "scope": {
            "role": admin_user.role.value,
            "is_global": scoped_domain_ids is None,
            "scoped_domain_ids": scoped_domain_ids,
            "has_assigned_domains": (scoped_domain_ids is None) or len(scoped_domain_ids) > 0,
        },
        "metrics": {
            "total_students": total_students,
            "active_students": active_students,
            "pending_invitations": pending_invitations,
            "active_teams": active_teams,
            "open_tasks": open_tasks,
            "overdue_tasks": overdue_tasks,
            "pending_reviews": pending_reviews,
            "upcoming_deadlines_count": upcoming_deadlines_count,
            "scheduled_sessions_count": len(sessions_list),
            "active_phases_count": active_phases_count,
        },
        "recent_submissions": recent_subs_list,
        "upcoming_deadlines": upcoming_deadlines_list[:6],
        "scheduled_sessions": scheduled_sessions,
        "students_needing_followup": students_needing_followup,
    }


@router.get("/student")
def get_student_dashboard(
    domain_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student dashboard overview — assigned tasks, enrolled domains, announcements, events."""
    sp = current_user.student_profile
    team_id = sp.team_id if sp else None

    # Get student's enrolled domains
    student_memberships = (
        db.query(DomainMembership, Domain)
        .join(Domain, DomainMembership.domain_id == Domain.id)
        .filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.status == MembershipStatus.active,
            Domain.is_active == True,
        )
        .all()
    )
    enrolled_domain_ids = [d.id for _, d in student_memberships]
    enrolled_domains_data = [
        {
            "id": d.id,
            "name": d.name,
            "code": d.code,
            "description": d.description,
            "icon": d.icon,
            "role": m.role.value,
        }
        for m, d in student_memberships
    ]

    # Strict domain isolation for students requesting a specific domain_id
    if current_user.role == UserRole.student and domain_id is not None:
        if domain_id not in enrolled_domain_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Domain Isolation: You are not actively enrolled in this technical domain.",
            )

    # Get student's tasks
    assignment_subquery = db.query(TaskAssignment.task_id).filter(
        or_(
            TaskAssignment.user_id == current_user.id,
            TaskAssignment.team_id == team_id if team_id else False,
        )
    )
    task_query = db.query(Task).filter(
        or_(
            Task.id.in_(assignment_subquery),
            Task.assignment_type == "all"
        ),
        Task.is_published == True,
    )

    if domain_id:
        task_query = task_query.filter(Task.domain_id == domain_id)
    else:
        # Enforce domain isolation: only show tasks from student's enrolled domains
        task_query = task_query.filter(
            or_(
                Task.domain_id.in_(enrolled_domain_ids),
                Task.domain_id == None
            )
        )

    tasks = task_query.order_by(Task.deadline.asc().nulls_last()).all()

    now = datetime.now(timezone.utc)
    task_items = []
    completed_count = 0
    in_progress_count = 0
    pending_count = 0
    mandatory_total = 0
    mandatory_approved = 0

    challenges_list = []
    for t in tasks:
        # Get student's personal task progress and personalized checklist
        derived_status, sub, latest_rev = get_student_task_progress(db, current_user.id, t)
        personalized_checklist = get_student_personalized_checklist(db, current_user.id, t)

        latest_review_dict = None
        star_rating = None
        is_outstanding = False
        if latest_rev:
            latest_review_dict = {
                "id": latest_rev.id,
                "decision": latest_rev.decision.value,
                "feedback": latest_rev.feedback,
                "comments": latest_rev.feedback,  # alias for frontend display
                "star_rating": latest_rev.star_rating,
                "is_outstanding": latest_rev.is_outstanding,
                "criteria_scores": latest_rev.criteria_scores or {},
                "reviewed_at": latest_rev.reviewed_at.isoformat() if latest_rev.reviewed_at else None,
            }
            star_rating = latest_rev.star_rating
            is_outstanding = latest_rev.is_outstanding

        submission_dict = None
        if sub:
            submission_dict = {
                "id": sub.id,
                "task_id": sub.task_id,
                "submitted_by": sub.submitted_by,
                "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
                "text_content": sub.text_content,
                "link": sub.link,
                "version": sub.version,
                "note": sub.note,
                "review": latest_review_dict,
            }

        challenge_status = derived_status

        is_mand = bool(t.is_mandatory if hasattr(t, "is_mandatory") and t.is_mandatory is not None else True)
        if is_mand:
            mandatory_total += 1
            if challenge_status == "approved":
                mandatory_approved += 1

        if challenge_status == "approved":
            completed_count += 1
        elif challenge_status in ["in_progress", "submitted", "changes_requested"]:
            in_progress_count += 1
        else:
            pending_count += 1

        # Resolve authorized, accessible linked document and full student submission summary
        related_resource = resolve_task_document(db, t)
        sub_summary = get_student_submission_summary(db, current_user.id, t.id)
        has_req_doc = bool(t.requirement_doc_stored_path or t.requirement_doc_name)

        dom = t.domain
        challenge_card = {
            "id": t.id,
            "title": t.title,
            "description": t.description,
            "priority": t.priority.value,
            "deadline": t.deadline.isoformat() if t.deadline else None,
            "status": challenge_status,
            "is_mandatory": is_mand,
            "learning_objectives": t.learning_objectives,
            "tools_required": t.tools_required,
            "expected_outcome": t.expected_outcome,
            "checklist": personalized_checklist,
            "requirement_doc_name": t.requirement_doc_name,
            "has_requirement_document": has_req_doc,
            "requirement_doc_mime_type": t.requirement_doc_mime_type if has_req_doc else None,
            "requirement_doc_size_bytes": t.requirement_doc_size_bytes if has_req_doc else None,
            "phase_number": t.phase_number,
            "week_number": t.week_number,
            "session_id": t.session_id,
            "submission_format": t.submission_format or "github_or_link",
            "related_resource_id": t.related_resource_id,
            "related_resource": related_resource,
            "has_document": (related_resource is not None) or has_req_doc,
            "order_index": t.order_index,
            "domain_id": t.domain_id,
            "domain_name": dom.name if dom else "Technical Track",
            "domain_code": dom.code if dom else None,
            "has_submission": sub is not None,
            "submission_id": sub.id if sub else None,
            "submitted_at": sub.submitted_at.isoformat() if sub else None,
            "submission_link": sub.link if sub else None,
            "submission": sub_summary["submission"] or submission_dict,
            "submission_history": sub_summary["submission_history"],
            "can_resubmit": sub_summary["can_resubmit"],
            "latest_review": latest_review_dict,
            "star_rating": star_rating,
            "is_outstanding": is_outstanding,
        }
        challenges_list.append(challenge_card)
        task_items.append(challenge_card)

    progress_percent = round((mandatory_approved / mandatory_total) * 100) if mandatory_total > 0 else 0

    # Learning Sessions for Week 1
    active_domain_id = domain_id or (enrolled_domain_ids[0] if enrolled_domain_ids else None)
    sessions_query = db.query(LearningSession).filter(
        LearningSession.phase_number == 1,
        LearningSession.week_number == 1,
        LearningSession.is_published == True,
    )
    if active_domain_id:
        sessions_query = sessions_query.filter(LearningSession.domain_id == active_domain_id)
    learning_sessions = sessions_query.order_by(LearningSession.session_number.asc()).all()

    sessions_data = []
    for s in learning_sessions:
        raw_resources = s.resources or []
        student_resources = [
            normalize_resource_dict(r, session=s)
            for r in raw_resources
            if (
                r.get("status", "published") == "published"
                and r.get("is_published", True) is not False
                and not r.get("is_archived", False)
            )
        ]
        sessions_data.append({
            "id": s.id,
            "session_number": s.session_number,
            "title": s.title,
            "description": s.description,
            "scheduled_at": s.scheduled_at.isoformat() if s.scheduled_at else None,
            "objectives": parse_objectives_to_list(s.objectives),
            "resources": student_resources,
            "meeting_link": s.meeting_link,
            "domain_name": s.domain.name if s.domain else None,
        })

    # Awarded Badges
    student_badges = (
        db.query(StudentBadge)
        .filter(StudentBadge.user_id == current_user.id, StudentBadge.revoked_at.is_(None))
        .order_by(StudentBadge.awarded_at.desc())
        .all()
    )
    badges_data = [
        {
            "id": sb.id,
            "badge_code": sb.badge.code,
            "badge_title": sb.badge.title,
            "badge_description": sb.badge.description,
            "badge_icon": sb.badge.badge_icon,
            "domain_name": sb.domain.name if sb.domain else "Technical Track",
            "verification_id": sb.verification_id,
            "canva_url": sb.canva_export_url or sb.badge.canva_template_url,
            "awarded_at": sb.awarded_at.isoformat(),
        }
        for sb in student_badges
    ]

    # Recent published announcements visible to this student (global + enrolled domains)
    ann_q = db.query(Announcement).filter(
        Announcement.is_published == True,
        Announcement.is_archived == False,
    )
    if enrolled_domain_ids:
        ann_q = ann_q.filter(or_(Announcement.domain_id.is_(None), Announcement.domain_id.in_(enrolled_domain_ids)))
    else:
        ann_q = ann_q.filter(Announcement.domain_id.is_(None))
    announcements = ann_q.order_by(Announcement.published_at.desc()).limit(3).all()
    ann_items = [
        {
            "id": a.id,
            "title": a.title,
            "body": a.body,
            "published_at": a.published_at,
            "author_name": a.creator.display_name if a.creator else "Community Admin",
            "author_avatar_url": a.creator.avatar_url if a.creator else None,
        }
        for a in announcements
    ]

    # Upcoming published events visible to this student
    now_utc = datetime.now(timezone.utc)
    ev_q = db.query(Event).filter(
        Event.is_published == True,
        Event.is_archived == False,
        Event.starts_at >= now_utc,
    )
    if enrolled_domain_ids:
        ev_q = ev_q.filter(or_(Event.domain_id.is_(None), Event.domain_id.in_(enrolled_domain_ids)))
    else:
        ev_q = ev_q.filter(Event.domain_id.is_(None))
    events = ev_q.order_by(Event.starts_at.asc()).limit(3).all()
    event_items = [
        {
            "id": e.id,
            "title": e.title,
            "description": e.description,
            "starts_at": e.starts_at,
            "venue_or_link": e.venue_or_link,
            "registration_url": e.registration_url,
        }
        for e in events
    ]

    return {
        "current_phase": 1,
        "current_week": 1,
        "next_phase_status": "locked",
        "next_phase_message": "Your next learning phase will be announced after the evaluation of Phase 1.",
        "progress": {
            "percent": progress_percent,
            "mandatory_total": mandatory_total,
            "mandatory_approved": mandatory_approved,
            "total_assigned": len(tasks),
            "completed": completed_count,
            "in_progress": in_progress_count,
            "pending": pending_count,
        },
        "stats": {
            "total_assigned": len(tasks),
            "completed": completed_count,
            "in_progress": in_progress_count,
            "pending": pending_count,
        },
        "challenges": challenges_list,
        "learning_sessions": sessions_data,
        "badges": badges_data,
        "tasks": task_items[:5],
        "enrolled_domains": enrolled_domains_data,
        "announcements": ann_items,
        "events": event_items,
        "team": {
            "id": sp.team.id if sp and sp.team else None,
            "name": sp.team.name if sp and sp.team else "Unassigned",
        } if sp else None,
    }

