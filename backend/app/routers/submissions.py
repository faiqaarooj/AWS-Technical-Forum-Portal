"""Submissions and Reviews router — submit work, review, revision history."""

from fastapi import Path
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Query
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.models.review import Review, ReviewDecision
from app.models.task import Task, TaskStatus
from app.models.task_progress import StudentTaskProgress, StudentProgressStatus
from app.services.task_progress_service import verify_student_task_access
from app.models.user import User, UserRole, GLOBAL_ADMIN_ROLES
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.student_profile import StudentProfile
from app.middleware.auth import (
    require_active,
    require_admin,
    get_current_user_flexible,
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
from app.services.email_service import email_service

router = APIRouter(prefix="/submissions", tags=["Submissions & Reviews"])
_submission_file_bearer = HTTPBearer(auto_error=False)


class ReviewCreateRequest(BaseModel):
    decision: str  # approved, revision_required, rejected
    feedback: Optional[str] = None
    star_rating: Optional[int] = None  # 1 to 5 stars
    is_outstanding: bool = False
    criteria_scores: Optional[Dict[str, Any]] = None


@router.post("", status_code=status.HTTP_201_CREATED)
async def submit_work(
    task_id: int = Form(...),
    text_content: Optional[str] = Form(None),
    link: Optional[str] = Form(None),
    note: Optional[str] = Form(None),
    files: List[UploadFile] = File(default=[]),
    storage_key: Optional[str] = Form(None),
    storage_file_name: Optional[str] = Form(None),
    storage_file_size: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student submits work for a task (supports text, link, file upload, or combination).
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    task = db.query(Task).filter(Task.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    # Validate student access to task and domain
    if current_user.role == UserRole.student and not verify_student_task_access(db, current_user, task):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access Denied: You are not assigned to this task or not enrolled in its domain workspace."
        )

    # Validate at least one deliverable was provided (never allow empty submissions)
    has_files = any(bool(f and f.filename) for f in (files or [])) or bool(storage_key)
    if not (text_content and text_content.strip()) and not (link and link.strip()) and not (note and note.strip()) and not has_files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please provide a deliverable link, implementation notes, text content, or file upload.",
        )

    # Find previous version number for this task and user
    latest_sub = (
        db.query(Submission)
        .filter(Submission.task_id == task_id, Submission.submitted_by == current_user.id)
        .order_by(Submission.version.desc())
        .first()
    )
    if latest_sub and latest_sub.reviews:
        latest_rev = sorted(latest_sub.reviews, key=lambda r: r.reviewed_at or r.created_at)[-1]
        if latest_rev.decision == ReviewDecision.approved:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This task submission has already been approved and cannot be overwritten.",
            )
    new_version = (latest_sub.version + 1) if latest_sub else 1

    submission = Submission(
        task_id=task_id,
        submitted_by=current_user.id,
        text_content=text_content,
        link=link,
        note=note,
        version=new_version,
    )
    db.add(submission)
    db.flush()

    # Save storage key file if direct signed upload was used
    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("submission_file")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission file object not found in storage.")
        sub_file = SubmissionFile(
            submission_id=submission.id,
            stored_path=storage_key,
            original_name=storage_file_name or Path(storage_key).name,
            mime_type="application/octet-stream",
            size_bytes=storage_file_size or 0,
        )
        db.add(sub_file)

    # Save uploaded files if any
    for file in files:
        if file.filename:
            file_info = await save_upload(file, subfolder=f"task_{task_id}", category="submission_file", resource_id=str(task_id))
            sub_file = SubmissionFile(
                submission_id=submission.id,
                stored_path=file_info["stored_path"],
                original_name=file_info["original_name"],
                mime_type=file_info["mime_type"],
                size_bytes=file_info["size_bytes"],
            )
            db.add(sub_file)

    # Update individual student task progress (preserving shared task definition)
    prog = db.query(StudentTaskProgress).filter(
        StudentTaskProgress.user_id == current_user.id,
        StudentTaskProgress.task_id == task_id,
    ).first()
    if prog:
        prog.status = StudentProgressStatus.submitted
    else:
        prog = StudentTaskProgress(
            user_id=current_user.id,
            task_id=task_id,
            status=StudentProgressStatus.submitted,
        )
        db.add(prog)

    db.commit()
    db.refresh(submission)
    sub_id = submission.id

    # Dispatch Submission Confirmation to Student
    try:
        sp = current_user.student_profile
        student_name = sp.full_name if sp else current_user.email.split("@")[0]
        domain_name = task.domain.name if task.domain else "General Track"
        now_str = submission.submitted_at.strftime("%d %B %Y, %I:%M %p") if submission.submitted_at else "Just now"

        email_service.dispatch_email(
            db=db,
            event_type="submission_confirmation",
            recipient_email=current_user.email,
            template_data={
                "name": student_name,
                "task_title": task.title,
                "domain_name": domain_name,
                "submitted_at": now_str,
            },
            recipient_user_id=current_user.id,
            idempotency_key=f"sub-conf-{sub_id}",
        )

        # Dispatch Alert ONLY to Global Admins and Domain Admins assigned to this task's domain
        global_admins = db.query(User).filter(User.role.in_(GLOBAL_ADMIN_ROLES)).all()
        domain_admin_users = []
        if task.domain_id:
            domain_admin_users = (
                db.query(User)
                .join(DomainMembership, DomainMembership.user_id == User.id)
                .filter(
                    User.role == UserRole.domain_admin,
                    DomainMembership.domain_id == task.domain_id,
                    DomainMembership.status == MembershipStatus.active,
                    DomainMembership.role == DomainRole.domain_admin,
                )
                .all()
            )
        notify_admins = {adm.id: adm for adm in (global_admins + domain_admin_users)}.values()
        for adm in notify_admins:
            email_service.dispatch_email(
                db=db,
                event_type="new_submission_alert",
                recipient_email=adm.email,
                template_data={
                    "name": adm.display_name,
                    "student_name": student_name,
                    "student_email": current_user.email,
                    "task_title": task.title,
                    "domain_name": domain_name,
                    "repo_link": link or "Uploaded deliverable files",
                },
                recipient_user_id=adm.id,
                idempotency_key=f"sub-alert-{sub_id}-{adm.id}",
            )
    except Exception as e:
        print(f"[SUBMISSIONS] Failed to dispatch submission notification emails: {e}")
        try:
            db.rollback()
        except Exception:
            pass

    return {
        "message": "Work submitted successfully",
        "submission_id": sub_id,
        "version": new_version,
    }


