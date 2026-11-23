"""Storage router for pre-signed direct upload URL generation, verification, and registration."""

from fastapi import APIRouter, Depends, HTTPException, status, Query, Request
from pydantic import BaseModel, Field
from typing import Optional, Dict, Any
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.models.student_profile import StudentProfile
from app.models.task import Task
from app.models.curriculum import CurriculumResource
from app.models.learning_session import LearningSession
from app.models.badge import Badge
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.middleware.auth import require_active, require_admin
from app.services.storage_service import storage_service
from app.services.audit_service import log_audit
from app.limiter import limiter

router = APIRouter(prefix="/storage", tags=["Storage"])


class UploadUrlRequest(BaseModel):
    category: str = Field(..., description="Allowed category: avatar, student_avatar, badge_artwork, task_document, curriculum_resource, session_resource, submission_file, temp_pdf")
    file_name: str = Field(..., min_length=1, max_length=255)
    file_size: int = Field(..., gt=0)
    mime_type: Optional[str] = None
    resource_id: Optional[str] = None


class ConfirmUploadRequest(BaseModel):
    category: str
    file_key: str
    file_name: str
    file_size: int
    resource_id: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


@router.post("/upload-url")
@limiter.limit("30/minute")
def request_upload_url(
    request: Request,
    req: UploadUrlRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Generate an authenticated direct signed upload URL.
    Enforces RBAC, ownership, size limits, and allowed extensions server-side.
    """
    result = storage_service.create_signed_upload_url(
        category=req.category,
        resource_id=req.resource_id,
        file_name=req.file_name,
        file_size=req.file_size,
        mime_type=req.mime_type,
        current_user=current_user,
        db=db,
    )
    return result


@router.post("/confirm")
@limiter.limit("30/minute")
def confirm_upload(
    request: Request,
    req: ConfirmUploadRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Confirm a completed direct upload, verify object existence, and register metadata."""
    cfg = storage_service.get_category_config(req.category)

    # Validate file_key syntax to prevent directory traversal
    if ".." in req.file_key or req.file_key.startswith("/"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage file key.")

    # Prevent users from registering files belonging to other categories or prefixes
    if not req.file_key.startswith(cfg.path_prefix):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File key does not match category path prefix.")

    # Re-verify authorization on confirmation
    storage_service.authorize_upload_request(req.category, req.resource_id, current_user, db)

    # Verify object existence in storage backend
    if not storage_service.verify_object_exists(cfg.bucket_name, req.file_key):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Uploaded object was not found in storage. Ensure upload completed successfully before confirmation.",
        )

    # Register metadata into PostgreSQL based on category
    if req.category == "avatar":
        target_id = int(req.resource_id) if req.resource_id else current_user.id
        user = db.query(User).filter(User.id == target_id).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
        user.avatar_path = req.file_key
        db.commit()
        log_audit(db, current_user.id, "UPDATE", "users", user.id, {"avatar_path": req.file_key})
        return {"status": "success", "avatar_path": req.file_key}

    elif req.category == "student_avatar":
        student_id = int(req.resource_id)
        profile = db.query(StudentProfile).filter(StudentProfile.id == student_id).first()
        if not profile or not profile.user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found.")
        profile.user.avatar_path = req.file_key
        db.commit()
        log_audit(db, current_user.id, "UPDATE", "users", profile.user.id, {"avatar_path": req.file_key})
        return {"status": "success", "avatar_path": req.file_key}

    elif req.category == "task_document":
        task_id = int(req.resource_id)
        task = db.query(Task).filter(Task.id == task_id).first()
        if not task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
        task.requirement_doc_stored_path = req.file_key
        task.requirement_doc_name = req.file_name
        task.requirement_doc_size_bytes = req.file_size
        db.commit()
        log_audit(db, current_user.id, "UPDATE", "tasks", task.id, {"requirement_doc_stored_path": req.file_key})
        return {"status": "success", "task_id": task.id, "requirement_doc_stored_path": req.file_key}

    elif req.category == "badge_artwork":
        if req.resource_id and req.resource_id != "new":
            badge_id = int(req.resource_id)
            badge = db.query(Badge).filter(Badge.id == badge_id).first()
            if not badge:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge not found.")
            badge.image_stored_path = req.file_key
            badge.image_original_name = req.file_name
            badge.image_size_bytes = req.file_size
            from datetime import datetime, timezone
            badge.image_updated_at = datetime.now(timezone.utc)
            db.commit()
            log_audit(db, current_user.id, "UPDATE", "badges", badge.id, {"image_stored_path": req.file_key})
            return {"status": "success", "badge_id": badge.id, "image_stored_path": req.file_key}

    elif req.category == "curriculum_resource":
        if req.resource_id and req.resource_id != "general":
            res_id = int(req.resource_id)
            res = db.query(CurriculumResource).filter(CurriculumResource.id == res_id).first()
            if res:
                res.file_url = req.file_key
                res.file_name = req.file_name
                res.file_size_bytes = req.file_size
                db.commit()
                log_audit(db, current_user.id, "UPDATE", "curriculum_resources", res.id, {"file_url": req.file_key})
                return {"status": "success", "resource_id": res.id, "file_url": req.file_key}

    elif req.category == "submission_file":
        if req.resource_id and req.resource_id != "general":
            task_id = int(req.resource_id)
            # Find active or create submission
            submission = db.query(Submission).filter(
                Submission.task_id == task_id,
                Submission.student_id == current_user.id,
            ).first()
            if submission:
                sub_file = SubmissionFile(
                    submission_id=submission.id,
                    stored_path=req.file_key,
                    original_name=req.file_name,
                    size_bytes=req.file_size,
                    mime_type="application/octet-stream",
                )
                db.add(sub_file)
                db.commit()
                log_audit(db, current_user.id, "CREATE", "submission_files", sub_file.id, {"stored_path": req.file_key})
                return {"status": "success", "submission_file_id": sub_file.id, "stored_path": req.file_key}

    return {"status": "confirmed", "file_key": req.file_key}


@router.put("/mock-upload")
def mock_upload_endpoint(key: str = Query(...)):
    """Mock upload receiver for local offline test execution."""
    if ".." in key or key.startswith("/"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid key.")
    return {"status": "uploaded", "key": key}

