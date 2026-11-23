"""Task management router — CRUD, assignments, requirement doc parsing, checklist tracking."""

from pathlib import Path
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone, timedelta
import logging
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import or_
from pydantic import BaseModel

from sqlalchemy.orm.attributes import flag_modified
from app.database import get_db
from app.models.task import Task, TaskPriority, TaskStatus, AssignmentType
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.task_assignment import TaskAssignment
from app.models.student_profile import StudentProfile
from app.models.submission import Submission
from app.models.review import Review
from app.models.email_notification import EmailNotification
from app.models.team import Team
from app.models.user import User, UserRole
from app.schemas.task import TaskCreate, TaskUpdate, TaskResponse
from app.middleware.auth import (
    get_current_user_flexible,
    require_active,
    require_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
    resolve_user_from_ticket_or_credentials,
)
from app.services.audit_service import log_audit
from app.services.file_service import (
    save_upload,
    get_file_path,
    delete_file,
    get_file_response,
    is_storage_key,
)
from app.models.task_progress import StudentTaskProgress, StudentChecklistProgress, StudentProgressStatus
from app.services.task_progress_service import (
    verify_student_task_access,
    get_student_task_progress,
    get_student_personalized_checklist,
    resolve_task_document,
    get_student_submission_summary,
)
from app.utils.doc_parser import parse_requirements_file, parse_requirements_document, ParseStatus
from app.utils.helpers import is_task_overdue
from app.services.email_service import email_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/tasks", tags=["Task Management"])