@router.get("", response_model=dict)
def list_submissions(
    task_id: Optional[int] = None,
    domain_id: Optional[int] = None,
    status_filter: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List submissions with strict role & domain workspace isolation."""
    query = db.query(Submission)

    if current_user.role == UserRole.student:
        query = query.filter(Submission.submitted_by == current_user.id)
        if domain_id is not None:
            query = query.join(Task, Submission.task_id == Task.id).filter(Task.domain_id == domain_id)
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.join(Task, Submission.task_id == Task.id).filter(Task.domain_id == domain_id)
        elif auth_ids is not None:
            if not auth_ids:
                query = query.filter(Submission.id == -1)
            else:
                query = query.join(Task, Submission.task_id == Task.id).filter(Task.domain_id.in_(auth_ids))

    if task_id:
        query = query.filter(Submission.task_id == task_id)

    total = query.count()
    offset = (page - 1) * page_size
    subs = query.order_by(Submission.id.desc()).offset(offset).limit(page_size).all()

    items = []
    for s in subs:
        submitter_name = None
        sp = s.submitter.student_profile
        if sp:
            submitter_name = sp.full_name
        else:
            submitter_name = s.submitter.email

        latest_review = None
        if s.reviews:
            r = s.reviews[-1]
            rev_name = r.reviewer.display_name if r.reviewer else "Domain Reviewer"
            latest_review = {
                "id": r.id,
                "decision": r.decision.value,
                "feedback": r.feedback,
                "star_rating": r.star_rating,
                "is_outstanding": r.is_outstanding,
                "criteria_scores": r.criteria_scores or {},
                "reviewed_at": r.reviewed_at,
                "reviewer_name": rev_name,
                "reviewer_avatar_url": r.reviewer.avatar_url if r.reviewer else None,
            }

        files_list = [
            {"id": f.id, "original_name": f.original_name, "size_bytes": f.size_bytes}
            for f in s.files
        ]

        items.append({
            "id": s.id,
            "task_id": s.task_id,
            "task_title": s.task.title if s.task else None,
            "domain_id": s.task.domain_id if s.task else None,
            "domain_name": s.task.domain.name if (s.task and s.task.domain) else None,
            "domain_code": s.task.domain.code if (s.task and s.task.domain) else None,
            "submitted_by": s.submitted_by,
            "submitter_name": submitter_name,
            "submitter_avatar_url": s.submitter.avatar_url if s.submitter else None,
            "submitted_at": s.submitted_at,
            "text_content": s.text_content,
            "link": s.link,
            "version": s.version,
            "note": s.note,
            "files": files_list,
            "latest_review": latest_review,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size,
    }


@router.get("/{submission_id}")
def get_submission_detail(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get single submission details with files and review history."""
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    if current_user.is_admin:
        require_domain_admin_access(current_user, sub.task.domain_id if sub.task else None, db)
    elif sub.submitted_by != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    reviews_list = [
        {
            "id": r.id,
            "decision": r.decision.value,
            "feedback": r.feedback,
            "star_rating": r.star_rating,
            "is_outstanding": r.is_outstanding,
            "criteria_scores": r.criteria_scores or {},
            "reviewer_name": r.reviewer.display_name if r.reviewer else "Domain Reviewer",
            "reviewer_avatar_url": r.reviewer.avatar_url if r.reviewer else None,
            "reviewer_email": (r.reviewer.email if r.reviewer else None) if current_user.is_admin else None,
            "reviewed_at": r.reviewed_at,
        }
        for r in sub.reviews
    ]

    files_list = [
        {"id": f.id, "original_name": f.original_name, "mime_type": f.mime_type, "size_bytes": f.size_bytes}
        for f in sub.files
    ]

    sp = sub.submitter.student_profile

    return {
        "id": sub.id,
        "task_id": sub.task_id,
        "task_title": sub.task.title if sub.task else None,
        "submitted_by": sub.submitted_by,
        "submitter_name": sp.full_name if sp else sub.submitter.email,
        "submitted_at": sub.submitted_at,
        "text_content": sub.text_content,
        "link": sub.link,
        "version": sub.version,
        "note": sub.note,
        "files": files_list,
        "reviews": reviews_list,
    }


@router.post("/{submission_id}/withdraw")
@router.delete("/{submission_id}")
def withdraw_submission(
    submission_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student withdraws / undos an in-progress or pending submission to edit and resubmit."""
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    if current_user.is_admin:
        require_domain_admin_access(current_user, sub.task.domain_id if sub.task else None, db)
    elif sub.submitted_by != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    # Check if latest review is already approved
    for rev in sub.reviews:
        if rev.decision == ReviewDecision.approved:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot withdraw a submission that has already been approved by your Domain Lead."
            )

    task = sub.task
    if task:
        # Update student-specific progress instead of mutating shared task.status
        prog = db.query(StudentTaskProgress).filter(
            StudentTaskProgress.task_id == task.id,
            StudentTaskProgress.user_id == sub.submitted_by,
        ).first()
        if not prog:
            prog = StudentTaskProgress(
                task_id=task.id,
                user_id=sub.submitted_by,
                status=StudentProgressStatus.in_progress,
            )
            db.add(prog)
        else:
            prog.status = StudentProgressStatus.in_progress

    # Clean up associated submission files and reviews if any
    for sf in sub.files:
        db.delete(sf)
    for rev in sub.reviews:
        db.delete(rev)

    db.delete(sub)

    log_audit(
        db,
        actor_id=current_user.id,
        action="WITHDRAW_SUBMISSION",
        entity_type="submission",
        entity_id=submission_id,
        details={"task_id": task.id if task else None},
    )

    db.commit()
    return {"message": "Submission withdrawn successfully. You can now edit and resubmit your work."}


@router.post("/{submission_id}/review")
def review_submission(
    submission_id: int,
    req: ReviewCreateRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin reviews submission: approved, revision_required, or rejected (domain-scoped)."""
    sub = db.query(Submission).filter(Submission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found")

    require_domain_admin_access(admin_user, sub.task.domain_id if sub.task else None, db)

    # Guard: never overwrite an already-approved submission
    if any(r.decision == ReviewDecision.approved for r in (sub.reviews or [])):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This submission has already been approved and cannot be overwritten.",
        )

    # Guard: do not allow reviewing superseded older versions
    newer_sub = (
        db.query(Submission.id)
        .filter(
            Submission.task_id == sub.task_id,
            Submission.submitted_by == sub.submitted_by,
            Submission.version > sub.version,
        )
        .first()
    )
    if newer_sub:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A newer version of this submission exists. Please review the latest version.",
        )

    valid_decisions = [d.value for d in ReviewDecision]
    if req.decision not in valid_decisions:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid decision. Must be one of {valid_decisions}")

    review = Review(
        submission_id=submission_id,
        reviewer_id=admin_user.id,
        decision=ReviewDecision(req.decision),
        feedback=req.feedback,
        star_rating=req.star_rating,
        is_outstanding=req.is_outstanding or (req.star_rating == 5),
        criteria_scores=req.criteria_scores or {},
    )
    db.add(review)

    # Update student task progress based on review decision (do not mutate shared task.status)
    status_map = {
        "approved": StudentProgressStatus.approved,
        "revision_required": StudentProgressStatus.changes_requested,
        "rejected": StudentProgressStatus.rejected,
    }
    new_student_status = status_map.get(req.decision, StudentProgressStatus.under_review)

    prog = db.query(StudentTaskProgress).filter(
        StudentTaskProgress.task_id == sub.task_id,
        StudentTaskProgress.user_id == sub.submitted_by,
    ).first()
    if not prog:
        prog = StudentTaskProgress(
            task_id=sub.task_id,
            user_id=sub.submitted_by,
            status=new_student_status,
        )
        db.add(prog)
    else:
        prog.status = new_student_status

    log_audit(
        db,
        actor_id=admin_user.id,
        action="REVIEW_SUBMISSION",
        entity_type="submission",
        entity_id=sub.id,
        details={"decision": req.decision, "feedback": req.feedback, "domain_id": sub.task.domain_id if sub.task else None},
    )

    db.commit()
    db.refresh(review)

    # Dispatch Submission Review and Feedback Email to Student
    try:
        student_user = sub.submitter
        if student_user:
            sp = student_user.student_profile
            student_name = sp.full_name if sp else student_user.email.split("@")[0]
            task_title = sub.task.title if sub.task else "Task Deliverable"

            email_service.dispatch_email(
                db=db,
                event_type="submission_reviewed",
                recipient_email=student_user.email,
                template_data={
                    "name": student_name,
                    "task_title": task_title,
                    "decision": req.decision.replace("_", " ").title(),
                    "feedback": req.feedback or "Your submission has been reviewed.",
                },
                recipient_user_id=student_user.id,
                idempotency_key=f"review-{review.id}",
            )
    except Exception as e:
        print(f"[SUBMISSIONS] Failed to dispatch review feedback email: {e}")

    return {"message": f"Submission marked as {req.decision}", "review_id": review.id}


@router.get("/files/{file_id}/download")
def download_submission_file(
    file_id: int,
    ticket: Optional[str] = Query(None),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_submission_file_bearer),
    db: Session = Depends(get_db),
):
    """Download an uploaded submission file (supports Bearer header or single-use download ticket)."""
    current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="submission_file",
        resource_id=file_id,
        db=db,
    )
    sub_file = db.query(SubmissionFile).filter(SubmissionFile.id == file_id).first()
    if not sub_file:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File record not found")

    sub = sub_file.submission
    if current_user.is_admin:
        require_domain_admin_access(current_user, sub.task.domain_id if sub.task else None, db)
    elif sub.submitted_by != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    try:
        return get_file_response(
            stored_path=sub_file.stored_path,
            filename=sub_file.original_name,
            download=True,
            media_type=sub_file.mime_type or "application/octet-stream",
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-cache, no-store, must-revalidate",
            },
        )
    except PermissionError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access to this file path is denied")
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Physical file missing on server")

