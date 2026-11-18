"""Task Progress & Checklist Isolation Service — isolates individual student progress and checklist state."""

from typing import Tuple, Optional, List, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.models.task import Task, AssignmentType
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.models.user import User, UserRole
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.task_assignment import TaskAssignment
from app.models.student_profile import StudentProfile
from app.models.task_progress import StudentTaskProgress, StudentChecklistProgress, StudentProgressStatus
from app.utils.helpers import is_task_overdue


def verify_student_task_access(db: Session, user: User, task: Task) -> bool:
    """Ensure a student has authorized access to a task:
    1. Task must be published and not archived (students never access drafts).
    2. Student must have active enrollment in the task's domain.
    3. Task must be assigned to all, or assigned to student directly / student's team.
    """
    if user.is_admin:
        return True

    # 1. Published & non-archived check
    if not task.is_published or getattr(task, "is_archived", False):
        return False

    # 2. Domain enrollment check
    if task.domain_id:
        enrolled = db.query(DomainMembership).filter(
            DomainMembership.user_id == user.id,
            DomainMembership.domain_id == task.domain_id,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        if not enrolled:
            return False

    # 2. Assignment check
    if task.assignment_type == AssignmentType.all:
        return True

    sp = user.student_profile
    team_id = sp.team_id if sp else None

    is_assigned = db.query(TaskAssignment).filter(
        TaskAssignment.task_id == task.id,
        or_(
            TaskAssignment.user_id == user.id,
            TaskAssignment.team_id == team_id if team_id else False,
        )
    ).first()

    return is_assigned is not None


def get_student_task_progress(
    db: Session,
    user_id: int,
    task: Task,
) -> Tuple[str, Optional[Submission], Optional[Review]]:
    """Derive a student's personal task progress:
    - If submission exists: derived strictly from latest review (approved, changes_requested, rejected, submitted).
    - If no submission exists: derived from student_task_progress (in_progress, not_started).
    - Checks overdue condition.
    Returns: (status_string, latest_submission, latest_review)
    """
    latest_sub = (
        db.query(Submission)
        .filter(Submission.task_id == task.id, Submission.submitted_by == user_id)
        .order_by(Submission.submitted_at.desc())
        .first()
    )

    latest_review = None
    derived_status = "not_started"

    if latest_sub:
        reviews = (
            db.query(Review)
            .filter(Review.submission_id == latest_sub.id)
            .order_by(Review.reviewed_at.desc())
            .all()
        )
        if reviews:
            latest_review = reviews[0]
            if latest_review.decision == ReviewDecision.approved:
                derived_status = "approved"
            elif latest_review.decision == ReviewDecision.revision_required:
                derived_status = "changes_requested"
            elif latest_review.decision == ReviewDecision.rejected:
                derived_status = "rejected"
            else:
                derived_status = "under_review"
        else:
            derived_status = "submitted"
    else:
        # Check explicit self-reported progress record
        prog = (
            db.query(StudentTaskProgress)
            .filter(StudentTaskProgress.user_id == user_id, StudentTaskProgress.task_id == task.id)
            .first()
        )
        if prog:
            derived_status = prog.status.value
        else:
            derived_status = "not_started"

    # Evaluate overdue if not already completed/submitted
    if is_task_overdue(task.deadline, derived_status) and derived_status not in ("approved", "submitted", "under_review"):
        derived_status = "overdue"

    return derived_status, latest_sub, latest_review


def get_student_personalized_checklist(
    db: Session,
    user_id: int,
    task: Task,
) -> List[Dict[str, Any]]:
    """Return the shared task checklist definition with `completed` state isolated for this specific student."""
    raw_checklist = list(task.checklist or [])
    if not raw_checklist:
        return []

    # Query all checklist completion records for this student on this task
    completions = (
        db.query(StudentChecklistProgress)
        .filter(
            StudentChecklistProgress.user_id == user_id,
            StudentChecklistProgress.task_id == task.id,
        )
        .all()
    )
    completed_map = {c.item_id: c.completed for c in completions}

    personalized = []
    for idx, item in enumerate(raw_checklist):
        item_id = item.get("id") or (idx + 1)
        item_copy = dict(item)
        item_copy["id"] = item_id
        # Override completed with student's personal state
        item_copy["completed"] = bool(completed_map.get(item_id, False))
        personalized.append(item_copy)

    return personalized


def resolve_task_document(db: Session, task: Task) -> Optional[Dict[str, Any]]:
    """Resolve an authorized, actually accessible document linked to a task.
    Returns None if no valid published document or link exists (preventing broken View Document buttons).
    """
    if not task.session_id or not task.related_resource_id:
        return None

    from app.models.learning_session import LearningSession
    from app.services.file_service import get_file_path

    s_obj = db.query(LearningSession).filter(LearningSession.id == task.session_id).first()
    if not s_obj or not s_obj.is_published or getattr(s_obj, "is_archived", False) or not s_obj.resources:
        return None

    for r in s_obj.resources:
        if not isinstance(r, dict) or r.get("id") != task.related_resource_id:
            continue
        # Only expose published, non-archived resources to students
        if r.get("is_archived", False) or r.get("status", "published") != "published" or r.get("is_published", True) is False:
            return None

        stored_path = r.get("stored_path")
        external_url = r.get("url") or r.get("external_url")

        has_valid_file = False
        if stored_path:
            try:
                get_file_path(stored_path)
                has_valid_file = True
            except (FileNotFoundError, PermissionError):
                has_valid_file = False

        if not has_valid_file and not external_url:
            return None

        return {
            "id": r.get("id"),
            "title": r.get("title") or r.get("original_name") or r.get("filename") or "Task Document",
            "type": "document" if has_valid_file else (r.get("type") or "link"),
            "filename": r.get("filename") or r.get("original_name") or r.get("title"),
            "url": external_url,
            "session_id": s_obj.id,
            "session_title": s_obj.title,
            "allow_download": bool(has_valid_file and r.get("allow_download", True) is not False),
        }

    return None


def get_student_submission_summary(
    db: Session,
    user_id: int,
    task_id: int,
) -> Dict[str, Any]:
    """Return latest submission, full version history, and resubmission eligibility for a student on a task."""
    subs = (
        db.query(Submission)
        .filter(Submission.task_id == task_id, Submission.submitted_by == user_id)
        .order_by(Submission.version.desc(), Submission.submitted_at.desc())
        .all()
    )

    history = []
    for sub in subs:
        reviews = (
            db.query(Review)
            .filter(Review.submission_id == sub.id)
            .order_by(Review.reviewed_at.desc())
            .all()
        )
        latest_rev = reviews[0] if reviews else None
        review_dict = None
        if latest_rev:
            review_dict = {
                "id": latest_rev.id,
                "decision": latest_rev.decision.value,
                "feedback": latest_rev.feedback,
                "comments": latest_rev.feedback,
                "star_rating": latest_rev.star_rating,
                "is_outstanding": latest_rev.is_outstanding,
                "criteria_scores": latest_rev.criteria_scores or {},
                "reviewed_at": latest_rev.reviewed_at.isoformat() if latest_rev.reviewed_at else None,
                "reviewer_name": latest_rev.reviewer.display_name if latest_rev.reviewer else "Domain Reviewer",
                "reviewer_avatar_url": latest_rev.reviewer.avatar_url if latest_rev.reviewer else None,
            }

        files_list = [
            {"id": f.id, "original_name": f.original_name, "size_bytes": f.size_bytes}
            for f in (sub.files or [])
        ]

        history.append({
            "id": sub.id,
            "task_id": sub.task_id,
            "submitted_by": sub.submitted_by,
            "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
            "text_content": sub.text_content,
            "link": sub.link,
            "version": sub.version,
            "note": sub.note,
            "files": files_list,
            "review": review_dict,
        })

    latest_submission = history[0] if history else None
    latest_decision = latest_submission["review"]["decision"] if (latest_submission and latest_submission.get("review")) else None
    can_resubmit = latest_decision != ReviewDecision.approved.value

    return {
        "submission": latest_submission,
        "submission_history": history,
        "can_resubmit": can_resubmit,
    }

