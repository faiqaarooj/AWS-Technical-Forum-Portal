"""Student management router — CRUD, status changes, CSV bulk import with strict domain scoping."""

from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.team import Team
from app.models.role import Role
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.schemas.student import StudentUpdate
from app.middleware.auth import (
    require_active,
    require_admin,
    require_main_or_super_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
)
from app.services.auth_service import create_access_token
from app.services.audit_service import log_audit
from app.services.email_service import email_service
from app.utils.csv_parser import parse_students_csv
import uuid

router = APIRouter(prefix="/students", tags=["Student Management"])


class StatusChangeRequest(BaseModel):
    status: str  # pending, active, disabled, invitation_expired


class BulkInviteRequest(BaseModel):
    students: List[dict]
    domain_id: Optional[int] = None


def _ensure_admin_can_access_student(admin_user: User, student_user_id: int, db: Session):
    """Ensure Domain Admins can only inspect/edit students enrolled in their assigned domain(s)."""
    auth_ids = get_authorized_domain_ids(admin_user, db)
    if auth_ids is None:
        return True
    if not auth_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Domain Permission: You have no assigned domains.",
        )
    shared = (
        db.query(DomainMembership.id)
        .filter(
            DomainMembership.user_id == student_user_id,
            DomainMembership.domain_id.in_(auth_ids),
            DomainMembership.status == MembershipStatus.active,
        )
        .first()
    )
    if not shared:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Domain Permission: This student is not enrolled in your assigned domain.",
        )
    return True


