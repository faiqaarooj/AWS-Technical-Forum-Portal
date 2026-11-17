"""Domains router — Multi-domain enrollment and workspace management."""

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.database import get_db
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.task import Task
from app.models.user import User, UserRole
from app.models.student_profile import StudentProfile
from app.schemas.domain import (
    DomainOut,
    DomainMembershipBrief,
    DomainMembershipDetail,
    EnrollStudentRequest,
    UpdateMembershipRequest,
)
from app.middleware.auth import get_current_user, require_admin
from app.services.email_service import email_service

router = APIRouter(prefix="/domains", tags=["domains"])


@router.get("", response_model=List[DomainOut])
def list_domains(
    active_only: bool = True,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all available domains with member and task counts."""
    query = db.query(Domain)
    if active_only:
        query = query.filter(Domain.is_active == True)
    domains = query.all()

    result = []
    for d in domains:
        m_count = db.query(DomainMembership).filter(
            DomainMembership.domain_id == d.id,
            DomainMembership.status == MembershipStatus.active
        ).count()
        t_count = db.query(Task).filter(Task.domain_id == d.id).count()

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
    current_user: User = Depends(get_current_user),
):
    """Get the active domains the current user is enrolled in."""
    if current_user.role in (UserRole.admin, UserRole.super_admin):
        # Admins and Super Admins have access to all active domains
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
                "role": "domain_admin" if current_user.role == UserRole.admin else "super_admin",
                "enrolled_at": d.created_at,
            }
            for d in all_domains
        ]

    # For students, return only their active memberships
    memberships = (
        db.query(DomainMembership, Domain)
        .join(Domain, DomainMembership.domain_id == Domain.id)
        .filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.status == MembershipStatus.active,
            Domain.is_active == True,
        )
        .all()
    )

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
    current_user: User = Depends(get_current_user),
):
    """Get a single domain's details."""
    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    m_count = db.query(DomainMembership).filter(
        DomainMembership.domain_id == domain.id,
        DomainMembership.status == MembershipStatus.active
    ).count()
    t_count = db.query(Task).filter(Task.domain_id == domain.id).count()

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
    current_user: User = Depends(get_current_user),
):
    """List all students enrolled in a domain."""
    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found")

    # Check permission: Admins and Super Admins can view, or students enrolled in that domain
    if current_user.role not in (UserRole.admin, UserRole.super_admin):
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
        .filter(DomainMembership.domain_id == domain_id)
        .all()
    )

    data = []
    for mem, user, prof in results:
        data.append({
            "membership_id": mem.id,
            "user_id": user.id,
            "email": user.email,
            "full_name": prof.full_name if prof else user.email.split("@")[0],
            "student_id": prof.student_id if prof else "N/A",
            "phone": prof.phone if prof else None,
            "status": mem.status.value,
            "role": mem.role.value,
            "enrolled_at": mem.enrolled_at,
        })
    return data


@router.post("/{domain_id}/enroll")
def enroll_student(
    domain_id: int,
    payload: EnrollStudentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Enroll a user in a domain (Admin, Super Admin, or Domain Admin)."""
    if current_user.role not in (UserRole.admin, UserRole.super_admin):
        # Check if user is domain_admin for this domain
        da = db.query(DomainMembership).filter(
            DomainMembership.domain_id == domain_id,
            DomainMembership.user_id == current_user.id,
            DomainMembership.role == DomainRole.domain_admin,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        if not da:
            raise HTTPException(status_code=403, detail="Only admins or domain admins can enroll students")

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
        existing.status = MembershipStatus(payload.status)
        existing.role = DomainRole(payload.role)
        db.commit()
        db.refresh(existing)
        return {"message": "Membership updated", "membership_id": existing.id, "status": existing.status.value}

    new_mem = DomainMembership(
        user_id=payload.user_id,
        domain_id=domain_id,
        status=MembershipStatus(payload.status),
        role=DomainRole(payload.role),
    )
    db.add(new_mem)
    db.commit()
    db.refresh(new_mem)

    # Dispatch Domain Enrollment Email
    try:
        sp = target_user.student_profile
        email_service.dispatch_email(
            db=db,
            event_type="domain_enrollment",
            recipient_email=target_user.email,
            template_data={
                "name": sp.full_name if sp else target_user.email.split("@")[0],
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
    current_user: User = Depends(get_current_user),
):
    """Update student's membership status or role in a domain."""
    if current_user.role not in (UserRole.admin, UserRole.super_admin):
        raise HTTPException(status_code=403, detail="Only admins can update membership status")

    mem = db.query(DomainMembership).filter_by(domain_id=domain_id, user_id=user_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Membership not found")

    if payload.status:
        mem.status = MembershipStatus(payload.status)
    if payload.role:
        mem.role = DomainRole(payload.role)

    db.commit()
    db.refresh(mem)
    return {"message": "Membership updated", "status": mem.status.value, "role": mem.role.value}


@router.delete("/{domain_id}/members/{user_id}")
def remove_from_domain(
    domain_id: int,
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove a student from a domain."""
    if current_user.role not in (UserRole.admin, UserRole.super_admin):
        raise HTTPException(status_code=403, detail="Only admins can remove domain memberships")

    mem = db.query(DomainMembership).filter_by(domain_id=domain_id, user_id=user_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Membership not found")

    target_user = db.query(User).filter(User.id == user_id).first()
    domain = db.query(Domain).filter(Domain.id == domain_id).first()

    db.delete(mem)
    db.commit()

    if target_user and domain:
        try:
            sp = target_user.student_profile
            email_service.dispatch_email(
                db=db,
                event_type="domain_removal",
                recipient_email=target_user.email,
                template_data={
                    "name": sp.full_name if sp else target_user.email.split("@")[0],
                    "domain_name": domain.name,
                },
                recipient_user_id=target_user.id,
            )
        except Exception as e:
            print(f"[DOMAINS] Failed to dispatch domain removal email: {e}")

    return {"message": "Student removed from domain"}
