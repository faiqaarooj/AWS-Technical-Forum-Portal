"""Auth router — register, activate, login, me, and password reset."""

from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr
from typing import Optional

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.audit_log import AuditLog
from app.schemas.user import UserLogin, TokenResponse, UserResponse
from app.services.auth_service import (
    hash_password,
    verify_password,
    create_access_token,
    decode_access_token,
)
from app.services.email_service import email_service
from app.middleware.auth import get_current_user, require_admin

router = APIRouter(prefix="/auth", tags=["Authentication"])


class InviteStudentRequest(BaseModel):
    email: EmailStr
    full_name: str
    student_id: str
    phone: Optional[str] = None
    team_id: Optional[int] = None
    role_id: Optional[int] = None


class ActivateAccountRequest(BaseModel):
    token: str
    password: str


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def invite_or_register_student(
    req: InviteStudentRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin creates a new student account invitation."""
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

    new_user = User(
        email=req.email,
        role=UserRole.student,
        account_status=AccountStatus.pending,
    )
    db.add(new_user)
    db.flush()

    profile = StudentProfile(
        user_id=new_user.id,
        full_name=req.full_name,
        student_id=req.student_id,
        phone=req.phone,
        team_id=req.team_id,
        role_id=req.role_id,
    )
    db.add(profile)

    # Log action
    log = AuditLog(
        actor_id=admin_user.id,
        action="INVITE_STUDENT",
        entity_type="user",
        entity_id=new_user.id,
        details={"email": req.email, "student_id": req.student_id},
    )
    db.add(log)
    db.commit()
    db.refresh(new_user)

    # Dispatch Invitation Email
    activation_token = create_access_token(data={"sub": new_user.email, "type": "activation"})
    try:
        email_service.dispatch_email(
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
    except Exception as e:
        print(f"[AUTH] Failed to dispatch invitation email to {new_user.email}: {e}")

    return new_user


@router.post("/login", response_model=TokenResponse)
def login(req: UserLogin, db: Session = Depends(get_db)):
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
def activate_account(req: ActivateAccountRequest, db: Session = Depends(get_db)):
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
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled. Please contact the community administrator.",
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
        }

    return {
        "id": current_user.id,
        "email": current_user.email,
        "role": current_user.role.value,
        "account_status": current_user.account_status.value,
        "last_login": current_user.last_login,
        "created_at": current_user.created_at,
        "profile": profile_data,
    }


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    phone: Optional[str] = None


@router.put("/me")
def update_current_user_profile(
    req: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update personal details for currently authenticated user."""
    sp = current_user.student_profile
    if sp:
        if req.full_name is not None and req.full_name.strip():
            sp.full_name = req.full_name.strip()
        if req.phone is not None:
            sp.phone = req.phone.strip()
        db.commit()
        db.refresh(sp)
    return {"message": "Profile updated successfully"}


@router.post("/forgot-password")
def forgot_password(req: PasswordResetRequest, db: Session = Depends(get_db)):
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

    # Return token in response for development convenience
    return {
        "message": "If this email is registered and active, a password reset link has been dispatched.",
        "dev_reset_token": reset_token,
    }


@router.post("/reset-password")
def reset_password(req: PasswordResetConfirm, db: Session = Depends(get_db)):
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

