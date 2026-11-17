"""Student management router — CRUD, status changes, CSV bulk import."""

from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr

from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.team import Team
from app.models.role import Role
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.audit_log import AuditLog
from app.schemas.student import StudentResponse, StudentUpdate
from app.middleware.auth import require_admin, get_current_user
from app.services.auth_service import create_access_token
from app.utils.csv_parser import parse_students_csv

router = APIRouter(prefix="/students", tags=["Student Management"])


class StatusChangeRequest(BaseModel):
    status: str  # pending, active, disabled, invitation_expired


class BulkInviteRequest(BaseModel):
    students: List[dict]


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
    """Admin: List all students with search, team, domain, and status filters."""
    query = (
        db.query(StudentProfile, User)
        .join(User, StudentProfile.user_id == User.id)
    )

    if domain_id:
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
            if m.domain and m.status.value == "active"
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
    current_user: User = Depends(get_current_user),
):
    """Get single student profile. Admins can view any; students can only view their own."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == student_id_or_profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    if current_user.role not in (UserRole.admin, UserRole.super_admin) and sp.user_id != current_user.id:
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
    """Admin updates student details."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    if update_data.full_name is not None:
        sp.full_name = update_data.full_name
    if update_data.phone is not None:
        sp.phone = update_data.phone
    if update_data.team_id is not None:
        sp.team_id = update_data.team_id
    if update_data.role_id is not None:
        sp.role_id = update_data.role_id

    db.commit()
    db.refresh(sp)
    return {"message": "Student profile updated successfully", "id": sp.id}


@router.patch("/{profile_id}/status")
def change_student_status(
    profile_id: int,
    req: StatusChangeRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin modifies an account's status (active, disabled, pending)."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    valid_statuses = [s.value for s in AccountStatus]
    if req.status not in valid_statuses:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid status. Must be one of {valid_statuses}")

    user = sp.user
    user.account_status = AccountStatus(req.status)

    log = AuditLog(
        actor_id=admin_user.id,
        action="UPDATE_USER_STATUS",
        entity_type="user",
        entity_id=user.id,
        details={"new_status": req.status},
    )
    db.add(log)
    db.commit()

    return {"message": f"Account status updated to {req.status}"}


@router.post("/{profile_id}/resend-invitation")
def resend_invitation(
    profile_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin regenerates an activation link for a student."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    user = sp.user
    token = create_access_token(data={"sub": user.email, "type": "activation"})

    return {
        "message": f"Invitation link generated for {user.email}",
        "activation_token": token,
        "activation_url": f"/activate/{token}",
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
    """Admin confirms bulk onboarding of validated students."""
    created_count = 0
    invitations = []

    for item in req.students:
        email = item.get("email")
        student_id = item.get("student_id")
        full_name = item.get("full_name")
        team_id = item.get("team_id")
        role_id = item.get("role_id")
        phone = item.get("phone")

        if not email or not student_id or not full_name:
            continue

        # Prevent duplicate insertion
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

        token = create_access_token(data={"sub": email, "type": "activation"})
        invitations.append({"email": email, "activation_token": token})
        created_count += 1

    db.commit()

    return {
        "message": f"Successfully onboarded {created_count} students.",
        "created_count": created_count,
        "invitations": invitations,
    }