@router.get("", response_model=dict)
def list_students(
    search: Optional[str] = None,
    team_id: Optional[int] = None,
    domain_id: Optional[int] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin: List students with search, team, domain, and status filters (domain-scoped for Domain Admins)."""
    auth_ids = get_authorized_domain_ids(admin_user, db)

    if domain_id is not None:
        require_domain_admin_access(admin_user, domain_id, db)

    query = (
        db.query(StudentProfile, User)
        .join(User, StudentProfile.user_id == User.id)
    )

    if domain_id is not None:
        domain_user_ids = [
            m.user_id
            for m in db.query(DomainMembership.user_id)
            .filter(
                DomainMembership.domain_id == domain_id,
                DomainMembership.status == MembershipStatus.active,
            )
            .all()
        ]
        query = query.filter(User.id.in_(domain_user_ids)) if domain_user_ids else query.filter(User.id == -1)
    elif auth_ids is not None:
        if not auth_ids:
            query = query.filter(User.id == -1)
        else:
            scoped_user_ids = [
                m.user_id
                for m in db.query(DomainMembership.user_id)
                .filter(
                    DomainMembership.domain_id.in_(auth_ids),
                    DomainMembership.status == MembershipStatus.active,
                )
                .distinct()
                .all()
            ]
            query = query.filter(User.id.in_(scoped_user_ids)) if scoped_user_ids else query.filter(User.id == -1)

    if status_filter:
        query = query.filter(User.account_status == status_filter)

    if team_id:
        query = query.filter(StudentProfile.team_id == team_id)

    if search:
        search_pattern = f"%{search}%"
        query = query.filter(
            (StudentProfile.full_name.ilike(search_pattern))
            | (StudentProfile.student_id.ilike(search_pattern))
            | (User.email.ilike(search_pattern))
        )

    total = query.count()
    offset = (page - 1) * page_size
    records = query.order_by(StudentProfile.id.desc()).offset(offset).limit(page_size).all()

    items = []
    for sp, u in records:
        team_name = sp.team.name if sp.team else None
        role_name = sp.role.name if sp.role else None
        enrolled_domains = [
            {
                "id": m.domain.id,
                "name": m.domain.name,
                "code": m.domain.code,
                "status": m.status.value,
                "role": m.role.value,
            }
            for m in u.domain_memberships
            if m.domain and m.status == MembershipStatus.active
        ]
        items.append({
            "id": sp.id,
            "user_id": u.id,
            "full_name": sp.full_name,
            "student_id": sp.student_id,
            "email": u.email,
            "avatar_url": u.avatar_url,
            "phone": sp.phone,
            "team_id": sp.team_id,
            "team_name": team_name,
            "role_id": sp.role_id,
            "role_name": role_name,
            "enrolled_domains": enrolled_domains,
            "account_status": u.account_status.value,
            "last_login": u.last_login,
            "created_at": sp.created_at,
        })

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size,
    }


@router.get("/{student_id_or_profile_id}")
def get_student(
    student_id_or_profile_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get single student profile.
    - Super/Main Admin: any student.
    - Domain Admin: students enrolled in their assigned domain(s) only.
    - Student: own profile only.
    """
    sp = db.query(StudentProfile).filter(StudentProfile.id == student_id_or_profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    if current_user.is_admin:
        _ensure_admin_can_access_student(current_user, sp.user_id, db)
    elif sp.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    u = sp.user
    return {
        "id": sp.id,
        "user_id": u.id,
        "full_name": sp.full_name,
        "student_id": sp.student_id,
        "email": u.email,
        "avatar_url": u.avatar_url,
        "phone": sp.phone,
        "team_id": sp.team_id,
        "team_name": sp.team.name if sp.team else None,
        "role_id": sp.role_id,
        "role_name": sp.role.name if sp.role else None,
        "account_status": u.account_status.value,
        "last_login": u.last_login,
        "created_at": sp.created_at,
    }


@router.put("/{profile_id}")
def update_student(
    profile_id: int,
    update_data: StudentUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin updates student details (scoped to assigned domains for Domain Admins)."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    _ensure_admin_can_access_student(admin_user, sp.user_id, db)

    if update_data.full_name is not None:
        sp.full_name = update_data.full_name
        if sp.user:
            sp.user.full_name = update_data.full_name
    if update_data.phone is not None:
        sp.phone = update_data.phone
    if update_data.team_id is not None:
        sp.team_id = update_data.team_id
    if update_data.role_id is not None:
        sp.role_id = update_data.role_id

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_STUDENT_PROFILE",
        entity_type="student_profile",
        entity_id=sp.id,
        details={"user_id": sp.user_id, "full_name": sp.full_name, "team_id": sp.team_id},
    )
    db.commit()
    db.refresh(sp)
    return {"message": "Student profile updated successfully", "id": sp.id}


@router.patch("/{profile_id}/status")
def change_student_status(
    profile_id: int,
    req: StatusChangeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin only: Modify a student's global account status (active, disabled, pending)."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    valid_statuses = [s.value for s in AccountStatus]
    if req.status not in valid_statuses:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid status. Must be one of {valid_statuses}")

    user = sp.user
    old_status = user.account_status.value
    user.account_status = AccountStatus(req.status)

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_USER_STATUS",
        entity_type="user",
        entity_id=user.id,
        details={"old_status": old_status, "new_status": req.status},
    )
    db.commit()

    return {"message": f"Account status updated to {req.status}"}


@router.post("/{profile_id}/resend-invitation")
def resend_invitation(
    profile_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin regenerates an activation link for a pending/expired student only."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    _ensure_admin_can_access_student(admin_user, sp.user_id, db)

    user = sp.user
    if user.account_status == AccountStatus.active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This student account is already active. Use password reset instead of re-sending an invitation.",
        )
    if user.account_status == AccountStatus.disabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This student account is disabled.",
        )

    token = create_access_token(data={"sub": user.email, "type": "activation"})
    notif = email_service.dispatch_email(
        db=db,
        event_type="student_invitation",
        recipient_email=user.email,
        template_data={
            "name": sp.full_name,
            "student_id": sp.student_id,
            "token": token,
        },
        recipient_user_id=user.id,
        idempotency_key=f"invite-resend-{user.id}-{uuid.uuid4().hex[:8]}",
    )
    email_sent = notif.status == "sent"
    log_audit(
        db,
        actor_id=admin_user.id,
        action="RESEND_STUDENT_INVITATION",
        entity_type="user",
        entity_id=user.id,
        details={"email": user.email, "email_sent": email_sent, "email_log_id": notif.id},
    )
    db.commit()

    return {
        "message": (
            f"Invitation email sent to {user.email}"
            if email_sent
            else f"Invitation regenerated for {user.email}, but email delivery failed. Check Email Logs to retry."
        ),
        "email_sent": email_sent,
        "email_error": notif.failure_reason if not email_sent else None,
        "email_log_id": notif.id,
    }


@router.post("/preview-csv")
async def preview_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin uploads CSV for preview and validation before confirming import."""
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File must be a CSV (.csv)")

    content = await file.read()
    csv_text = content.decode("utf-8", errors="replace")

    existing_emails = {u.email for u in db.query(User.email).all()}
    existing_student_ids = {s.student_id for s in db.query(StudentProfile.student_id).all()}
    teams_dict = {t.name.lower(): t.id for t in db.query(Team).all()}
    roles_dict = {r.name.lower(): r.id for r in db.query(Role).all()}

    valid_rows, invalid_rows = parse_students_csv(
        csv_text, existing_emails, existing_student_ids, teams_dict, roles_dict
    )

    return {
        "total_rows": len(valid_rows) + len(invalid_rows),
        "valid_count": len(valid_rows),
        "invalid_count": len(invalid_rows),
        "valid_rows": valid_rows,
        "invalid_rows": invalid_rows,
    }


@router.post("/confirm-bulk-import")
def confirm_bulk_import(
    req: BulkInviteRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin confirms bulk onboarding of validated students (Domain Admins scoped to authorized domain)."""
    target_domain_id = req.domain_id
    if admin_user.role == UserRole.domain_admin:
        if target_domain_id is None:
            auth_ids = get_authorized_domain_ids(admin_user, db) or []
            if len(auth_ids) == 1:
                target_domain_id = auth_ids[0]
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Domain Admins must specify an authorized domain_id for bulk import.",
                )
        require_domain_admin_access(admin_user, target_domain_id, db)

    if target_domain_id is not None:
        if not db.query(Domain).filter(Domain.id == target_domain_id).first():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Domain not found")

    created_count = 0
    created_students = []

    for item in req.students:
        email = item.get("email")
        student_id = item.get("student_id")
        full_name = item.get("full_name")
        team_id = item.get("team_id")
        role_id = item.get("role_id")
        phone = item.get("phone")

        if not email or not student_id or not full_name:
            continue

        if db.query(User).filter(User.email == email).first():
            continue
        if db.query(StudentProfile).filter(StudentProfile.student_id == student_id).first():
            continue

        new_user = User(
            email=email,
            role=UserRole.student,
            account_status=AccountStatus.pending,
        )
        db.add(new_user)
        db.flush()

        profile = StudentProfile(
            user_id=new_user.id,
            full_name=full_name,
            student_id=student_id,
            phone=phone,
            team_id=team_id,
            role_id=role_id,
        )
        db.add(profile)

        if target_domain_id is not None:
            db.add(DomainMembership(
                user_id=new_user.id,
                domain_id=target_domain_id,
                status=MembershipStatus.active,
                role=DomainRole.member,
            ))

        created_students.append((new_user, full_name, student_id))
        created_count += 1

    log_audit(
        db,
        actor_id=admin_user.id,
        action="BULK_IMPORT_STUDENTS",
        entity_type="student_profile",
        details={"created_count": created_count, "domain_id": target_domain_id},
    )
    db.commit()

    emails_sent = 0
    emails_failed = 0
    for new_user, full_name, student_id in created_students:
        token = create_access_token(data={"sub": new_user.email, "type": "activation"})
        notif = email_service.dispatch_email(
            db=db,
            event_type="student_invitation",
            recipient_email=new_user.email,
            template_data={
                "name": full_name,
                "student_id": student_id,
                "token": token,
            },
            recipient_user_id=new_user.id,
            idempotency_key=f"invite-{new_user.id}",
        )
        if notif.status == "sent":
            emails_sent += 1
        else:
            emails_failed += 1

    return {
        "message": (
            f"Onboarded {created_count} student(s): {emails_sent} invitation email(s) sent"
            + (f", {emails_failed} failed (retry in Email Logs)." if emails_failed else ".")
        ),
        "created_count": created_count,
        "emails_sent": emails_sent,
        "emails_failed": emails_failed,
    }
