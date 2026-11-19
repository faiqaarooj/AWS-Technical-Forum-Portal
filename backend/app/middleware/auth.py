"""Auth & RBAC middleware — centralized authentication, role checks, and fail-closed domain isolation."""

from datetime import timezone
from typing import Optional, List
from fastapi import Depends, HTTPException, Query, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User, AccountStatus, UserRole, ADMIN_ROLES, GLOBAL_ADMIN_ROLES
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.services.auth_service import decode_access_token, verify_firebase_token
from app.config import settings

security = HTTPBearer(auto_error=False)


def _resolve_user_from_token(token: str, db: Session) -> User:
    """Resolve a User record from a Firebase ID token or local JWT."""
    user_email = None
    token_iat = None

    if settings.firebase_enabled:
        decoded = verify_firebase_token(token)
        if decoded:
            user_email = decoded.get("email")

    if not user_email:
        payload = decode_access_token(token)
        if payload is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired token",
            )
        user_email = payload.get("sub")
        token_iat = payload.get("iat")

    if not user_email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
        )

    user = db.query(User).filter(User.email == user_email).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    # Guard against pre-deletion JWTs authenticating a later re-invited account with the same email
    if token_iat is not None and user.created_at is not None:
        created_dt = user.created_at if user.created_at.tzinfo else user.created_at.replace(tzinfo=timezone.utc)
        if float(token_iat) < (created_dt.timestamp() - 5.0):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token is no longer valid for this account",
            )

    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled. Please contact the community administrator.",
        )

    return user


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    """Validate Firebase ID token or JWT from Authorization header."""
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authorization header",
        )
    return _resolve_user_from_token(credentials.credentials, db)


async def get_current_user_flexible(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate via Authorization Bearer header or ?token= query param (for file downloads/previews).
    Enforces active account status — rejects disabled, pending, and expired accounts.
    """
    auth_token = credentials.credentials if credentials else token
    if not auth_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = _resolve_user_from_token(auth_token, db)
    if user.account_status != AccountStatus.active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account is not active. Current status: {user.account_status.value}",
        )
    return user


async def require_active(current_user: User = Depends(get_current_user)) -> User:
    """Ensure the current user's account is active."""
    if current_user.account_status != AccountStatus.active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Account is not active. Current status: {current_user.account_status.value}",
        )
    return current_user


async def require_admin(current_user: User = Depends(require_active)) -> User:
    """Ensure the current user is an active administrator (Super Admin, Main Admin, or Domain Admin)."""
    if current_user.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return current_user


async def require_main_or_super_admin(current_user: User = Depends(require_active)) -> User:
    """Ensure the current user is an active Super Admin or Main Admin."""
    if current_user.role not in GLOBAL_ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Main Admin or Super Admin access required",
        )
    return current_user


async def require_super_admin(current_user: User = Depends(require_active)) -> User:
    """Ensure the current user is an active Super Administrator."""
    if current_user.role != UserRole.super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super Admin access required",
        )
    return current_user


def get_authorized_domain_ids(user: User, db: Session) -> Optional[List[int]]:
    """Return domain IDs an admin is authorized to manage.
    - Super Admin & Main Admin: returns None (unrestricted across all domains).
    - Domain Admin: returns explicit list of active domain_admin membership domain_ids (fail-closed if empty).
    - Non-admin: raises 403.
    """
    if user.role in GLOBAL_ADMIN_ROLES:
        return None
    if user.role == UserRole.domain_admin:
        rows = (
            db.query(DomainMembership.domain_id)
            .filter(
                DomainMembership.user_id == user.id,
                DomainMembership.status == MembershipStatus.active,
                DomainMembership.role == DomainRole.domain_admin,
            )
            .all()
        )
        return [r[0] for r in rows]
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Admin access required",
    )


def require_domain_admin_access(user: User, domain_id: Optional[int], db: Session) -> bool:
    """Enforce fail-closed domain-level isolation for Domain Admins.
    - Super Admin & Main Admin: permitted for any domain (or global when domain_id is None).
    - Domain Admin: must have an explicit active DomainRole.domain_admin membership for domain_id.
      Zero assigned domains always fails closed with 403.
    """
    authorized_ids = get_authorized_domain_ids(user, db)
    if authorized_ids is None:
        return True
    if domain_id is None or domain_id not in authorized_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Domain Permission: You are only authorized to access and manage your assigned domain.",
        )
    return True


def get_student_enrolled_domain_ids(user: User, db: Session) -> List[int]:
    """Return active enrolled domain IDs for a student."""
    rows = (
        db.query(DomainMembership.domain_id)
        .filter(
            DomainMembership.user_id == user.id,
            DomainMembership.status == MembershipStatus.active,
        )
        .all()
    )
    return [r[0] for r in rows]
