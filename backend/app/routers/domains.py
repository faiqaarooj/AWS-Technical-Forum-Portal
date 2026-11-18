"""Domains router — Multi-domain enrollment and workspace management with strict RBAC."""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.task import Task
from app.models.user import User, UserRole, GLOBAL_ADMIN_ROLES
from app.models.student_profile import StudentProfile
from app.schemas.domain import (
    DomainOut,
    EnrollStudentRequest,
    UpdateMembershipRequest,
)
from app.middleware.auth import (
    require_active,
    require_admin,
    require_domain_admin_access,
    get_authorized_domain_ids,
)
from app.services.audit_service import log_audit
from app.services.email_service import email_service

router = APIRouter(prefix="/domains", tags=["domains"])


@router.get("", response_model=List[DomainOut])
def list_domains(
    active_only: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List domains visible to the current user."""
    query = db.query(Domain)
    if active_only:
        query = query.filter(Domain.is_active == True)

    if current_user.role == UserRole.domain_admin:
        auth_ids = get_authorized_domain_ids(current_user, db) or []
        query = query.filter(Domain.id.in_(auth_ids)) if auth_ids else query.filter(Domain.id == -1)

    domains = query.all()

    result = []
    for d in domains:
        m_count = db.query(DomainMembership).filter(
            DomainMembership.domain_id == d.id,
            DomainMembership.status == MembershipStatus.active,
        ).count()
        t_count = db.query(Task).filter(Task.domain_id == d.id, Task.is_archived == False).count()

        result.append(DomainOut(
            id=d.id,
            name=d.name,
            code=d.code,
            description=d.description,
            icon=d.icon,
            is_active=d.is_active,
            created_at=d.created_at,
            member_count=m_count,
            task_count=t_count,
        ))
    return result


@router.get("/my-domains")
def get_my_domains(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get active domains accessible to the current user:
    - Super Admin & Main Admin: all active domains
    - Domain Admin: strictly assigned active domain_admin domains
    - Student: strictly enrolled active domains
    """
    if current_user.role in GLOBAL_ADMIN_ROLES:
        all_domains = db.query(Domain).filter(Domain.is_active == True).all()
        return [
            {
                "id": d.id,
                "name": d.name,
                "code": d.code,
                "description": d.description,
                "icon": d.icon,
                "is_active": d.is_active,
                "status": "active",
                "role": current_user.role.value,
                "enrolled_at": d.created_at,
            }
            for d in all_domains
        ]

    membership_query = (
        db.query(DomainMembership, Domain)
        .join(Domain, DomainMembership.domain_id == Domain.id)
        .filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.status == MembershipStatus.active,
            Domain.is_active == True,
        )
    )
    if current_user.role == UserRole.domain_admin:
        membership_query = membership_query.filter(DomainMembership.role == DomainRole.domain_admin)

    memberships = membership_query.all()

    return [
        {
            "id": domain.id,
            "name": domain.name,
            "code": domain.code,
            "description": domain.description,
            "icon": domain.icon,
            "is_active": domain.is_active,
            "status": membership.status.value,
            "role": membership.role.value,
            "enrolled_at": membership.enrolled_at,
        }
        for membership, domain in memberships
    ]


