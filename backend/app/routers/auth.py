"""Auth router — register, activate, login, me, and password reset."""

from datetime import datetime, timezone, timedelta
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Query, Request
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr
from typing import Optional

from app.limiter import limiter

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus, ADMIN_ROLES
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.student_profile import StudentProfile
from app.models.audit_log import AuditLog
from app.models.task import Task
from app.models.learning_session import LearningSession
from app.models.curriculum import CurriculumResource
from app.models.submission_file import SubmissionFile
from app.models.badge import Badge, StudentBadge
from app.config import settings
from app.schemas.user import UserLogin, TokenResponse, UserResponse, InviteStudentResponse
from app.services.auth_service import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
    verify_firebase_token,
)
from app.services.audit_service import log_audit
from app.services.email_service import email_service
from app.services.file_service import save_upload, get_file_path, delete_file, get_file_response, is_storage_key
from app.services.ticket_service import ticket_service, get_ticket_service
from app.services.task_progress_service import verify_student_task_access
from app.middleware.auth import (
    get_current_user,
    require_active,
    get_current_user_flexible,
    require_admin,
    require_domain_admin_access,
    get_authorized_domain_ids,
    resolve_user_from_ticket_or_credentials,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])
_avatar_bearer = HTTPBearer(auto_error=False)

ALLOWED_AVATAR_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_AVATAR_MIMES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
MAX_AVATAR_BYTES = 5 * 1024 * 1024  # 5 MB

AVATAR_MEDIA_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


async def _get_user_for_avatar(
    user: User = Depends(get_current_user_flexible),
) -> User:
    """Authenticate avatar image requests via Authorization header or ?token= query param (active users only)."""
    return user


class InviteStudentRequest(BaseModel):
    email: EmailStr
    full_name: str
    student_id: str
    phone: Optional[str] = None
    team_id: Optional[int] = None
    role_id: Optional[int] = None
    domain_id: Optional[int] = None


class ActivateAccountRequest(BaseModel):
    token: str
    password: str


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str


class DownloadTicketRequest(BaseModel):
    resource_type: str
    resource_id: str


class DownloadTicketResponse(BaseModel):
    ticket: str
    expires_in: int
    download_url: str