ALLOWED_TASK_DOC_EXTENSIONS = {".pdf", ".md", ".txt", ".docx"}
TASK_DOC_MEDIA_TYPES = {
    ".pdf": "application/pdf",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
MAX_TASK_DOC_BYTES = 25 * 1024 * 1024  # 25 MB


def _has_stored_task_doc(task: Task) -> bool:
    """Return True ONLY when a persisted requirement document genuinely exists inside secure storage."""
    if not getattr(task, "requirement_doc_stored_path", None):
        return False
    if is_storage_key(task.requirement_doc_stored_path):
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("task_document")
        return storage_service.verify_object_exists(cfg.bucket_name, task.requirement_doc_stored_path)
    try:
        get_file_path(task.requirement_doc_stored_path)
        return True
    except (FileNotFoundError, PermissionError):
        return False


def _get_task_dependency_counts(db: Session, task_id: int) -> Dict[str, int]:
    """Compute historical dependency counts protecting a task from permanent deletion."""
    submissions_count = db.query(Submission.id).filter(Submission.task_id == task_id).count()
    reviews_count = (
        db.query(Review.id)
        .join(Submission, Review.submission_id == Submission.id)
        .filter(Submission.task_id == task_id)
        .count()
    )
    progress_count = db.query(StudentTaskProgress.id).filter(StudentTaskProgress.task_id == task_id).count()
    checklist_count = db.query(StudentChecklistProgress.id).filter(StudentChecklistProgress.task_id == task_id).count()
    return {
        "submissions": submissions_count,
        "reviews": reviews_count,
        "task_progress": progress_count,
        "checklist_progress": checklist_count,
    }


class CreateTaskWithAssignments(BaseModel):
    title: str
    description: Optional[str] = None
    priority: str = "medium"  # low, medium, high, urgent
    deadline: Optional[datetime] = None
    assignment_type: str = "all"  # individual, team, all, selected
    domain_id: Optional[int] = None
    session_id: Optional[int] = None
    submission_format: Optional[str] = "github_or_link"
    related_resource_id: Optional[str] = None
    is_mandatory: Optional[bool] = True
    is_published: Optional[bool] = True
    phase_number: Optional[int] = 1
    week_number: Optional[int] = 1
    order_index: Optional[int] = 0
    requirement_doc_name: Optional[str] = None
    learning_objectives: Optional[str] = None
    tools_required: Optional[str] = None
    expected_outcome: Optional[str] = None
    checklist: Optional[List[Dict[str, Any]]] = []
    assigned_user_ids: List[int] = []
    assigned_team_ids: List[int] = []


class UpdateTaskFull(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[str] = None
    deadline: Optional[datetime] = None
    status: Optional[str] = None
    assignment_type: Optional[str] = None
    domain_id: Optional[int] = None
    session_id: Optional[int] = None
    submission_format: Optional[str] = None
    related_resource_id: Optional[str] = None
    is_mandatory: Optional[bool] = None
    is_published: Optional[bool] = None
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    order_index: Optional[int] = None
    requirement_doc_name: Optional[str] = None
    learning_objectives: Optional[str] = None
    tools_required: Optional[str] = None
    expected_outcome: Optional[str] = None
    checklist: Optional[List[Dict[str, Any]]] = None
    assigned_user_ids: Optional[List[int]] = None
    assigned_team_ids: Optional[List[int]] = None


class ToggleChecklistRequest(BaseModel):
    item_id: int
    completed: bool


class UpdateTaskStatusRequest(BaseModel):
    status: str


class TaskReminderRequest(BaseModel):
    target: str = "all_pending"  # "all_pending" or "selected"
    user_ids: Optional[List[int]] = None
    custom_message: Optional[str] = None


class DeadlineCheckRequest(BaseModel):
    hours_threshold: int = 48  # Find tasks with deadlines arriving in <= hours_threshold
    auto_dispatch: bool = True


def get_hours_until_deadline(deadline: Optional[datetime], now: datetime) -> Optional[int]:
    if not deadline:
        return None
    d = deadline.replace(tzinfo=None) if deadline.tzinfo else deadline
    n = now.replace(tzinfo=None) if now.tzinfo else now
    diff_seconds = (d - n).total_seconds()
    return int(diff_seconds // 3600)


def get_task_assignee_users(db: Session, task: Task) -> List[User]:
    """Get all students expected to submit for this task based on domain and assignment type."""
    users = []
    if task.assignment_type == AssignmentType.individual:
        uids = [a.user_id for a in task.assignments if a.user_id]
        if uids:
            users = db.query(User).filter(User.id.in_(uids)).all()
    elif task.assignment_type == AssignmentType.team:
        tids = [a.team_id for a in task.assignments if a.team_id]
        if tids:
            profiles = db.query(StudentProfile).filter(StudentProfile.team_id.in_(tids)).all()
            uids = [p.user_id for p in profiles if p.user_id]
            if uids:
                users = db.query(User).filter(User.id.in_(uids)).all()
    else:  # 'all' - all active students in the domain
        if task.domain_id:
            m_uids = [
                m.user_id
                for m in db.query(DomainMembership.user_id)
                .filter(
                    DomainMembership.domain_id == task.domain_id,
                    DomainMembership.status == MembershipStatus.active,
                )
                .all()
            ]
            if m_uids:
                users = db.query(User).filter(User.id.in_(m_uids)).all()
        else:
            # Fallback to general students
            users = db.query(User).filter(User.role == UserRole.student).limit(100).all()
    return users


@router.post("/parse-requirements")
async def parse_requirements(
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    admin_user: User = Depends(require_admin),
):
    """Admin uploads requirements document (MD, TXT, PDF) to automatically generate task checklist.
    Supports direct multipart file upload (<4.5 MB) or temporary Supabase Storage object retrieval for large files.
    """
    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    if storage_key:
        # Validate that temporary object key is strictly scoped to this admin user
        if not storage_key.startswith(f"temp/pdf/{admin_user.id}/") and not admin_user.is_super_admin:
            if not storage_key.startswith("temp/pdf/"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Unauthorized access to temporary storage object.",
                )

        from app.services.storage_service import storage_service
        filename = Path(storage_key).name
        ext = Path(filename).suffix.lower()
        cfg = storage_service.get_category_config("temp_pdf")
        try:
            content = storage_service.download_file_bytes(cfg.bucket_name, storage_key)
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Temporary file could not be retrieved from storage: {e}",
            )
        finally:
            # Ensure ephemeral temporary storage is cleaned up immediately
            try:
                storage_service.delete_object(cfg.bucket_name, storage_key)
            except Exception:
                pass
    else:
        filename = file.filename or "doc.txt"
        ext = Path(filename).suffix.lower()
        # Enforce 25 MB document limit using canonical MAX_TASK_DOC_BYTES with single bounded read
        content = await file.read(MAX_TASK_DOC_BYTES + 1)

    if ext == ".docx":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Checklist extraction is only supported for PDF, Markdown, and Text files. Word (.docx) files can be attached directly to the task.",
        )

    ALLOWED_PARSE_EXTENSIONS = {".pdf", ".md", ".markdown", ".txt"}
    if ext not in ALLOWED_PARSE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported document format '{ext}'. Allowed formats for checklist extraction: PDF (.pdf), Markdown (.md, .markdown), and Text (.txt).",
        )

    if len(content) > MAX_TASK_DOC_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum size limit of {MAX_TASK_DOC_BYTES // (1024 * 1024)}MB.",
        )

    try:
        result = parse_requirements_document(filename, content)
    except Exception as exc:
        logger.exception("Unexpected error while parsing requirement document %s", filename)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An internal server error occurred while processing the document.",
        )

    if result.status in (
        ParseStatus.PASSWORD_PROTECTED,
        ParseStatus.CORRUPTED,
        ParseStatus.SIGNATURE_MISMATCH,
        ParseStatus.UNSUPPORTED_FORMAT,
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=result.error_detail or "Failed to parse document requirements.",
        )

    return {
        "filename": filename,
        "items_count": len(result.items),
        "checklist": result.items,
        "status": result.status.value,
        "warning": result.warning,
    }


