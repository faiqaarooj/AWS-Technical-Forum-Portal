"""Admins router — Super Admin management of Domain Administrators."""

import uuid
from typing import Optional, List
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.audit_log import AuditLog
from app.middleware.auth import require_super_admin
from app.services.auth_service import create_access_token, hash_password
from app.services.email_service import email_service
from app.config import settings

router = APIRouter(prefix="/admins", tags=["Admin Management"])


class AdminCreateRequest(BaseModel):
    email: EmailStr
    role: str = "admin"  # "admin" or "super_admin"
    domain_ids: Optional[List[int]] = []
    initial_password: Optional[str] = None


class AdminUpdateRequest(BaseModel):
    role: Optional[str] = None
    account_status: Optional[str] = None  # active, disabled
    domain_ids: Optional[List[int]] = None


@router.get("")
def list_admins(
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin: List all administrators and their domain assignments."""
    admins = db.query(User).filter(User.role.in_([UserRole.admin, UserRole.super_admin])).all()

    items = []
    for a in admins:
        # Get assigned domains
        memberships = (
            db.query(DomainMembership)
            .filter(
                DomainMembership.user_id == a.id,
                DomainMembership.status == MembershipStatus.active,
            )
            .all()
        )
        assigned_domains = [
            {"id": m.domain.id, "name": m.domain.name, "code": m.domain.code}
            for m in memberships
            if m.domain
        ]

        items.append({
            "id": a.id,
            "email": a.email,
            "full_name": a.full_name,
            "display_name": a.display_name,
            "avatar_url": a.avatar_url,
            "role": a.role.value,
            "account_status": a.account_status.value,
            "assigned_domains": assigned_domains,
            "domain_ids": [d["id"] for d in assigned_domains],
            "last_login": a.last_login.isoformat() if a.last_login else None,
            "created_at": a.created_at.isoformat() if a.created_at else None,
            "is_self": a.id == super_admin.id,
        })

    return {"items": items, "total": len(items)}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_admin(
    req: AdminCreateRequest,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin provisions a new Administrator or Super Admin:
    Generates an instant activation token & 1-click URL with copyable code.
    """
    existing = db.query(User).filter(User.email == req.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An account with email {req.email} already exists (role: {existing.role.value}).",
        )

    assigned_role = UserRole.super_admin if req.role == "super_admin" else UserRole.admin
    raw_password = req.initial_password or f"Admin@{uuid.uuid4().hex[:6]}"

    user = User(
        email=req.email,
        hashed_password=hash_password(raw_password),
        role=assigned_role,
        account_status=AccountStatus.active,
    )
    db.add(user)
    db.flush()

    # Assign Domain Memberships for Domain Admins
    if req.domain_ids:
        for did in req.domain_ids:
            dom = db.query(Domain).filter(Domain.id == did).first()
            if not dom:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Domain ID {did} does not exist")
            db.add(DomainMembership(
                user_id=user.id,
                domain_id=did,
                role=DomainRole.domain_admin,
                status=MembershipStatus.active,
            ))

    # Single-use activation token
    activation_token = create_access_token(
        data={"sub": user.email, "type": "activation"},
        expires_delta=timedelta(days=7),
    )
    activation_code = uuid.uuid4().hex[:8].upper()

    portal_url = settings.PORTAL_BASE_URL.rstrip("/")
    setup_link = f"{portal_url}/activate?token={activation_token}"

    audit = AuditLog(
        actor_id=super_admin.id,
        action="CREATE_ADMIN",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "role": assigned_role.value, "domains": req.domain_ids},
    )
    db.add(audit)
    db.commit()

    return {
        "message": f"Administrator {user.email} created successfully",
        "id": user.id,
        "email": user.email,
        "role": user.role.value,
        "initial_password": raw_password,
        "activation_code": activation_code,
        "setup_link": setup_link,
    }


@router.patch("/{admin_id}")
def update_admin(
    admin_id: int,
    req: AdminUpdateRequest,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin updates an administrator's role, status, or assigned domains."""
    user = db.query(User).filter(User.id == admin_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Administrator not found")

    if user.id == super_admin.id and req.account_status == "disabled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own Super Admin account.")

    if req.role in ("admin", "super_admin"):
        user.role = UserRole(req.role)

    if req.account_status in [s.value for s in AccountStatus]:
        user.account_status = AccountStatus(req.account_status)

    if req.domain_ids is not None:
        # Validate all domain IDs first
        for did in req.domain_ids:
            dom = db.query(Domain).filter(Domain.id == did).first()
            if not dom:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Domain ID {did} does not exist")
        # Re-sync domain memberships
        db.query(DomainMembership).filter(DomainMembership.user_id == user.id).delete()
        for did in req.domain_ids:
            db.add(DomainMembership(
                user_id=user.id,
                domain_id=did,
                role=DomainRole.domain_admin,
                status=MembershipStatus.active,
            ))

    db.commit()
    return {"message": "Administrator updated successfully", "id": user.id}


@router.delete("/{admin_id}")
def delete_admin(
    admin_id: int,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin revokes/deletes an administrator."""
    user = db.query(User).filter(User.id == admin_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Administrator not found")

    if user.id == super_admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete yourself.")

    db.delete(user)
    db.commit()
    return {"message": "Administrator deleted successfully"}