def validate_resource_authorization(
    resource_type: str,
    resource_id: str,
    current_user: User,
    db: Session,
) -> None:
    """Validate resource existence and user permissions prior to ticket issuance."""
    if resource_type == "task_doc":
        try:
            task_id = int(resource_id)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid task ID")
        task = db.query(Task).filter(Task.id == task_id).first()
        if not task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
        if task.is_archived:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot access documents for an archived task")
        if current_user.role == UserRole.student:
            if not verify_student_task_access(db, current_user, task):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Denied: You are not authorized to access this task document.")
        else:
            require_domain_admin_access(current_user, task.domain_id, db)

    elif resource_type == "session_resource":
        if ":" in resource_id:
            sess_id_str, res_id = resource_id.split(":", 1)
            try:
                session_id = int(sess_id_str)
            except ValueError:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid session ID in resource identifier")
        else:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="session_resource identifier must be 'sessionId:resourceId'")

        session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
        if not session_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

        target_resource = None
        for r in (session_obj.resources or []):
            if isinstance(r, dict) and r.get("id") == res_id:
                target_resource = r
                break
        if not target_resource:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in session")

        if current_user.is_admin:
            require_domain_admin_access(current_user, session_obj.domain_id, db)
        elif current_user.role == UserRole.student:
            if session_obj.domain_id is not None:
                enrolled = db.query(DomainMembership).filter(
                    DomainMembership.user_id == current_user.id,
                    DomainMembership.domain_id == session_obj.domain_id,
                    DomainMembership.status == MembershipStatus.active,
                ).first()
                if not enrolled:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Denied: You are not enrolled in this domain.")
            if not session_obj.is_published or session_obj.is_archived:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Denied: This session is not currently published.")
            if target_resource.get("status") == "draft":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access Denied: This resource is in draft status.")

    elif resource_type == "curriculum_resource":
        try:
            curr_res_id = int(resource_id)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid curriculum resource ID")
        res = db.query(CurriculumResource).filter(CurriculumResource.id == curr_res_id).first()
        if not res:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource file not found.")
        if current_user.is_admin:
            require_domain_admin_access(current_user, res.domain_id, db)
        elif current_user.role == UserRole.student:
            if not res.is_published or res.is_archived:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Resource is not published.")
            has_membership = db.query(DomainMembership).filter(
                DomainMembership.user_id == current_user.id,
                DomainMembership.domain_id == res.domain_id,
                DomainMembership.status == MembershipStatus.active,
            ).first()
            if not has_membership:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You must be an active student of this domain to access this resource.")
        else:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")

    elif resource_type == "submission_file":
        try:
            file_id = int(resource_id)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid submission file ID")
        sub_file = db.query(SubmissionFile).filter(SubmissionFile.id == file_id).first()
        if not sub_file:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File record not found")
        sub = sub_file.submission
        if current_user.is_admin:
            task_domain_id = sub.task.domain_id if (sub and sub.task) else None
            require_domain_admin_access(current_user, task_domain_id, db)
        elif not sub or sub.submitted_by != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    elif resource_type == "badge_artwork":
        try:
            badge_id = int(resource_id)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid badge ID")
        badge = db.query(Badge).filter(Badge.id == badge_id).first()
        if not badge or not badge.image_stored_path:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Badge artwork not found")
        badge_status = badge.status or "published"
        if current_user.role in (UserRole.super_admin, UserRole.main_admin):
            pass
        elif current_user.role == UserRole.domain_admin:
            authorized_ids = get_authorized_domain_ids(current_user, db)
            if badge.domain_id is not None and badge.domain_id not in authorized_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this badge artwork.")
            if badge.domain_id is None and badge_status == "draft":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view global draft badge artwork.")
        else:
            has_earned = db.query(StudentBadge).filter(
                StudentBadge.badge_id == badge.id,
                StudentBadge.user_id == current_user.id,
                StudentBadge.revoked_at.is_(None),
            ).first() is not None
            if badge_status == "draft":
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Draft badge artwork is restricted to administrators.")
            if badge_status == "archived" and not has_earned:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Archived badge artwork is not publicly available.")
            if badge_status == "published" and badge.domain_id is not None and not has_earned:
                enrolled_ids = [r[0] for r in db.query(DomainMembership.domain_id).filter(
                    DomainMembership.user_id == current_user.id,
                    DomainMembership.status == MembershipStatus.active
                ).all()]
                if badge.domain_id not in enrolled_ids:
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Badge belongs to a domain you are not enrolled in.")
    elif resource_type == "avatar":
        try:
            target_uid = int(resource_id)
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid user ID for avatar")
        target_user = db.query(User).filter(User.id == target_uid).first()
        if not target_user or not target_user.avatar_path:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar not found")
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported resource type: '{resource_type}'. Supported types: task_doc, session_resource, curriculum_resource, submission_file, badge_artwork, avatar"
        )