@router.get("", response_model=dict)
def list_tasks(
    status: Optional[str] = None,
    priority: Optional[str] = None,
    assignment_type: Optional[str] = None,
    domain_id: Optional[int] = None,
    domain_code: Optional[str] = None,
    session_id: Optional[int] = None,
    include_archived: bool = Query(False),
    page: int = 1,
    page_size: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List tasks with strict domain workspace isolation.
    - Super/Main Admin sees tasks across all domains or filtered by domain.
    - Domain Admin ONLY sees tasks in their assigned domain(s).
    - Students ONLY see published, non-archived tasks in their enrolled domains.
    """
    query = db.query(Task)

    if current_user.role == UserRole.student:
        # Enforce publication & non-archived status: students must not see drafts or archived tasks
        query = query.filter(Task.is_published == True, Task.is_archived == False)

        sp = current_user.student_profile
        team_id = sp.team_id if sp else None

        assignment_subquery = db.query(TaskAssignment.task_id).filter(
            or_(
                TaskAssignment.user_id == current_user.id,
                TaskAssignment.team_id == team_id if team_id else False,
            )
        )
        # Visible if assigned to this student, their team, or marked for "all" / open
        query = query.filter(
            or_(
                Task.id.in_(assignment_subquery),
                Task.assignment_type == AssignmentType.all,
            )
        )

        # Domain workspace isolation check
        student_memberships = db.query(DomainMembership).filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.status == MembershipStatus.active
        ).all()
        enrolled_domain_ids = [m.domain_id for m in student_memberships]

        if domain_id is not None:
            if domain_id not in enrolled_domain_ids:
                raise HTTPException(
                    status_code=403,
                    detail="Domain Isolation: You are not enrolled in this domain workspace."
                )
            query = query.filter(Task.domain_id == domain_id)
        elif domain_code and domain_code.strip():
            dom = db.query(Domain).filter(Domain.code == domain_code.strip()).first()
            if not dom or dom.id not in enrolled_domain_ids:
                raise HTTPException(
                    status_code=403,
                    detail="Domain Isolation: You are not enrolled in this domain workspace."
                )
            query = query.filter(Task.domain_id == dom.id)
        else:
            # No specific domain chosen: show only tasks from student's enrolled domains
            query = query.filter(
                or_(
                    Task.domain_id.in_(enrolled_domain_ids),
                    Task.domain_id == None
                )
            )
    else:
        # Admin / staff filters with fail-closed Domain Admin scoping
        if not include_archived:
            query = query.filter(Task.is_archived == False)
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(Task.domain_id == domain_id)
        elif domain_code and domain_code.strip():
            dom = db.query(Domain).filter(Domain.code == domain_code.strip()).first()
            if dom:
                require_domain_admin_access(current_user, dom.id, db)
                query = query.filter(Task.domain_id == dom.id)
            else:
                query = query.filter(Task.id == -1)
        elif auth_ids is not None:
            query = query.filter(Task.domain_id.in_(auth_ids)) if auth_ids else query.filter(Task.id == -1)

    if session_id is not None:
        query = query.filter(Task.session_id == session_id)
    if status and isinstance(status, str) and status.strip():
        query = query.filter(Task.status == status.strip())
    if priority and isinstance(priority, str) and priority.strip():
        query = query.filter(Task.priority == priority.strip())
    if assignment_type and isinstance(assignment_type, str) and assignment_type.strip():
        query = query.filter(Task.assignment_type == assignment_type.strip())

    total = query.count()
    offset = (page - 1) * page_size
    tasks = query.order_by(Task.order_index.asc(), Task.deadline.asc().nulls_last(), Task.id.desc()).offset(offset).limit(page_size).all()

    items = []
    now = datetime.now(timezone.utc)
    for t in tasks:
        related_resource = resolve_task_document(db, t)
        sub_summary = None
        if current_user.role == UserRole.student:
            current_status, sub_obj, rev_obj = get_student_task_progress(db, current_user.id, t)
            task_checklist = get_student_personalized_checklist(db, current_user.id, t)
            sub_summary = get_student_submission_summary(db, current_user.id, t.id)
        else:
            current_status = t.status.value
            if is_task_overdue(t.deadline, current_status):
                current_status = "overdue"
            task_checklist = t.checklist or []

        assignees = []
        assigned_user_ids = []
        assigned_team_ids = []
        for a in t.assignments:
            if a.user:
                sp = a.user.student_profile
                assigned_user_ids.append(a.user_id)
                assignees.append({"type": "user", "id": a.user_id, "name": sp.full_name if sp else a.user.email})
            elif a.team:
                assigned_team_ids.append(a.team_id)
                assignees.append({"type": "team", "id": a.team_id, "name": a.team.name})

        dom = t.domain
        has_req_doc = _has_stored_task_doc(t)
        dep_counts = _get_task_dependency_counts(db, t.id) if current_user.is_admin else None
        can_delete_task = (
            dep_counts is not None
            and dep_counts["submissions"] == 0
            and dep_counts["reviews"] == 0
            and dep_counts["task_progress"] == 0
            and dep_counts["checklist_progress"] == 0
        ) if current_user.is_admin else False

        items.append({
            "id": t.id,
            "title": t.title,
            "description": t.description,
            "priority": t.priority.value,
            "deadline": t.deadline,
            "status": current_status,
            "assignment_type": t.assignment_type.value,
            "domain_id": t.domain_id,
            "domain_name": dom.name if dom else None,
            "domain_code": dom.code if dom else None,
            "session_id": t.session_id,
            "submission_format": t.submission_format or "github_or_link",
            "related_resource_id": t.related_resource_id,
            "related_resource": related_resource,
            "has_document": (related_resource is not None) or has_req_doc,
            "has_requirement_document": has_req_doc,
            "requirement_doc_mime_type": t.requirement_doc_mime_type if has_req_doc else None,
            "requirement_doc_size_bytes": t.requirement_doc_size_bytes if has_req_doc else None,
            "is_mandatory": t.is_mandatory,
            "is_published": t.is_published,
            "is_archived": bool(t.is_archived),
            "phase_number": t.phase_number,
            "week_number": t.week_number,
            "order_index": t.order_index,
            "learning_objectives": t.learning_objectives,
            "tools_required": t.tools_required,
            "expected_outcome": t.expected_outcome,
            "requirement_doc_name": t.requirement_doc_name,
            "checklist": task_checklist,
            "submission": sub_summary["submission"] if sub_summary else None,
            "submission_history": sub_summary["submission_history"] if sub_summary else [],
            "can_resubmit": sub_summary["can_resubmit"] if sub_summary else True,
            "has_submission": bool(sub_summary and sub_summary["submission"]),
            "can_delete": can_delete_task,
            "dependency_counts": dep_counts,
            "created_by": t.created_by,
            "assignees": assignees,
            "assigned_user_ids": assigned_user_ids,
            "assigned_team_ids": assigned_team_ids,
            "created_at": t.created_at,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_task(
    req: CreateTaskWithAssignments,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin creates a new task with assignees, session reference, and deliverables."""
    require_domain_admin_access(admin_user, req.domain_id, db)

    task = Task(
        title=req.title.strip(),
        description=req.description,
        priority=TaskPriority(req.priority) if req.priority in TaskPriority.__members__ else TaskPriority.medium,
        deadline=req.deadline,
        created_by=admin_user.id,
        domain_id=req.domain_id,
        session_id=req.session_id,
        submission_format=req.submission_format or "github_or_link",
        related_resource_id=req.related_resource_id,
        is_mandatory=req.is_mandatory if req.is_mandatory is not None else True,
        is_published=req.is_published if req.is_published is not None else True,
        is_archived=False,
        phase_number=req.phase_number or 1,
        week_number=req.week_number or 1,
        order_index=req.order_index or 0,
        learning_objectives=req.learning_objectives,
        tools_required=req.tools_required,
        expected_outcome=req.expected_outcome,
        assignment_type=AssignmentType(req.assignment_type) if req.assignment_type in AssignmentType.__members__ else AssignmentType.all,
        requirement_doc_name=req.requirement_doc_name,
        checklist=req.checklist or [],
        status=TaskStatus.not_started,
    )
    db.add(task)
    db.flush()

    # Add assignments
    for uid in req.assigned_user_ids:
        assignment = TaskAssignment(task_id=task.id, user_id=uid)
        db.add(assignment)

    for tid in req.assigned_team_ids:
        assignment = TaskAssignment(task_id=task.id, team_id=tid)
        db.add(assignment)

    log_audit(
        db,
        actor_id=admin_user.id,
        action="CREATE_TASK",
        entity_type="task",
        entity_id=task.id,
        details={"title": task.title, "domain_id": task.domain_id, "is_published": task.is_published},
    )
    db.commit()
    db.refresh(task)

    # Dispatch Task Assignment Emails ONLY when task is published (never for drafts)
    if task.is_published:
        try:
            recipients = []
            if req.assigned_user_ids:
                recipients = db.query(User).filter(User.id.in_(req.assigned_user_ids)).all()
            elif req.assigned_team_ids:
                profiles = db.query(StudentProfile).filter(StudentProfile.team_id.in_(req.assigned_team_ids)).all()
                user_ids = [p.user_id for p in profiles if p.user_id]
                recipients = db.query(User).filter(User.id.in_(user_ids)).all()
            elif req.assignment_type == "all" and task.domain_id:
                memberships = db.query(DomainMembership).filter(
                    DomainMembership.domain_id == task.domain_id,
                    DomainMembership.status == MembershipStatus.active,
                ).all()
                user_ids = [m.user_id for m in memberships]
                recipients = db.query(User).filter(User.id.in_(user_ids), User.role == UserRole.student).all()

            domain_name = task.domain.name if task.domain else "General"
            deadline_str = task.deadline.strftime("%d %B %Y, %I:%M %p") if task.deadline else "No deadline"

            for u in recipients:
                sp = u.student_profile
                email_service.dispatch_email(
                    db=db,
                    event_type="task_assigned",
                    recipient_email=u.email,
                    template_data={
                        "name": sp.full_name if sp else u.display_name,
                        "task_title": task.title,
                        "domain_name": domain_name,
                        "priority": task.priority.value,
                        "deadline": deadline_str,
                    },
                    recipient_user_id=u.id,
                    idempotency_key=f"task-assign-{task.id}-{u.id}",
                )
        except Exception as e:
            print(f"[TASKS] Failed to dispatch task assignment emails: {e}")

    return {"message": "Task created successfully", "id": task.id}


@router.post("/reminders/check-deadlines")
def check_deadline_reminders(
    req: DeadlineCheckRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Automated deadline condition checker (scoped to authorized domains for Domain Admins, published non-archived tasks only)."""
    now = datetime.utcnow()
    cutoff = now + timedelta(hours=req.hours_threshold)

    auth_ids = get_authorized_domain_ids(admin_user, db)
    q = db.query(Task).filter(
        Task.deadline.isnot(None),
        Task.deadline >= now - timedelta(hours=24),
        Task.deadline <= cutoff,
        Task.is_published == True,
        Task.is_archived == False,
        Task.status != TaskStatus.approved,
    )
    if auth_ids is not None:
        q = q.filter(Task.domain_id.in_(auth_ids)) if auth_ids else q.filter(Task.id == -1)

    upcoming_tasks = q.all()

    results = []
    total_reminders = 0

    for task in upcoming_tasks:
        assignees = get_task_assignee_users(db, task)
        submitted_user_ids = {
            s.submitted_by
            for s in db.query(Submission.submitted_by).filter(Submission.task_id == task.id).all()
        }
        pending_students = [u for u in assignees if u.id not in submitted_user_ids]

        domain_name = task.domain.name if task.domain else "General"
        deadline_str = task.deadline.strftime("%d %B %Y, %I:%M %p")
        raw_hours = get_hours_until_deadline(task.deadline, now)
        hours_left = max(0, raw_hours) if raw_hours is not None else 0

        sent_to = []
        for u in pending_students:
            sp = u.student_profile
            # Idempotency key per 12h block so no duplicate alerts within 12h
            block_key = int(now.timestamp() // (12 * 3600))
            idempotency_key = f"auto-remind-{task.id}-{u.id}-{block_key}"

            if req.auto_dispatch:
                try:
                    notif = email_service.dispatch_email(
                        db=db,
                        event_type="task_deadline_reminder",
                        recipient_email=u.email,
                        template_data={
                            "name": sp.full_name if sp else u.email.split("@")[0],
                            "task_title": task.title,
                            "domain_name": domain_name,
                            "deadline": deadline_str,
                            "hours_left": hours_left,
                        },
                        recipient_user_id=u.id,
                        idempotency_key=idempotency_key,
                    )
                    sent_to.append({"user_id": u.id, "email": u.email, "status": notif.status})
                    total_reminders += 1
                except Exception as e:
                    sent_to.append({"user_id": u.id, "email": u.email, "status": "error", "error": str(e)})

        results.append({
            "task_id": task.id,
            "title": task.title,
            "domain_name": domain_name,
            "deadline": task.deadline.isoformat(),
            "hours_left": hours_left,
            "pending_count": len(pending_students),
            "reminders_dispatched": len(sent_to),
            "recipients": sent_to,
        })

    return {
        "hours_threshold": req.hours_threshold,
        "tasks_evaluated": len(upcoming_tasks),
        "total_reminders_sent": total_reminders,
        "tasks": results,
    }


@router.get("/{task_id}/pending-assignees")
def get_task_pending_assignees(
    task_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin inspects all domain students assigned to this task, with submission statuses and reminder history."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)

    assignees = get_task_assignee_users(db, task)
    submissions_by_user = {}
    for s in db.query(Submission).filter(Submission.task_id == task.id).all():
        submissions_by_user[s.submitted_by] = s

    now = datetime.utcnow()
    raw_hours = get_hours_until_deadline(task.deadline, now)

    students_data = []
    submitted_count = 0
    total_checklist_items = len(task.checklist or [])

    for u in assignees:
        sp = u.student_profile
        sub = submissions_by_user.get(u.id)
        has_submitted = sub is not None
        if has_submitted:
            submitted_count += 1

        team_name = sp.team.name if sp and sp.team else None

        student_status, _, _ = get_student_task_progress(db, u.id, task)
        completed_checklist_count = db.query(StudentChecklistProgress).filter(
            StudentChecklistProgress.user_id == u.id,
            StudentChecklistProgress.task_id == task.id,
            StudentChecklistProgress.completed == True,
        ).count()

        last_notif = db.query(EmailNotification).filter(
            EmailNotification.recipient_user_id == u.id,
            EmailNotification.event_type == "task_deadline_reminder",
            EmailNotification.idempotency_key.like(f"%remind-{task.id}-{u.id}%")
        ).order_by(EmailNotification.created_at.desc()).first()

        students_data.append({
            "user_id": u.id,
            "full_name": sp.full_name if sp else u.email.split("@")[0],
            "student_id": sp.student_id if sp else "N/A",
            "email": u.email,
            "avatar_url": u.avatar_url,
            "team_name": team_name,
            "has_submitted": has_submitted,
            "status": student_status,
            "checklist_completed_count": completed_checklist_count,
            "checklist_total_count": total_checklist_items,
            "submitted_at": sub.submitted_at.isoformat() if sub else None,
            "submission_id": sub.id if sub else None,
            "last_reminder_sent_at": last_notif.sent_at.isoformat() if last_notif and last_notif.sent_at else None,
            "last_reminder_status": last_notif.status if last_notif else None,
        })

    # Sort: unsubmitted first, then by name
    students_data.sort(key=lambda s: (s["has_submitted"], s["full_name"]))

    return {
        "task_id": task.id,
        "title": task.title,
        "domain_id": task.domain_id,
        "domain_name": task.domain.name if task.domain else "General",
        "deadline": task.deadline.isoformat() if task.deadline else None,
        "hours_left": raw_hours,
        "is_overdue": is_task_overdue(task.deadline, task.status.value),
        "total_assignees": len(assignees),
        "submitted_count": submitted_count,
        "pending_count": len(assignees) - submitted_count,
        "students": students_data,
    }


@router.post("/{task_id}/remind")
def send_task_reminder(
    task_id: int,
    req: TaskReminderRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin triggers manual or targeted deadline reminders for unsubmitted students."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)

    assignees = get_task_assignee_users(db, task)
    submitted_user_ids = {
        s.submitted_by
        for s in db.query(Submission.submitted_by).filter(Submission.task_id == task.id).all()
    }

    if req.target == "selected" and req.user_ids:
        target_users = [u for u in assignees if u.id in req.user_ids]
    else:
        target_users = [u for u in assignees if u.id not in submitted_user_ids]

    if not target_users:
        return {"message": "No pending students to remind for this task.", "sent_count": 0, "recipients": []}

    now = datetime.utcnow()
    domain_name = task.domain.name if task.domain else "General"
    deadline_str = task.deadline.strftime("%d %B %Y, %I:%M %p") if task.deadline else "Soon"
    raw_hours = get_hours_until_deadline(task.deadline, now)
    hours_left = max(0, raw_hours) if raw_hours is not None else None

    sent_list = []
    timestamp_bucket = int(now.timestamp() // 3600)

    for u in target_users:
        sp = u.student_profile
        try:
            notif = email_service.dispatch_email(
                db=db,
                event_type="task_deadline_reminder",
                recipient_email=u.email,
                template_data={
                    "name": sp.full_name if sp else u.email.split("@")[0],
                    "task_title": task.title,
                    "domain_name": domain_name,
                    "deadline": deadline_str,
                    "hours_left": hours_left,
                    "custom_message": req.custom_message,
                },
                recipient_user_id=u.id,
                idempotency_key=f"manual-remind-{task.id}-{u.id}-{timestamp_bucket}",
            )
            sent_list.append({
                "user_id": u.id,
                "name": sp.full_name if sp else u.email,
                "email": u.email,
                "status": notif.status
            })
        except Exception as e:
            sent_list.append({
                "user_id": u.id,
                "name": sp.full_name if sp else u.email,
                "email": u.email,
                "status": "error",
                "error": str(e)
            })

    return {
        "message": f"Dispatched deadline reminders to {len(sent_list)} student(s)",
        "task_id": task.id,
        "task_title": task.title,
        "sent_count": len(sent_list),
        "recipients": sent_list,
    }


@router.get("/{task_id}")
def get_task(
    task_id: int,
    student_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get detailed task information with strict domain isolation."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    # Domain isolation and assignment check for students
    if current_user.role == UserRole.student:
        if not verify_student_task_access(db, current_user, task):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: You are not assigned to this task or not enrolled in its domain workspace."
            )
        target_student_id = current_user.id
    else:
        require_domain_admin_access(current_user, task.domain_id, db)
        target_student_id = student_id

    if target_student_id:
        task_status, _, _ = get_student_task_progress(db, target_student_id, task)
        task_checklist = get_student_personalized_checklist(db, target_student_id, task)
    else:
        task_status = task.status.value
        task_checklist = task.checklist or []

    assignees = []
    assigned_user_ids = []
    assigned_team_ids = []
    for a in task.assignments:
        if a.user:
            sp = a.user.student_profile
            assigned_user_ids.append(a.user_id)
            assignees.append({"type": "user", "id": a.user_id, "name": sp.full_name if sp else a.user.email})
        elif a.team:
            assigned_team_ids.append(a.team_id)
            assignees.append({"type": "team", "id": a.team_id, "name": a.team.name})

    dom = task.domain
    related_resource = resolve_task_document(db, task)
    has_req_doc = _has_stored_task_doc(task)
    dep_counts = _get_task_dependency_counts(db, task.id) if current_user.is_admin else None
    can_delete_task = (
        dep_counts is not None
        and dep_counts["submissions"] == 0
        and dep_counts["reviews"] == 0
        and dep_counts["task_progress"] == 0
        and dep_counts["checklist_progress"] == 0
    ) if current_user.is_admin else False

    return {
        "id": task.id,
        "title": task.title,
        "description": task.description,
        "priority": task.priority.value,
        "deadline": task.deadline,
        "status": task_status,
        "assignment_type": task.assignment_type.value,
        "domain_id": task.domain_id,
        "domain_name": dom.name if dom else None,
        "domain_code": dom.code if dom else None,
        "session_id": task.session_id,
        "submission_format": task.submission_format or "github_or_link",
        "related_resource_id": task.related_resource_id,
        "related_resource": related_resource,
        "has_document": (related_resource is not None) or has_req_doc,
        "has_requirement_document": has_req_doc,
        "requirement_doc_mime_type": task.requirement_doc_mime_type if has_req_doc else None,
        "requirement_doc_size_bytes": task.requirement_doc_size_bytes if has_req_doc else None,
        "is_mandatory": task.is_mandatory,
        "is_published": task.is_published,
        "is_archived": bool(task.is_archived),
        "phase_number": task.phase_number,
        "week_number": task.week_number,
        "order_index": task.order_index,
        "learning_objectives": task.learning_objectives,
        "tools_required": task.tools_required,
        "expected_outcome": task.expected_outcome,
        "requirement_doc_name": task.requirement_doc_name,
        "checklist": task_checklist,
        "can_delete": can_delete_task,
        "dependency_counts": dep_counts,
        "created_by": task.created_by,
        "assignees": assignees,
        "assigned_user_ids": assigned_user_ids,
        "assigned_team_ids": assigned_team_ids,
        "submissions_count": len(task.submissions),
        "created_at": task.created_at,
    }


@router.post("/{task_id}/document")
async def upload_task_document(
    task_id: int,
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    file_size: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Authorized Admin uploads or replaces a persisted requirement document (PDF, MD, TXT, DOCX) for a task.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)

    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("task_document")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task document object not found in storage.")
        resolved_name = file_name or Path(storage_key).name
        ext = Path(resolved_name).suffix.lower()
        saved = {
            "stored_path": storage_key,
            "original_name": resolved_name,
            "mime_type": TASK_DOC_MEDIA_TYPES.get(ext, "application/octet-stream"),
            "size_bytes": file_size or 0,
        }
    else:
        ext = Path(file.filename or "").suffix.lower()
        if ext not in ALLOWED_TASK_DOC_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported document format. Allowed: PDF, Markdown (.md), Text (.txt), and Word (.docx).",
            )

        try:
            saved = await save_upload(file, subfolder="task_docs", max_bytes=MAX_TASK_DOC_BYTES, category="task_document", resource_id=str(task.id))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    old_path = task.requirement_doc_stored_path
    task.requirement_doc_name = saved["original_name"]
    task.requirement_doc_stored_path = saved["stored_path"]
    task.requirement_doc_mime_type = saved["mime_type"] or TASK_DOC_MEDIA_TYPES.get(ext, "application/octet-stream")
    task.requirement_doc_size_bytes = saved["size_bytes"]

    try:
        log_audit(
            db,
            actor_id=admin_user.id,
            action="UPLOAD_TASK_DOCUMENT",
            entity_type="task",
            entity_id=task.id,
            details={
                "original_name": saved["original_name"],
                "size_bytes": saved["size_bytes"],
                "replaced_existing": bool(old_path),
            },
        )
        db.commit()
        db.refresh(task)
    except Exception:
        db.rollback()
        delete_file(saved["stored_path"])
        raise

    if old_path and old_path != task.requirement_doc_stored_path:
        delete_file(old_path)

    return {
        "message": "Requirement document uploaded successfully.",
        "task_id": task.id,
        "requirement_doc_name": task.requirement_doc_name,
        "has_requirement_document": True,
        "requirement_doc_mime_type": task.requirement_doc_mime_type,
        "requirement_doc_size_bytes": task.requirement_doc_size_bytes,
    }


_task_doc_bearer = HTTPBearer(auto_error=False)


@router.get("/{task_id}/document")
def get_task_document(
    task_id: int,
    download: bool = Query(False),
    ticket: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_task_doc_bearer),
):
    """Serve a task's persisted requirement document securely with strict role & domain authorization.
    Accepts Authorization Bearer header (Axios Blob preview) or single-use download ticket.
    Revalidates user account status, task publication/archival, and domain scope.
    """
    current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="task_doc",
        resource_id=task_id,
        db=db,
    )
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    if task.is_archived:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot access documents for an archived task.")

    if current_user.role == UserRole.student:
        if not verify_student_task_access(db, current_user, task):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: You are not authorized to access this task document.",
            )
    else:
        require_domain_admin_access(current_user, task.domain_id, db)

    if not task.requirement_doc_stored_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No requirement document file is stored for this task. Upload PDF to enable preview.",
        )

    ext = Path(task.requirement_doc_name or task.requirement_doc_stored_path).suffix.lower()
    media_type = task.requirement_doc_mime_type or TASK_DOC_MEDIA_TYPES.get(ext, "application/octet-stream")
    safe_name = task.requirement_doc_name or f"task_{task_id}_document{ext}"

    try:
        return get_file_response(
            stored_path=task.requirement_doc_stored_path,
            filename=safe_name,
            download=download,
            media_type=media_type,
            headers={
                "Cache-Control": "private, no-cache, no-store, must-revalidate",
                "X-Content-Type-Options": "nosniff",
            },
        )
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Requirement document file not found.")


@router.put("/{task_id}")
def update_task(
    task_id: int,
    data: UpdateTaskFull,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin updates task properties, session assignment, deliverables, publication status, and assignees."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)
    if data.domain_id is not None and data.domain_id != task.domain_id:
        require_domain_admin_access(admin_user, data.domain_id, db)

    if data.title is not None:
        task.title = data.title.strip()
    if data.description is not None:
        task.description = data.description
    if data.priority is not None:
        task.priority = TaskPriority(data.priority)
    if data.deadline is not None:
        task.deadline = data.deadline
    if data.status is not None:
        task.status = TaskStatus(data.status)
    if data.assignment_type is not None:
        task.assignment_type = AssignmentType(data.assignment_type)
    if data.domain_id is not None:
        task.domain_id = data.domain_id
    if data.session_id is not None:
        task.session_id = data.session_id
    if data.submission_format is not None:
        task.submission_format = data.submission_format
    if data.related_resource_id is not None:
        task.related_resource_id = data.related_resource_id
    if data.is_mandatory is not None:
        task.is_mandatory = data.is_mandatory
    if data.is_published is not None:
        task.is_published = data.is_published
    if data.phase_number is not None:
        task.phase_number = data.phase_number
    if data.week_number is not None:
        task.week_number = data.week_number
    if data.order_index is not None:
        task.order_index = data.order_index
    if data.learning_objectives is not None:
        task.learning_objectives = data.learning_objectives
    if data.tools_required is not None:
        task.tools_required = data.tools_required
    if data.expected_outcome is not None:
        task.expected_outcome = data.expected_outcome
    if data.requirement_doc_name is not None:
        task.requirement_doc_name = data.requirement_doc_name
    if data.checklist is not None:
        task.checklist = data.checklist
        flag_modified(task, "checklist")

    # Re-sync assignments if provided
    if data.assigned_user_ids is not None or data.assigned_team_ids is not None:
        db.query(TaskAssignment).filter(TaskAssignment.task_id == task_id).delete()
        if data.assigned_user_ids:
            for uid in data.assigned_user_ids:
                db.add(TaskAssignment(task_id=task.id, user_id=uid))
        if data.assigned_team_ids:
            for tid in data.assigned_team_ids:
                db.add(TaskAssignment(task_id=task.id, team_id=tid))

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_TASK",
        entity_type="task",
        entity_id=task.id,
        details={"title": task.title, "domain_id": task.domain_id, "is_published": task.is_published},
    )
    db.commit()
    return {"message": "Task updated successfully", "id": task.id}


@router.patch("/{task_id}/archive")
def archive_task(
    task_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin archives a task safely without deleting historical submissions or student progress."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)

    task.is_archived = True
    task.is_published = False
    log_audit(
        db,
        actor_id=admin_user.id,
        action="ARCHIVE_TASK",
        entity_type="task",
        entity_id=task.id,
        details={"title": task.title, "domain_id": task.domain_id},
    )
    db.commit()
    return {"message": "Task archived safely (historical submissions and progress preserved).", "id": task.id}


class TaskReorderItem(BaseModel):
    id: int
    order_index: int


class TaskReorderRequest(BaseModel):
    items: List[TaskReorderItem]


@router.patch("/reorder")
def reorder_tasks(
    req: TaskReorderRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin reorders tasks by setting order_index (domain-scoped)."""
    for item in req.items:
        t = db.query(Task).filter(Task.id == item.id).first()
        if t:
            require_domain_admin_access(admin_user, t.domain_id, db)
            t.order_index = item.order_index
    db.commit()
    return {"message": "Tasks reordered successfully"}


@router.patch("/{task_id}/checklist")
def toggle_checklist_item(
    task_id: int,
    req: ToggleChecklistRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Isolate checklist completion per student without modifying the shared task definition."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    # Strict role separation: only students toggle personal checklist progress;
    # admins view requirements read-only and edit specs via PUT /tasks/{task_id}.
    if current_user.role != UserRole.student:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Task requirements are read-only for administrators. Only students check off their own checklist progress.",
        )

    if not verify_student_task_access(db, current_user, task):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: You are not assigned to this task or not enrolled in its domain."
        )

    # Locate checklist item in master task definition
    checklist = list(task.checklist or [])
    target_item_id = None
    for idx, item in enumerate(checklist):
        item_id = item.get("id")
        if item_id == req.item_id or str(item_id) == str(req.item_id) or idx == req.item_id:
            target_item_id = item.get("id") or (idx + 1)
            break

    if target_item_id is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Checklist item not found on this task")

    # Upsert student-specific checklist progress
    item_prog = db.query(StudentChecklistProgress).filter(
        StudentChecklistProgress.user_id == current_user.id,
        StudentChecklistProgress.task_id == task.id,
        StudentChecklistProgress.item_id == target_item_id,
    ).first()

    if item_prog:
        item_prog.completed = req.completed
    else:
        item_prog = StudentChecklistProgress(
            user_id=current_user.id,
            task_id=task.id,
            item_id=target_item_id,
            completed=req.completed,
        )
        db.add(item_prog)

    # If student completed an item and student progress is not_started, set to in_progress
    if req.completed:
        prog = db.query(StudentTaskProgress).filter(
            StudentTaskProgress.user_id == current_user.id,
            StudentTaskProgress.task_id == task.id,
        ).first()
        if not prog:
            prog = StudentTaskProgress(
                user_id=current_user.id,
                task_id=task.id,
                status=StudentProgressStatus.in_progress,
            )
            db.add(prog)
        elif prog.status == StudentProgressStatus.not_started:
            prog.status = StudentProgressStatus.in_progress

    # Shared task.checklist definition is NOT mutated!
    db.commit()

    personalized_checklist = get_student_personalized_checklist(db, current_user.id, task)
    return {
        "message": "Checklist updated",
        "checklist": personalized_checklist,
        "item_id": target_item_id,
        "completed": req.completed,
    }


@router.patch("/{task_id}/status")
def update_task_status(
    task_id: int,
    req: UpdateTaskStatusRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Update task status:
    - Admins update global task lifecycle status (domain-scoped).
    - Students update ONLY their own personal task progress (not_started / in_progress).
    - Students are strictly forbidden from approving their own tasks or mutating shared task data.
    """
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    # 1. Admin: global task status management
    if current_user.is_admin:
        require_domain_admin_access(current_user, task.domain_id, db)
        valid_statuses = [s.value for s in TaskStatus]
        if req.status not in valid_statuses:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid status. Must be one of {valid_statuses}",
            )
        task.status = TaskStatus(req.status)
        db.commit()
        return {"message": f"Global task status updated to {req.status}", "task_id": task.id, "status": req.status}

    # 2. Student: personal progress management
    if current_user.role == UserRole.student:
        if not verify_student_task_access(db, current_user, task):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: You are not assigned to this task or not enrolled in its domain workspace."
            )

        # Students can only transition self-reported progress between not_started and in_progress
        allowed_student_statuses = ["not_started", "in_progress"]
        if req.status not in allowed_student_statuses:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission Denied: Students may only update progress to {allowed_student_statuses}. Submission and review statuses are managed by evaluation."
            )

        prog = db.query(StudentTaskProgress).filter(
            StudentTaskProgress.user_id == current_user.id,
            StudentTaskProgress.task_id == task.id,
        ).first()

        if prog:
            prog.status = StudentProgressStatus(req.status)
        else:
            prog = StudentTaskProgress(
                user_id=current_user.id,
                task_id=task.id,
                status=StudentProgressStatus(req.status),
            )
            db.add(prog)

        db.commit()
        return {
            "message": f"Student task progress updated to {req.status}",
            "task_id": task.id,
            "status": req.status,
            "student_id": current_user.id,
        }

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized")


@router.delete("/{task_id}")
def delete_task(
    task_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin deletes a task ONLY if it has zero student submissions, reviews, task progress, or checklist progress."""
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    require_domain_admin_access(admin_user, task.domain_id, db)

    deps = _get_task_dependency_counts(db, task_id)
    if (
        deps["submissions"] > 0
        or deps["reviews"] > 0
        or deps["task_progress"] > 0
        or deps["checklist_progress"] > 0
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot permanently delete a task with existing student submissions, reviews, or checklist/task progress. Archive it instead.",
        )

    title_copy = task.title
    domain_copy = task.domain_id
    doc_path_copy = task.requirement_doc_stored_path
    db.query(TaskAssignment).filter(TaskAssignment.task_id == task_id).delete()
    db.delete(task)
    log_audit(
        db,
        actor_id=admin_user.id,
        action="DELETE_TASK",
        entity_type="task",
        entity_id=task_id,
        details={"title": title_copy, "domain_id": domain_copy},
    )
    db.commit()

    if doc_path_copy:
        delete_file(doc_path_copy)

    return {"message": "Task deleted successfully"}
