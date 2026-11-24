"""Admins router — Super Admin management of Super Admins, Main Admins, and Domain Admins."""

import uuid
from typing import Optional, List
from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus, ADMIN_ROLES, normalize_user_role
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.middleware.auth import require_super_admin
from app.services.auth_service import create_access_token, hash_password
from app.services.audit_service import log_audit
from app.config import settings

router = APIRouter(prefix="/admins", tags=["Admin Management"])

ALLOWED_ADMIN_ROLES = {UserRole.super_admin, UserRole.main_admin, UserRole.domain_admin}


class AdminCreateRequest(BaseModel):
    email: EmailStr
    full_name: Optional[str] = None
    role: str = "domain_admin"  # "super_admin", "main_admin", or "domain_admin"
    domain_ids: Optional[List[int]] = []
    initial_password: Optional[str] = None


class AdminUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    role: Optional[str] = None
    account_status: Optional[str] = None  # active, disabled
    domain_ids: Optional[List[int]] = None


def _parse_admin_role(raw_role: str) -> UserRole:
    parsed = normalize_user_role(raw_role)
    if parsed not in ALLOWED_ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid admin role. Must be one of: super_admin, main_admin, domain_admin (generic 'admin' is retired).",
        )
    return parsed


@router.get("")
def list_admins(
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin: List all administrators and their domain assignments."""
    admins = db.query(User).filter(User.role.in_(ADMIN_ROLES)).order_by(User.id.asc()).all()

    items = []
    for a in admins:
        memberships = (
            db.query(DomainMembership)
            .filter(
                DomainMembership.user_id == a.id,
                DomainMembership.status == MembershipStatus.active,
                DomainMembership.role == DomainRole.domain_admin,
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
    """Super Admin provisions a new Super Admin, Main Admin, or Domain Admin."""
    existing = db.query(User).filter(User.email == req.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An account with email {req.email} already exists (role: {existing.role.value}).",
        )

    assigned_role = _parse_admin_role(req.role)
    domain_ids = list(dict.fromkeys(req.domain_ids or []))

    if assigned_role == UserRole.domain_admin and not domain_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Domain Admin accounts must be assigned to at least one domain.",
        )

    for did in domain_ids:
        dom = db.query(Domain).filter(Domain.id == did).first()
        if not dom:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Domain ID {did} does not exist")

    raw_password = req.initial_password or f"Admin@{uuid.uuid4().hex[:8]}"

    user = User(
        email=req.email,
        full_name=req.full_name.strip() if req.full_name and req.full_name.strip() else None,
        hashed_password=hash_password(raw_password),
        role=assigned_role,
        account_status=AccountStatus.active,
    )
    db.add(user)
    db.flush()

    if assigned_role == UserRole.domain_admin:
        for did in domain_ids:
            db.add(DomainMembership(
                user_id=user.id,
                domain_id=did,
                role=DomainRole.domain_admin,
                status=MembershipStatus.active,
            ))

    activation_token = create_access_token(
        data={"sub": user.email, "type": "activation"},
        expires_delta=timedelta(days=7),
    )
    activation_code = uuid.uuid4().hex[:8].upper()
    portal_url = str(getattr(settings, "PORTAL_BASE_URL", "") or "http://localhost:3000").rstrip("/")
    setup_link = f"{portal_url}/activate?token={activation_token}"

    log_audit(
        db,
        actor_id=super_admin.id,
        action="CREATE_ADMIN",
        entity_type="user",
        entity_id=user.id,
        details={
            "email": user.email,
            "role": assigned_role.value,
            "domain_ids": domain_ids if assigned_role == UserRole.domain_admin else [],
        },
    )
    db.commit()

    return {
        "message": f"Administrator {user.email} created successfully",
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "display_name": user.display_name,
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
    """Super Admin updates an administrator's name, role, status, or assigned domains."""
    user = db.query(User).filter(User.id == admin_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Administrator not found")

    if user.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target account is not an administrator. Manage students via Student Management.",
        )

    old_role = user.role.value
    old_status = user.account_status.value

    if user.id == super_admin.id:
        if req.account_status == AccountStatus.disabled.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot deactivate your own Super Admin account.",
            )
        if req.role is not None and _parse_admin_role(req.role) != UserRole.super_admin:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You cannot demote your own Super Admin role.",
            )

    new_role = user.role
    if req.role is not None:
        new_role = _parse_admin_role(req.role)
        user.role = new_role

    if req.full_name is not None:
        user.full_name = req.full_name.strip() or None

    if req.account_status is not None:
        if req.account_status not in [s.value for s in AccountStatus]:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid account status")
        user.account_status = AccountStatus(req.account_status)

    domain_ids_to_sync = req.domain_ids
    if new_role == UserRole.domain_admin:
        if domain_ids_to_sync is None:
            existing_da = (
                db.query(DomainMembership)
                .filter(
                    DomainMembership.user_id == user.id,
                    DomainMembership.status == MembershipStatus.active,
                    DomainMembership.role == DomainRole.domain_admin,
                )
                .count()
            )
            if existing_da == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Domain Admin accounts must be assigned to at least one domain.",
                )
        else:
            unique_dids = list(dict.fromkeys(domain_ids_to_sync))
            if not unique_dids:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Domain Admin accounts must be assigned to at least one domain.",
                )
            for did in unique_dids:
                if not db.query(Domain).filter(Domain.id == did).first():
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Domain ID {did} does not exist")
            db.query(DomainMembership).filter(
                DomainMembership.user_id == user.id,
                DomainMembership.role == DomainRole.domain_admin,
            ).delete()
            for did in unique_dids:
                existing_mem = db.query(DomainMembership).filter_by(user_id=user.id, domain_id=did).first()
                if existing_mem:
                    existing_mem.role = DomainRole.domain_admin
                    existing_mem.status = MembershipStatus.active
                else:
                    db.add(DomainMembership(
                        user_id=user.id,
                        domain_id=did,
                        role=DomainRole.domain_admin,
                        status=MembershipStatus.active,
                    ))
    elif domain_ids_to_sync is not None:
        # Global roles do not require scoped domain_admin rows; clear if explicitly requested
        db.query(DomainMembership).filter(
            DomainMembership.user_id == user.id,
            DomainMembership.role == DomainRole.domain_admin,
        ).delete()

    log_audit(
        db,
        actor_id=super_admin.id,
        action="UPDATE_ADMIN",
        entity_type="user",
        entity_id=user.id,
        details={
            "email": user.email,
            "old_role": old_role,
            "new_role": user.role.value,
            "old_status": old_status,
            "new_status": user.account_status.value,
            "domain_ids": domain_ids_to_sync,
        },
    )
    db.commit()
    return {"message": "Administrator updated successfully", "id": user.id, "role": user.role.value}


@router.delete("/{admin_id}")
def revoke_admin(
    admin_id: int,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin revokes an administrator safely (disables account & strips admin domain memberships, preserving audit history)."""
    user = db.query(User).filter(User.id == admin_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Administrator not found")

    if user.role not in ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Target account is not an administrator.",
        )

    if user.id == super_admin.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot revoke your own Super Admin account.")

    user.account_status = AccountStatus.disabled
    db.query(DomainMembership).filter(
        DomainMembership.user_id == user.id,
        DomainMembership.role == DomainRole.domain_admin,
    ).update({"status": MembershipStatus.removed})

    log_audit(
        db,
        actor_id=super_admin.id,
        action="REVOKE_ADMIN",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "previous_role": user.role.value},
    )
    db.commit()
    return {"message": "Administrator access revoked and account disabled (historical records preserved).", "id": user.id}