@router.post("/download-ticket", response_model=DownloadTicketResponse)
def create_download_ticket(
    req: DownloadTicketRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Issue a short-lived, cryptographically random, single-use download ticket.
    Strictly verifies resource existence and resource-level authorization before issuance.
    """
    validate_resource_authorization(req.resource_type, req.resource_id, current_user, db)
    ttl = int(getattr(settings, "DOWNLOAD_TICKET_TTL_SECONDS", 60))
    raw_ticket = get_ticket_service().issue_ticket(
        user_id=current_user.id,
        resource_type=req.resource_type,
        resource_id=req.resource_id,
        ttl_seconds=float(ttl),
    )
    if not raw_ticket:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Ticket issuance temporarily unavailable. Please try again.",
        )

    # Build download URL based on resource type
    if req.resource_type == "task_doc":
        download_url = f"/api/v1/tasks/{req.resource_id}/document?ticket={raw_ticket}&download=true"
    elif req.resource_type == "session_resource":
        sess_id, r_id = req.resource_id.split(":", 1)
        download_url = f"/api/v1/sessions/{sess_id}/resources/{r_id}/file?ticket={raw_ticket}&download=true"
    elif req.resource_type == "curriculum_resource":
        download_url = f"/api/v1/curriculum/resources/{req.resource_id}/download?ticket={raw_ticket}&download=true"
    elif req.resource_type == "submission_file":
        download_url = f"/api/v1/submissions/files/{req.resource_id}/download?ticket={raw_ticket}"
    elif req.resource_type == "badge_artwork":
        download_url = f"/api/v1/badges/{req.resource_id}/artwork?ticket={raw_ticket}"
    elif req.resource_type == "avatar":
        download_url = f"/api/v1/auth/avatars/{req.resource_id}?ticket={raw_ticket}"
    else:
        download_url = f"?ticket={raw_ticket}"

    return DownloadTicketResponse(
        ticket=raw_ticket,
        expires_in=ttl,
        download_url=download_url,
    )


@router.post("/register", response_model=InviteStudentResponse, status_code=status.HTTP_201_CREATED)
def invite_or_register_student(
    req: InviteStudentRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin creates a new student account invitation.
    Domain Admins must invite students into an authorized domain_id.
    """
    target_domain_id = req.domain_id
    if admin_user.role == UserRole.domain_admin:
        if target_domain_id is None:
            auth_ids = get_authorized_domain_ids(admin_user, db) or []
            if len(auth_ids) == 1:
                target_domain_id = auth_ids[0]
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Domain Admins must specify an authorized domain_id when inviting a student.",
                )
        require_domain_admin_access(admin_user, target_domain_id, db)

    if target_domain_id is not None:
        dom = db.query(Domain).filter(Domain.id == target_domain_id).first()
        if not dom:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Domain not found")

    existing_user = db.query(User).filter(User.email == req.email).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email address already exists.",
        )

    existing_sid = db.query(StudentProfile).filter(StudentProfile.student_id == req.student_id).first()
    if existing_sid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A student with this Student/Registration ID already exists.",
        )

    cleaned_name = req.full_name.strip() if req.full_name and req.full_name.strip() else None
    new_user = User(
        email=req.email,
        full_name=cleaned_name,
        role=UserRole.student,
        account_status=AccountStatus.pending,
    )
    db.add(new_user)
    db.flush()

    profile = StudentProfile(
        user_id=new_user.id,
        full_name=cleaned_name,
        student_id=req.student_id,
        phone=req.phone,
        team_id=req.team_id,
        role_id=req.role_id,
    )
    db.add(profile)

    if target_domain_id is not None:
        db.add(DomainMembership(
            user_id=new_user.id,
            domain_id=target_domain_id,
            status=MembershipStatus.active,
            role=DomainRole.member,
        ))

    log_audit(
        db,
        actor_id=admin_user.id,
        action="INVITE_STUDENT",
        entity_type="user",
        entity_id=new_user.id,
        details={"email": req.email, "student_id": req.student_id, "domain_id": target_domain_id},
    )
    db.commit()
    db.refresh(new_user)

    # Dispatch Invitation Email and surface actual delivery status
    activation_token = create_access_token(data={"sub": new_user.email, "type": "activation"})
    email_sent = False
    email_error = None
    email_log_id = None
    try:
        notif = email_service.dispatch_email(
            db=db,
            event_type="student_invitation",
            recipient_email=new_user.email,
            template_data={
                "name": req.full_name,
                "student_id": req.student_id,
                "token": activation_token,
            },
            recipient_user_id=new_user.id,
            idempotency_key=f"invite-{new_user.id}",
        )
        email_log_id = notif.id
        email_sent = notif.status == "sent"
        email_error = notif.failure_reason if not email_sent else None
    except Exception as e:
        email_error = str(e)
        print(f"[AUTH] Failed to dispatch invitation email to {new_user.email}: {e}")

    return InviteStudentResponse(
        id=new_user.id,
        email=new_user.email,
        full_name=new_user.full_name or req.full_name,
        role=new_user.role.value,
        account_status=new_user.account_status.value,
        avatar_url=new_user.avatar_url,
        last_login=new_user.last_login,
        created_at=new_user.created_at,
        email_sent=email_sent,
        email_error=email_error,
        email_log_id=email_log_id,
    )


