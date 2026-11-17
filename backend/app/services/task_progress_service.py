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
    1. Student must have active enrollment in the task's domain.
    2. Task must be assigned to all, or assigned to student directly / student's team.
    """
    if user.role in (UserRole.admin, UserRole.super_admin):
        return True

    # 1. Domain enrollment check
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