@router.get("/{domain_id}", response_model=DomainOut)
def get_domain_detail(
    domain_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get a single domain's details."""
    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    if current_user.role == UserRole.domain_admin:
        require_domain_admin_access(current_user, domain_id, db)

    m_count = db.query(DomainMembership).filter(
        DomainMembership.domain_id == domain.id,
        DomainMembership.status == MembershipStatus.active,
    ).count()
    t_count = db.query(Task).filter(Task.domain_id == domain.id, Task.is_archived == False).count()

    return DomainOut(
        id=domain.id,
        name=domain.name,
        code=domain.code,
        description=domain.description,
        icon=domain.icon,
        is_active=domain.is_active,
        created_at=domain.created_at,
        member_count=m_count,
        task_count=t_count,
    )


@router.get("/{domain_id}/students")
def get_domain_students(
    domain_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List members enrolled in a domain.
    - Super/Main Admin: full roster for any domain.
    - Domain Admin: full roster for assigned domain only (403 otherwise).
    - Enrolled Student: non-PII summary only (no classmates' emails, phones, or student IDs).
    """
    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    is_privileged_viewer = False
    if current_user.is_admin:
        require_domain_admin_access(current_user, domain_id, db)
        is_privileged_viewer = True
    else:
        is_member = db.query(DomainMembership).filter(
            DomainMembership.domain_id == domain_id,
            DomainMembership.user_id == current_user.id,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        if not is_member:
            raise HTTPException(status_code=403, detail="Access denied to this domain's student roster")

    results = (
        db.query(DomainMembership, User, StudentProfile)
        .join(User, DomainMembership.user_id == User.id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .filter(
            DomainMembership.domain_id == domain_id,
            DomainMembership.status == MembershipStatus.active,
        )
        .all()
    )

    data = []
    for mem, user, prof in results:
        if is_privileged_viewer:
            data.append({
                "membership_id": mem.id,
                "user_id": user.id,
                "email": user.email,
                "full_name": prof.full_name if prof else user.display_name,
                "student_id": prof.student_id if prof else "N/A",
                "phone": prof.phone if prof else None,
                "avatar_url": user.avatar_url,
                "status": mem.status.value,
                "role": mem.role.value,
                "enrolled_at": mem.enrolled_at,
            })
        else:
            data.append({
                "user_id": user.id,
                "full_name": prof.full_name if prof else user.display_name,
                "avatar_url": user.avatar_url,
                "role": mem.role.value,
            })
    return data


@router.post("/{domain_id}/enroll")
def enroll_student(
    domain_id: int,
    payload: EnrollStudentRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Enroll a user in a domain.
    - Super Admin & Main Admin: may enroll members in any domain.
    - Domain Admin: may enroll students (`member` role only) in their assigned domain only.
    - Assigning `domain_admin` role requires Super Admin.
    """
    require_domain_admin_access(admin_user, domain_id, db)

    requested_role = DomainRole(payload.role)
    if requested_role == DomainRole.domain_admin and admin_user.role != UserRole.super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admins can assign domain_admin privileges.",
        )

    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    target_user = db.query(User).filter(User.id == payload.user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found")

    existing = db.query(DomainMembership).filter_by(
        user_id=payload.user_id,
        domain_id=domain_id,
    ).first()

    if existing:
        if existing.role == DomainRole.domain_admin and admin_user.role != UserRole.super_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Super Admins can modify a Domain Admin membership.",
            )
        existing.status = MembershipStatus(payload.status)
        existing.role = requested_role
        log_audit(
            db,
            actor_id=admin_user.id,
            action="UPDATE_DOMAIN_MEMBERSHIP",
            entity_type="domain_membership",
            entity_id=existing.id,
            details={"domain_id": domain_id, "user_id": payload.user_id, "status": existing.status.value, "role": existing.role.value},
        )
        db.commit()
        db.refresh(existing)
        return {"message": "Membership updated", "membership_id": existing.id, "status": existing.status.value}

    new_mem = DomainMembership(
        user_id=payload.user_id,
        domain_id=domain_id,
        status=MembershipStatus(payload.status),
        role=requested_role,
    )
    db.add(new_mem)
    db.flush()
    log_audit(
        db,
        actor_id=admin_user.id,
        action="ENROLL_DOMAIN_MEMBER",
        entity_type="domain_membership",
        entity_id=new_mem.id,
        details={"domain_id": domain_id, "user_id": payload.user_id, "role": requested_role.value},
    )
    db.commit()
    db.refresh(new_mem)

    try:
        sp = target_user.student_profile
        email_service.dispatch_email(
            db=db,
            event_type="domain_enrollment",
            recipient_email=target_user.email,
            template_data={
                "name": sp.full_name if sp else target_user.display_name,
                "domain_name": domain.name,
                "domain_description": domain.description or "",
            },
            recipient_user_id=target_user.id,
        )
    except Exception as e:
        print(f"[DOMAINS] Failed to dispatch domain enrollment email: {e}")

    return {"message": "Student enrolled successfully", "membership_id": new_mem.id, "status": new_mem.status.value}


@router.patch("/{domain_id}/members/{user_id}")
def update_membership(
    domain_id: int,
    user_id: int,
    payload: UpdateMembershipRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Update a user's membership status or role in a domain."""
    require_domain_admin_access(admin_user, domain_id, db)

    mem = db.query(DomainMembership).filter_by(domain_id=domain_id, user_id=user_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Membership not found")

    if mem.role == DomainRole.domain_admin and admin_user.role != UserRole.super_admin:
        raise HTTPException(status_code=403, detail="Only Super Admins can modify a Domain Admin membership.")

    if payload.role:
        new_role = DomainRole(payload.role)
        if new_role == DomainRole.domain_admin and admin_user.role != UserRole.super_admin:
            raise HTTPException(status_code=403, detail="Only Super Admins can assign domain_admin privileges.")
        mem.role = new_role

    if payload.status:
        mem.status = MembershipStatus(payload.status)

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_DOMAIN_MEMBERSHIP",
        entity_type="domain_membership",
        entity_id=mem.id,
        details={"domain_id": domain_id, "user_id": user_id, "status": mem.status.value, "role": mem.role.value},
    )
    db.commit()
    db.refresh(mem)
    return {"message": "Membership updated", "status": mem.status.value, "role": mem.role.value}


@router.delete("/{domain_id}/members/{user_id}")
def remove_from_domain(
    domain_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Remove a member from a domain (soft-sets status=removed to preserve history)."""
    require_domain_admin_access(admin_user, domain_id, db)

    mem = db.query(DomainMembership).filter_by(domain_id=domain_id, user_id=user_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Membership not found")

    if mem.role == DomainRole.domain_admin and admin_user.role != UserRole.super_admin:
        raise HTTPException(status_code=403, detail="Only Super Admins can remove a Domain Admin from a domain.")

    target_user = db.query(User).filter(User.id == user_id).first()
    domain = db.query(Domain).filter(Domain.id == domain_id).first()

    mem.status = MembershipStatus.removed
    log_audit(
        db,
        actor_id=admin_user.id,
        action="REMOVE_DOMAIN_MEMBER",
        entity_type="domain_membership",
        entity_id=mem.id,
        details={"domain_id": domain_id, "user_id": user_id},
    )
    db.commit()

    if target_user and domain:
        try:
            sp = target_user.student_profile
            email_service.dispatch_email(
                db=db,
                event_type="domain_removal",
                recipient_email=target_user.email,
                template_data={
                    "name": sp.full_name if sp else target_user.display_name,
                    "domain_name": domain.name,
                },
                recipient_user_id=target_user.id,
            )
        except Exception as e:
            print(f"[DOMAINS] Failed to dispatch domain removal email: {e}")

    return {"message": "Member removed from domain"}