@router.post("/login", response_model=TokenResponse)
@limiter.limit("5/minute; 20/hour")
def login(request: Request, req: UserLogin, db: Session = Depends(get_db)):
    """Log in with email and password."""
    user = db.query(User).filter(User.email == req.email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Account is pending activation. Please activate your account using your invitation link.",
        )

    if not verify_password(req.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Please contact an administrator.",
        )

    # Update last login
    user.last_login = datetime.now(timezone.utc)
    db.commit()

    token = create_access_token(
        data={"sub": user.email, "role": user.role.value, "id": user.id}
    )
    return TokenResponse(access_token=token, token_type="bearer", user=user)


@router.post("/activate")
@limiter.limit("5/minute; 20/hour")
def activate_account(request: Request, req: ActivateAccountRequest, db: Session = Depends(get_db)):
    """Student activates their invited account by providing token and setting password."""
    payload = decode_access_token(req.token)
    if not payload or payload.get("type") != "activation":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired activation link.",
        )

    email = payload.get("sub")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired activation link.",
        )

    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled. Please contact the community administrator.",
        )

    if user.account_status == AccountStatus.active and user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This account is already active. Please sign in or use password reset.",
        )

    user.hashed_password = hash_password(req.password)
    user.account_status = AccountStatus.active
    db.commit()

    # Dispatch Account Activated Confirmation Email
    try:
        sp = user.student_profile
        email_service.dispatch_email(
            db=db,
            event_type="account_activated",
            recipient_email=user.email,
            template_data={"name": sp.full_name if sp else "Builder"},
            recipient_user_id=user.id,
        )
    except Exception as e:
        print(f"[AUTH] Failed to dispatch activation email: {e}")

    return {"message": "Account activated successfully. You can now log in."}


@router.get("/me")
def get_current_user_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Get the current authenticated user's profile and permissions."""
    profile_data = None
    if current_user.student_profile:
        sp = current_user.student_profile
        profile_data = {
            "id": sp.id,
            "full_name": sp.full_name,
            "student_id": sp.student_id,
            "phone": sp.phone,
            "team_id": sp.team_id,
            "role_id": sp.role_id,
            "team_name": sp.team.name if sp.team else None,
            "avatar_url": current_user.avatar_url,
        }

    assigned_domains = []
    if current_user.role == UserRole.domain_admin:
        memberships = (
            db.query(DomainMembership, Domain)
            .join(Domain, DomainMembership.domain_id == Domain.id)
            .filter(
                DomainMembership.user_id == current_user.id,
                DomainMembership.status == MembershipStatus.active,
                DomainMembership.role == DomainRole.domain_admin,
                Domain.is_active == True,
            )
            .all()
        )
        assigned_domains = [
            {"id": dom.id, "name": dom.name, "code": dom.code}
            for _, dom in memberships
        ]

    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name or (current_user.student_profile.full_name if current_user.student_profile else None),
        "display_name": current_user.display_name,
        "role": current_user.role.value,
        "account_status": current_user.account_status.value,
        "avatar_url": current_user.avatar_url,
        "assigned_domains": assigned_domains,
        "domain_ids": [d["id"] for d in assigned_domains],
        "last_login": current_user.last_login,
        "created_at": current_user.created_at,
        "profile": profile_data,
    }


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None


class ChangeEmailRequest(BaseModel):
    new_email: str
    current_password: str


