"""Team management router — CRUD, leads, members, and student PII protection."""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.team import Team
from app.models.student_profile import StudentProfile
from app.models.task_assignment import TaskAssignment
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.user import User, UserRole
from app.schemas.team import TeamCreate, TeamUpdate, TeamResponse
from app.middleware.auth import (
    require_active,
    require_admin,
    require_main_or_super_admin,
    get_authorized_domain_ids,
)
from app.services.audit_service import log_audit

router = APIRouter(prefix="/teams", tags=["Team Management"])


def _ensure_admin_can_manage_student_team(admin_user: User, student_user_id: int, db: Session):
    """Super/Main Admins can manage any student's team; Domain Admins only students in their assigned domain(s)."""
    auth_ids = get_authorized_domain_ids(admin_user, db)
    if auth_ids is None:
        return True
    if not auth_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Permission: No assigned domains.")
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


class AddMemberRequest(BaseModel):
    student_profile_id: int


def _resolve_lead_name(db: Session, team_lead_id: int):
    if not team_lead_id:
        return None
    # team_lead_id FK points to users.id; support legacy profile_id lookup fallback if needed
    lead_profile = db.query(StudentProfile).filter(StudentProfile.user_id == team_lead_id).first()
    if lead_profile:
        return lead_profile.full_name
    lead_user = db.query(User).filter(User.id == team_lead_id).first()
    return lead_user.display_name if lead_user else None


@router.get("", response_model=List[dict])
def list_teams(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List teams with lead name and member count."""
    teams = db.query(Team).all()
    res = []
    for t in teams:
        members_count = db.query(StudentProfile).filter(StudentProfile.team_id == t.id).count()
        task_assignments_count = db.query(TaskAssignment).filter(TaskAssignment.team_id == t.id).count()
        res.append({
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "team_lead_id": t.team_lead_id,
            "team_lead_name": _resolve_lead_name(db, t.team_lead_id),
            "member_count": members_count,
            "task_assignment_count": task_assignments_count,
            "can_delete": members_count == 0 and task_assignments_count == 0,
            "created_at": t.created_at,
        })
    return res


@router.post("", response_model=TeamResponse, status_code=status.HTTP_201_CREATED)
def create_team(
    team_data: TeamCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Admin creates a new team."""
    existing = db.query(Team).filter(Team.name.ilike(team_data.name)).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="A team with this name already exists")

    new_team = Team(
        name=team_data.name,
        description=team_data.description,
        team_lead_id=team_data.team_lead_id,
    )
    db.add(new_team)
    db.flush()
    log_audit(
        db,
        actor_id=admin_user.id,
        action="CREATE_TEAM",
        entity_type="team",
        entity_id=new_team.id,
        details={"name": new_team.name},
    )
    db.commit()
    db.refresh(new_team)
    return new_team


@router.get("/{team_id}")
def get_team_detail(
    team_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Get team info and members.
    - Admins see full member metadata.
    - Students can only view their own team (non-PII summary: no emails or student IDs).
    """
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    if not current_user.is_admin:
        my_profile = current_user.student_profile
        if not my_profile or my_profile.team_id != team_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You can only view details of your own team.",
            )

    members = (
        db.query(StudentProfile, User)
        .join(User, StudentProfile.user_id == User.id)
        .filter(StudentProfile.team_id == team_id)
        .all()
    )

    if current_user.is_admin:
        members_list = [
            {
                "id": sp.id,
                "user_id": u.id,
                "full_name": sp.full_name,
                "student_id": sp.student_id,
                "email": u.email,
                "avatar_url": u.avatar_url,
                "role": sp.role.name if sp.role else None,
                "status": u.account_status.value,
            }
            for sp, u in members
        ]
    else:
        members_list = [
            {
                "id": sp.id,
                "user_id": u.id,
                "full_name": sp.full_name,
                "avatar_url": u.avatar_url,
                "role": sp.role.name if sp.role else None,
            }
            for sp, u in members
        ]

    return {
        "id": team.id,
        "name": team.name,
        "description": team.description,
        "team_lead_id": team.team_lead_id,
        "team_lead_name": _resolve_lead_name(db, team.team_lead_id),
        "members": members_list,
        "created_at": team.created_at,
    }


@router.put("/{team_id}", response_model=TeamResponse)
def update_team(
    team_id: int,
    data: TeamUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Admin updates team details."""
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    if data.name is not None:
        team.name = data.name
    if data.description is not None:
        team.description = data.description
    if data.team_lead_id is not None:
        team.team_lead_id = data.team_lead_id

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_TEAM",
        entity_type="team",
        entity_id=team.id,
        details={"name": team.name, "team_lead_id": team.team_lead_id},
    )
    db.commit()
    db.refresh(team)
    return team


@router.post("/{team_id}/members")
def add_member_to_team(
    team_id: int,
    req: AddMemberRequest,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin adds a student to a team."""
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    sp = db.query(StudentProfile).filter(StudentProfile.id == req.student_profile_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")

    _ensure_admin_can_manage_student_team(admin_user, sp.user_id, db)

    sp.team_id = team_id
    log_audit(
        db,
        actor_id=admin_user.id,
        action="ADD_TEAM_MEMBER",
        entity_type="team",
        entity_id=team.id,
        details={"student_profile_id": sp.id, "user_id": sp.user_id},
    )
    db.commit()
    return {"message": f"{sp.full_name} added to {team.name}"}


@router.delete("/{team_id}/members/{profile_id}")
def remove_member_from_team(
    team_id: int,
    profile_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin removes a student from a team."""
    sp = db.query(StudentProfile).filter(StudentProfile.id == profile_id, StudentProfile.team_id == team_id).first()
    if not sp:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student is not in this team")

    _ensure_admin_can_manage_student_team(admin_user, sp.user_id, db)

    team = sp.team
    sp.team_id = None
    if team and team.team_lead_id in (sp.user_id, sp.id):
        team.team_lead_id = None

    log_audit(
        db,
        actor_id=admin_user.id,
        action="REMOVE_TEAM_MEMBER",
        entity_type="team",
        entity_id=team_id,
        details={"student_profile_id": sp.id, "user_id": sp.user_id},
    )
    db.commit()
    return {"message": "Member removed from team"}


@router.delete("/{team_id}")
def delete_team(
    team_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_main_or_super_admin),
):
    """Super Admin & Main Admin only: Safely delete an unused team with zero members and zero task assignments."""
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    member_count = db.query(StudentProfile).filter(StudentProfile.team_id == team_id).count()
    if member_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot delete '{team.name}' because {member_count} student(s) are still assigned to it. Remove or reassign members first.",
        )

    assignment_count = db.query(TaskAssignment).filter(TaskAssignment.team_id == team_id).count()
    if assignment_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot delete '{team.name}' because it is referenced by {assignment_count} historical task assignment(s).",
        )

    team_name = team.name
    log_audit(
        db,
        actor_id=admin_user.id,
        action="DELETE_TEAM",
        entity_type="team",
        entity_id=team.id,
        details={"name": team_name},
    )
    db.delete(team)
    db.commit()
    return {"message": f"Team '{team_name}' deleted successfully."}
