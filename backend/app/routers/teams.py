"""Team management router — CRUD, leads, members."""

from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.team import Team
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.schemas.team import TeamCreate, TeamUpdate, TeamResponse
from app.middleware.auth import require_admin, get_current_user

router = APIRouter(prefix="/teams", tags=["Team Management"])


class AddMemberRequest(BaseModel):
    student_profile_id: int


@router.get("", response_model=List[dict])
def list_teams(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all teams with lead name and member count."""
    teams = db.query(Team).all()
    res = []
    for t in teams:
        members_count = db.query(StudentProfile).filter(StudentProfile.team_id == t.id).count()
        lead_name = None
        if t.team_lead_id:
            lead_profile = db.query(StudentProfile).filter(StudentProfile.id == t.team_lead_id).first()
            if lead_profile:
                lead_name = lead_profile.full_name

        res.append({
            "id": t.id,
            "name": t.name,
            "description": t.description,
            "team_lead_id": t.team_lead_id,
            "team_lead_name": lead_name,
            "member_count": members_count,
            "created_at": t.created_at,
        })
    return res


@router.post("", response_model=TeamResponse, status_code=status.HTTP_201_CREATED)
def create_team(
    team_data: TeamCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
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
    db.commit()
    db.refresh(new_team)
    return new_team


@router.get("/{team_id}")
def get_team_detail(
    team_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get team info and list of members."""
    team = db.query(Team).filter(Team.id == team_id).first()
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    members = (
        db.query(StudentProfile, User)
        .join(User, StudentProfile.user_id == User.id)
        .filter(StudentProfile.team_id == team_id)
        .all()
    )

    lead_name = None
    if team.team_lead_id:
        lead_profile = db.query(StudentProfile).filter(StudentProfile.id == team.team_lead_id).first()
        if lead_profile:
            lead_name = lead_profile.full_name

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

    return {
        "id": team.id,
        "name": team.name,
        "description": team.description,
        "team_lead_id": team.team_lead_id,
        "team_lead_name": lead_name,
        "members": members_list,
        "created_at": team.created_at,
    }


@router.put("/{team_id}", response_model=TeamResponse)
def update_team(
    team_id: int,
    data: TeamUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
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

    sp.team_id = team_id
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

    sp.team_id = None
    if sp.id == sp.team.team_lead_id if sp.team else False:
        sp.team.team_lead_id = None

    db.commit()
    return {"message": "Member removed from team"}