@router.post("/change-email")
def change_super_admin_email(
    req: ChangeEmailRequest,
    current_user: User = Depends(require_active),
    db: Session = Depends(get_db),
):
    """Super Admin changes their account email address (requires current password verification)."""
    if current_user.role != UserRole.super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Administrators can change their account email address directly.",
        )

    clean_email = req.new_email.strip().lower()
    if clean_email == current_user.email.lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The new email address cannot be the same as your current email.",
        )

    if not current_user.hashed_password or not verify_password(req.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Incorrect current password. Password confirmation is required to change email.",
        )

    duplicate = db.query(User).filter(User.email == clean_email, User.id != current_user.id).first()
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email address is already in use by another account.",
        )

    old_email = current_user.email
    current_user.email = clean_email
    current_user.updated_at = datetime.now(timezone.utc)

    # Issue fresh token with new email as subject
    new_token = create_access_token({"sub": clean_email, "role": current_user.role.value})

    log_audit(
        db,
        actor_id=current_user.id,
        action="CHANGE_SUPER_ADMIN_EMAIL",
        entity_type="user",
        entity_id=current_user.id,
        details={"previous_email": old_email, "new_email": clean_email},
    )
    db.commit()
    db.refresh(current_user)

    return {
        "message": "Super Admin email updated successfully.",
        "previous_email": old_email,
        "new_email": clean_email,
        "access_token": new_token,
        "token_type": "bearer",
    }


@router.put("/me")
def update_current_user_profile(
    req: ProfileUpdateRequest,
    current_user: User = Depends(require_active),
    db: Session = Depends(get_db),
):
    """Update personal details for currently authenticated user (student or administrator)."""
    if req.full_name is not None:
        cleaned_name = req.full_name.strip()
        if not cleaned_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Name cannot be empty or whitespace only.",
            )
        current_user.full_name = cleaned_name
        if current_user.student_profile:
            current_user.student_profile.full_name = cleaned_name
    if req.phone is not None and current_user.student_profile:
        current_user.student_profile.phone = req.phone.strip()
    try:
        db.commit()
        db.refresh(current_user)
    except Exception:
        db.rollback()
        raise
    return {
        "message": "Profile updated successfully",
        "full_name": current_user.full_name,
        "display_name": current_user.display_name,
        "avatar_url": current_user.avatar_url,
    }


@router.post("/me/avatar")
async def upload_profile_avatar(
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    current_user: User = Depends(require_active),
    db: Session = Depends(get_db),
):
    """Upload or replace the currently authenticated user's profile picture (JPEG, PNG, WebP, max 5 MB).
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    old_avatar_path = current_user.avatar_path

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("avatar")
        if not storage_key.startswith(f"avatars/{current_user.id}/") and not storage_key.startswith("avatars/"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Storage key does not match user avatar path.")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Avatar object was not found in storage.")
        current_user.avatar_path = storage_key
        current_user.avatar_updated_at = datetime.now(timezone.utc)
        saved_info = {"size_bytes": 0, "mime_type": "image/png"}
    else:
        filename = file.filename or ""
        ext = Path(filename).suffix.lower()
        content_type = (file.content_type or "").lower()

        if ext not in ALLOWED_AVATAR_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported image format. Please upload a JPEG, PNG, or WebP image.",
            )

        if content_type and content_type not in ALLOWED_AVATAR_MIMES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid image MIME type. Only JPEG, PNG, and WebP images are allowed.",
            )

        try:
            saved = await save_upload(file, subfolder="avatars", max_bytes=MAX_AVATAR_BYTES, category="avatar", resource_id=str(current_user.id))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

        current_user.avatar_path = saved["stored_path"]
        current_user.avatar_updated_at = datetime.now(timezone.utc)
        saved_info = {"size_bytes": saved["size_bytes"], "mime_type": saved["mime_type"]}

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="UPDATE_AVATAR",
            entity_type="user",
            entity_id=current_user.id,
            details=saved_info,
        )
    )
    db.commit()
    db.refresh(current_user)

    if old_avatar_path and old_avatar_path != current_user.avatar_path:
        delete_file(old_avatar_path)

    return {
        "message": "Profile picture updated successfully.",
        "avatar_url": current_user.avatar_url,
    }


@router.delete("/me/avatar")
def delete_profile_avatar(
    current_user: User = Depends(require_active),
    db: Session = Depends(get_db),
):
    """Remove the currently authenticated user's profile picture."""
    old_avatar_path = current_user.avatar_path
    current_user.avatar_path = None
    current_user.avatar_updated_at = None

    db.add(
        AuditLog(
            actor_id=current_user.id,
            action="REMOVE_AVATAR",
            entity_type="user",
            entity_id=current_user.id,
            details={},
        )
    )
    db.commit()

    if old_avatar_path:
        delete_file(old_avatar_path)

    return {
        "message": "Profile picture removed.",
        "avatar_url": None,
    }


@router.get("/avatars/{user_id}")
def get_user_avatar(
    user_id: int,
    ticket: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_avatar_bearer),
):
    """Serve a user's stored profile picture securely for authenticated portal sessions.
    Requires Bearer authorization or a valid single-use ticket.
    Zero JWT query-string tokens permitted.
    """
    _current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="avatar",
        resource_id=user_id,
        db=db,
    )
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user or not target_user.avatar_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile picture not found")

    ext = Path(target_user.avatar_path).suffix.lower()
    media_type = AVATAR_MEDIA_TYPES.get(ext, "image/png")

    try:
        return get_file_response(
            stored_path=target_user.avatar_path,
            filename=f"avatar_{user_id}{ext}",
            download=False,
            media_type=media_type,
            headers={
                "Cache-Control": "private, max-age=3600, must-revalidate",
                "X-Content-Type-Options": "nosniff",
            },
        )
    except (FileNotFoundError, PermissionError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Profile picture not found")


@router.post("/forgot-password")
@limiter.limit("3/minute; 10/day")
def forgot_password(request: Request, req: PasswordResetRequest, db: Session = Depends(get_db)):
    """Request a password reset link."""
    user = db.query(User).filter(User.email == req.email).first()
    if not user:
        # Don't leak user existence
        return {"message": "If this email is registered, a password reset link has been dispatched."}

    # If account is disabled/deactivated, do not dispatch password reset
    if user.account_status == AccountStatus.disabled:
        return {"message": "If this email is registered and active, a password reset link has been dispatched."}

    # Include token pwd_hash prefix to invalidate once password has been changed
    hash_prefix = user.hashed_password[:10] if user.hashed_password else "initial"
    reset_token = create_access_token(
        data={"sub": user.email, "type": "reset", "pwd_hash": hash_prefix},
        expires_delta=timedelta(hours=1),
    )

    try:
        sp = user.student_profile
        email_service.dispatch_email(
            db=db,
            event_type="password_reset",
            recipient_email=user.email,
            template_data={
                "name": sp.full_name if sp else "Builder",
                "token": reset_token,
            },
            recipient_user_id=user.id,
        )
    except Exception as e:
        print(f"[AUTH] Failed to dispatch password reset email: {e}")

    # Never leak password reset tokens in public HTTP responses
    return {
        "message": "If this email is registered and active, a password reset link has been dispatched.",
    }


@router.post("/reset-password")
@limiter.limit("5/minute")
def reset_password(request: Request, req: PasswordResetConfirm, db: Session = Depends(get_db)):
    """Reset password using token."""
    payload = decode_access_token(req.token)
    if not payload or payload.get("type") != "reset":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token.",
        )

    email = payload.get("sub")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Please contact an administrator to reactivate your access."
        )

    # Check if the token was already consumed (password changed since token generation)
    token_pwd_hash = payload.get("pwd_hash")
    current_hash_prefix = user.hashed_password[:10] if user.hashed_password else "initial"
    if token_pwd_hash and token_pwd_hash != current_hash_prefix:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This password reset link has already been used. Please request a new one if needed.",
        )

    user.hashed_password = hash_password(req.new_password)
    user.updated_at = datetime.now(timezone.utc)
    db.commit()

    try:
        sp = user.student_profile
        email_service.dispatch_email(
            db=db,
            event_type="password_changed",
            recipient_email=user.email,
            template_data={"name": sp.full_name if sp else "Builder"},
            recipient_user_id=user.id,
        )
    except Exception as e:
        print(f"[AUTH] Failed to dispatch password changed email: {e}")

    return {"message": "Password has been reset successfully. You can now log in."}

