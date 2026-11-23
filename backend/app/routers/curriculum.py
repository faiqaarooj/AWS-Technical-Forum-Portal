"""Curriculum router — Dynamic Learning Journey management for phases, weeks, sessions, resources, projects, and progression."""

import os
import uuid
import mimetypes
from pathlib import Path
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import or_, and_, desc
from pydantic import BaseModel, HttpUrl

from app.database import get_db
from app.models.curriculum import (
    CurriculumPhase,
    CurriculumWeek,
    CurriculumResource,
    CurriculumProject,
    ProjectMilestone,
    ProjectSubmission,
    StudentPhaseProgress,
    StudentStarAward,
    ResourceType,
    ProjectStatus,
)
from app.models.learning_session import LearningSession
from app.models.task import Task, TaskStatus
from app.models.task_assignment import TaskAssignment
from app.models.submission import Submission
from app.models.review import Review
from app.models.badge import Badge, StudentBadge
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.user import User, UserRole
from app.middleware.auth import (
    require_active,
    require_admin,
    get_current_user_flexible,
    get_authorized_domain_ids,
    require_domain_admin_access,
    get_student_enrolled_domain_ids,
    resolve_user_from_ticket_or_credentials,
)
from app.services.task_progress_service import verify_student_task_access
from app.services.file_service import (
    save_upload,
    get_file_path,
    delete_file,
    get_file_response,
    is_storage_key,
    ALLOWED_RESOURCE_EXTENSIONS,
    validate_external_url,
)
from app.services.audit_service import log_audit
from app.config import settings

router = APIRouter(prefix="/curriculum", tags=["Curriculum & Learning Journey"])

ALLOWED_CURRICULUM_EXTENSIONS = ALLOWED_RESOURCE_EXTENSIONS
MAX_RESOURCE_FILE_SIZE = settings.MAX_RESOURCE_UPLOAD_BYTES
_curriculum_res_bearer = HTTPBearer(auto_error=False)

check_admin_domain_access = require_domain_admin_access


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------

class PhaseCreate(BaseModel):
    domain_id: int
    phase_number: Optional[int] = None
    title: str
    description: Optional[str] = None
    learning_objectives: Optional[str] = None
    duration_weeks: Optional[int] = 1
    prerequisites: Optional[str] = None
    completion_requirements: Optional[Dict[str, Any]] = {}
    associated_badge_id: Optional[int] = None
    star_award_enabled: Optional[bool] = False
    star_award_scale: Optional[int] = 5
    star_award_criteria: Optional[str] = None
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class PhaseUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    learning_objectives: Optional[str] = None
    duration_weeks: Optional[int] = None
    prerequisites: Optional[str] = None
    completion_requirements: Optional[Dict[str, Any]] = None
    associated_badge_id: Optional[int] = None
    star_award_enabled: Optional[bool] = None
    star_award_scale: Optional[int] = None
    star_award_criteria: Optional[str] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class WeekCreate(BaseModel):
    domain_id: int
    phase_number: int = 1
    week_number: Optional[int] = None
    title: str
    description: Optional[str] = None
    learning_objectives: Optional[str] = None
    expected_outcomes: Optional[str] = None
    completion_criteria: Optional[List[str]] = []
    star_award_enabled: Optional[bool] = False
    star_award_scale: Optional[int] = 5
    star_award_criteria: Optional[str] = None
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class WeekUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    learning_objectives: Optional[str] = None
    expected_outcomes: Optional[str] = None
    completion_criteria: Optional[List[str]] = None
    star_award_enabled: Optional[bool] = None
    star_award_scale: Optional[int] = None
    star_award_criteria: Optional[str] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class StarAwardCreate(BaseModel):
    student_id: int
    domain_id: int
    target_type: str  # 'phase' | 'week'
    phase_id: Optional[int] = None
    week_id: Optional[int] = None
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    stars: int  # strictly 1..5
    reason: Optional[str] = None


class StarAwardUpdate(BaseModel):
    stars: Optional[int] = None  # strictly 1..5
    reason: Optional[str] = None


class ResourceLinkCreate(BaseModel):
    domain_id: int
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    session_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    resource_type: str = "link"
    external_url: str
    is_mandatory: Optional[bool] = False
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class ResourceUpdate(BaseModel):
    domain_id: Optional[int] = None
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    session_id: Optional[int] = None
    title: Optional[str] = None
    description: Optional[str] = None
    resource_type: Optional[str] = None
    external_url: Optional[str] = None
    is_mandatory: Optional[bool] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class ProjectCreate(BaseModel):
    domain_id: int
    phase_number: int
    week_number: int
    title: str
    problem_statement: Optional[str] = None
    learning_objectives: Optional[str] = None
    difficulty: Optional[str] = "intermediate"
    is_team_based: Optional[bool] = False
    required_technologies: Optional[List[str]] = []
    instructions: Optional[str] = None
    deliverable_format: Optional[str] = "repo_and_live_url"
    repo_url_required: Optional[bool] = True
    deploy_url_required: Optional[bool] = True
    evaluation_rubric: Optional[Dict[str, Any]] = {}
    deadline: Optional[datetime] = None
    associated_badge_id: Optional[int] = None
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class ProjectUpdate(BaseModel):
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    title: Optional[str] = None
    problem_statement: Optional[str] = None
    learning_objectives: Optional[str] = None
    difficulty: Optional[str] = None
    is_team_based: Optional[bool] = None
    required_technologies: Optional[List[str]] = None
    instructions: Optional[str] = None
    deliverable_format: Optional[str] = None
    repo_url_required: Optional[bool] = None
    deploy_url_required: Optional[bool] = None
    evaluation_rubric: Optional[Dict[str, Any]] = None
    deadline: Optional[datetime] = None
    associated_badge_id: Optional[int] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class MilestoneCreate(BaseModel):
    milestone_number: int
    title: str
    instructions: Optional[str] = None
    deliverables: Optional[str] = None
    due_date: Optional[datetime] = None
    is_mandatory: Optional[bool] = True


class MilestoneUpdate(BaseModel):
    milestone_number: Optional[int] = None
    title: Optional[str] = None
    instructions: Optional[str] = None
    deliverables: Optional[str] = None
    due_date: Optional[datetime] = None
    is_mandatory: Optional[bool] = None


class ProjectSubmit(BaseModel):
    repo_url: Optional[str] = None
    live_url: Optional[str] = None
    deliverable_text: Optional[str] = None


class ProjectReviewAction(BaseModel):
    status: str  # approved, revision_required, rejected
    score: Optional[int] = None
    feedback: Optional[str] = None


class UnlockOverrideRequest(BaseModel):
    student_id: int
    domain_id: int
    phase_number: int
    override_reason: str


class PhaseRestoreRequest(BaseModel):
    publish: bool = False


class WeekRestoreRequest(BaseModel):
    publish: bool = False


# ---------------------------------------------------------------------------
# Phase Endpoints
# ---------------------------------------------------------------------------

@router.get("/phases")
def list_phases(
    domain_id: Optional[int] = Query(None),
    include_unpublished: bool = Query(False),
    view: Optional[str] = Query(None, description="active | archived"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List phases with strict role & domain isolation (students never see unpublished or archived phases)."""
    base_query = db.query(CurriculumPhase)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        if domain_id is not None:
            if domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
            base_query = base_query.filter(CurriculumPhase.domain_id == domain_id)
        else:
            base_query = base_query.filter(CurriculumPhase.domain_id.in_(enrolled_ids)) if enrolled_ids else base_query.filter(CurriculumPhase.id == -1)
        # Unconditionally enforce published and non-archived for students
        query = base_query.filter(CurriculumPhase.is_published == True, CurriculumPhase.is_archived == False)
        active_count = query.count()
        archived_count = 0
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            base_query = base_query.filter(CurriculumPhase.domain_id == domain_id)
        elif auth_ids is not None:
            base_query = base_query.filter(CurriculumPhase.domain_id.in_(auth_ids)) if auth_ids else base_query.filter(CurriculumPhase.id == -1)

        active_count = base_query.filter(CurriculumPhase.is_archived == False).count()
        archived_count = base_query.filter(CurriculumPhase.is_archived == True).count()

        if view == "archived":
            query = base_query.filter(CurriculumPhase.is_archived == True)
        elif view == "all":
            query = base_query
        else:
            query = base_query.filter(CurriculumPhase.is_archived == False)
            if not include_unpublished:
                query = query.filter(CurriculumPhase.is_published == True)

    phases = query.order_by(CurriculumPhase.domain_id, CurriculumPhase.phase_number, CurriculumPhase.order_index).all()

    result = []
    for p in phases:
        weeks_count = db.query(CurriculumWeek).filter(
            CurriculumWeek.domain_id == p.domain_id,
            CurriculumWeek.phase_number == p.phase_number,
            CurriculumWeek.is_archived == False,
        ).count()

        sessions_count = db.query(LearningSession).filter(
            LearningSession.domain_id == p.domain_id,
            LearningSession.phase_number == p.phase_number,
        ).count()

        projects_count = db.query(CurriculumProject).filter(
            CurriculumProject.domain_id == p.domain_id,
            CurriculumProject.phase_number == p.phase_number,
            CurriculumProject.is_archived == False,
        ).count()

        tasks_count = db.query(Task).filter(
            Task.domain_id == p.domain_id,
            Task.phase_number == p.phase_number,
        ).count()

        awarded_stars_count = db.query(StudentStarAward).filter(
            StudentStarAward.domain_id == p.domain_id,
            StudentStarAward.target_type == "phase",
            StudentStarAward.phase_number == p.phase_number,
        ).count()

        result.append({
            "id": p.id,
            "domain_id": p.domain_id,
            "domain_name": p.domain.name if p.domain else None,
            "domain_code": p.domain.code if p.domain else None,
            "phase_number": p.phase_number,
            "title": p.title,
            "description": p.description,
            "learning_objectives": p.learning_objectives,
            "duration_weeks": p.duration_weeks,
            "prerequisites": p.prerequisites,
            "completion_requirements": p.completion_requirements or {},
            "associated_badge_id": p.associated_badge_id,
            "badge_name": p.associated_badge.title if p.associated_badge else None,
            "badge_icon": p.associated_badge.badge_icon if p.associated_badge else None,
            "star_award_enabled": bool(p.star_award_enabled),
            "star_award_scale": p.star_award_scale or 5,
            "star_award_criteria": p.star_award_criteria,
            "awarded_stars_count": awarded_stars_count,
            "is_published": p.is_published,
            "is_archived": p.is_archived,
            "order_index": p.order_index,
            "weeks_count": weeks_count,
            "sessions_count": sessions_count,
            "projects_count": projects_count,
            "tasks_count": tasks_count,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        })

    if view is not None:
        return {
            "items": result,
            "total": len(result),
            "active_count": active_count,
            "archived_count": archived_count,
        }
    return result


@router.post("/phases", status_code=status.HTTP_201_CREATED)
def create_phase(
    phase_data: PhaseCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin creates a new learning phase dynamically."""
    check_admin_domain_access(admin, phase_data.domain_id, db)

    # Determine phase_number if omitted
    if not phase_data.phase_number:
        max_phase = db.query(CurriculumPhase.phase_number).filter(
            CurriculumPhase.domain_id == phase_data.domain_id
        ).order_by(desc(CurriculumPhase.phase_number)).first()
        phase_num = (max_phase[0] + 1) if max_phase else 1
    else:
        phase_num = phase_data.phase_number

    # Verify uniqueness
    existing = db.query(CurriculumPhase).filter(
        CurriculumPhase.domain_id == phase_data.domain_id,
        CurriculumPhase.phase_number == phase_num,
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Phase {phase_num} already exists for this domain.",
        )

    star_scale = phase_data.star_award_scale if phase_data.star_award_scale is not None else 5
    if star_scale < 1 or star_scale > 5:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Star award scale must be between 1 and 5.")

    phase = CurriculumPhase(
        domain_id=phase_data.domain_id,
        phase_number=phase_num,
        title=phase_data.title.strip(),
        description=phase_data.description,
        learning_objectives=phase_data.learning_objectives,
        duration_weeks=phase_data.duration_weeks or 1,
        prerequisites=phase_data.prerequisites,
        completion_requirements=phase_data.completion_requirements or {},
        associated_badge_id=phase_data.associated_badge_id,
        star_award_enabled=bool(phase_data.star_award_enabled),
        star_award_scale=star_scale,
        star_award_criteria=(phase_data.star_award_criteria or "").strip() or None,
        is_published=phase_data.is_published if phase_data.is_published is not None else True,
        order_index=phase_data.order_index or 0,
    )
    db.add(phase)
    db.commit()
    db.refresh(phase)

    return {
        "message": f"Phase {phase.phase_number} created successfully.",
        "phase": {
            "id": phase.id,
            "domain_id": phase.domain_id,
            "phase_number": phase.phase_number,
            "title": phase.title,
            "is_published": phase.is_published,
        }
    }


@router.put("/phases/{phase_id}")
def update_phase(
    phase_id: int,
    phase_data: PhaseUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates phase details, publication status, or learning objectives."""
    phase = db.query(CurriculumPhase).filter(CurriculumPhase.id == phase_id).first()
    if not phase:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Phase not found.")

    check_admin_domain_access(admin, phase.domain_id, db)

    update_dict = phase_data.dict(exclude_unset=True)
    if "star_award_scale" in update_dict and update_dict["star_award_scale"] is not None:
        if update_dict["star_award_scale"] < 1 or update_dict["star_award_scale"] > 5:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Star award scale must be between 1 and 5.")
    if "star_award_criteria" in update_dict and update_dict["star_award_criteria"] is not None:
        update_dict["star_award_criteria"] = update_dict["star_award_criteria"].strip() or None
    for key, value in update_dict.items():
        setattr(phase, key, value)

    phase.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(phase)

    return {"message": "Phase updated successfully.", "phase_id": phase.id}


@router.delete("/phases/{phase_id}")
def delete_phase(
    phase_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Archive a phase safely (soft archive preserving all child records)."""
    phase = db.query(CurriculumPhase).filter(CurriculumPhase.id == phase_id).first()
    if not phase:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Phase not found.")

    check_admin_domain_access(admin, phase.domain_id, db)

    # Soft archive
    phase.is_archived = True
    phase.is_published = False
    phase.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="ARCHIVE_PHASE",
        entity_type="curriculum_phase",
        entity_id=phase.id,
        details={
            "domain_id": phase.domain_id,
            "phase_number": phase.phase_number,
            "title": phase.title,
        },
    )
    db.commit()

    return {"message": f"Phase {phase.phase_number} archived safely."}


@router.post("/phases/{phase_id}/restore")
def restore_phase(
    phase_id: int,
    payload: PhaseRestoreRequest = PhaseRestoreRequest(),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin restores an archived phase as Draft (default) or Published (after publication validation)."""
    phase = db.query(CurriculumPhase).filter(CurriculumPhase.id == phase_id).first()
    if not phase:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Phase not found.")

    check_admin_domain_access(admin, phase.domain_id, db)

    if not phase.is_archived:
        return {"message": "Phase is already active.", "phase_id": phase.id}

    # Publication validation
    if payload.publish:
        if not phase.title or not phase.title.strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Phase title is required for publishing.")
        if not phase.duration_weeks or phase.duration_weeks < 1:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Phase duration must be at least 1 week for publishing.")

    phase.is_archived = False
    phase.is_published = payload.publish
    phase.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="RESTORE_PHASE",
        entity_type="curriculum_phase",
        entity_id=phase.id,
        details={
            "domain_id": phase.domain_id,
            "phase_number": phase.phase_number,
            "title": phase.title,
            "restored_as": "published" if payload.publish else "draft",
        },
    )
    db.commit()

    status_label = "published to students" if payload.publish else "restored as draft"
    return {"message": f"Phase {phase.phase_number} {status_label} successfully.", "phase_id": phase.id}


# ---------------------------------------------------------------------------
# Week Endpoints
# ---------------------------------------------------------------------------

@router.get("/weeks")
def list_weeks(
    domain_id: int = Query(...),
    phase_number: Optional[int] = Query(None),
    view: Optional[str] = Query(None, description="active | archived"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List weeks within a domain and optional phase with strict domain isolation."""
    if current_user.role == UserRole.student:
        if domain_id not in get_student_enrolled_domain_ids(current_user, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
    else:
        require_domain_admin_access(current_user, domain_id, db)

    base_query = db.query(CurriculumWeek).filter(CurriculumWeek.domain_id == domain_id)
    if phase_number is not None:
        base_query = base_query.filter(CurriculumWeek.phase_number == phase_number)

    if current_user.role == UserRole.student:
        query = base_query.filter(CurriculumWeek.is_published == True, CurriculumWeek.is_archived == False)
        active_count = query.count()
        archived_count = 0
    else:
        active_count = base_query.filter(CurriculumWeek.is_archived == False).count()
        archived_count = base_query.filter(CurriculumWeek.is_archived == True).count()
        if view == "archived":
            query = base_query.filter(CurriculumWeek.is_archived == True)
        elif view == "all":
            query = base_query
        else:
            query = base_query.filter(CurriculumWeek.is_archived == False)

    weeks = query.order_by(CurriculumWeek.phase_number, CurriculumWeek.week_number, CurriculumWeek.order_index).all()

    result = []
    for w in weeks:
        sessions_count = db.query(LearningSession).filter(
            LearningSession.domain_id == w.domain_id,
            LearningSession.phase_number == w.phase_number,
            LearningSession.week_number == w.week_number,
        ).count()

        tasks_count = db.query(Task).filter(
            Task.domain_id == w.domain_id,
            Task.phase_number == w.phase_number,
            Task.week_number == w.week_number,
        ).count()

        resources_count = db.query(CurriculumResource).filter(
            CurriculumResource.domain_id == w.domain_id,
            CurriculumResource.phase_number == w.phase_number,
            CurriculumResource.week_number == w.week_number,
            CurriculumResource.is_archived == False,
        ).count()

        awarded_stars_count = db.query(StudentStarAward).filter(
            StudentStarAward.domain_id == w.domain_id,
            StudentStarAward.target_type == "week",
            StudentStarAward.phase_number == w.phase_number,
            StudentStarAward.week_number == w.week_number,
        ).count()

        result.append({
            "id": w.id,
            "domain_id": w.domain_id,
            "phase_id": w.phase_id,
            "phase_number": w.phase_number,
            "week_number": w.week_number,
            "title": w.title,
            "description": w.description,
            "learning_objectives": w.learning_objectives,
            "expected_outcomes": w.expected_outcomes,
            "completion_criteria": w.completion_criteria or [],
            "star_award_enabled": bool(w.star_award_enabled),
            "star_award_scale": w.star_award_scale or 5,
            "star_award_criteria": w.star_award_criteria,
            "awarded_stars_count": awarded_stars_count,
            "is_published": w.is_published,
            "is_archived": w.is_archived,
            "order_index": w.order_index,
            "sessions_count": sessions_count,
            "tasks_count": tasks_count,
            "resources_count": resources_count,
        })

    if view is not None:
        return {
            "items": result,
            "total": len(result),
            "active_count": active_count,
            "archived_count": archived_count,
        }
    return result


@router.post("/weeks", status_code=status.HTTP_201_CREATED)
def create_week(
    week_data: WeekCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin adds a new week to a phase."""
    check_admin_domain_access(admin, week_data.domain_id, db)

    # Link to phase if exists
    phase = db.query(CurriculumPhase).filter(
        CurriculumPhase.domain_id == week_data.domain_id,
        CurriculumPhase.phase_number == week_data.phase_number,
    ).first()

    if not week_data.week_number:
        max_week = db.query(CurriculumWeek.week_number).filter(
            CurriculumWeek.domain_id == week_data.domain_id,
            CurriculumWeek.phase_number == week_data.phase_number,
        ).order_by(desc(CurriculumWeek.week_number)).first()
        week_num = (max_week[0] + 1) if max_week else 1
    else:
        week_num = week_data.week_number

    existing = db.query(CurriculumWeek).filter(
        CurriculumWeek.domain_id == week_data.domain_id,
        CurriculumWeek.phase_number == week_data.phase_number,
        CurriculumWeek.week_number == week_num,
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Week {week_num} already exists in Phase {week_data.phase_number} for this domain.",
        )

    star_scale = week_data.star_award_scale if week_data.star_award_scale is not None else 5
    if star_scale < 1 or star_scale > 5:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Star award scale must be between 1 and 5.")

    week = CurriculumWeek(
        phase_id=phase.id if phase else None,
        domain_id=week_data.domain_id,
        phase_number=week_data.phase_number,
        week_number=week_num,
        title=week_data.title.strip(),
        description=week_data.description,
        learning_objectives=week_data.learning_objectives,
        expected_outcomes=week_data.expected_outcomes,
        completion_criteria=week_data.completion_criteria or [],
        star_award_enabled=bool(week_data.star_award_enabled),
        star_award_scale=star_scale,
        star_award_criteria=(week_data.star_award_criteria or "").strip() or None,
        is_published=week_data.is_published if week_data.is_published is not None else True,
        order_index=week_data.order_index or 0,
    )
    db.add(week)

    # Update phase duration_weeks if greater
    if phase and week_num > phase.duration_weeks:
        phase.duration_weeks = week_num

    db.commit()
    db.refresh(week)

    return {"message": f"Week {week.week_number} created successfully.", "week_id": week.id}


@router.put("/weeks/{week_id}")
def update_week(
    week_id: int,
    week_data: WeekUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates week curriculum details."""
    week = db.query(CurriculumWeek).filter(CurriculumWeek.id == week_id).first()
    if not week:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Week not found.")

    check_admin_domain_access(admin, week.domain_id, db)

    update_dict = week_data.dict(exclude_unset=True)
    if "star_award_scale" in update_dict and update_dict["star_award_scale"] is not None:
        if update_dict["star_award_scale"] < 1 or update_dict["star_award_scale"] > 5:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Star award scale must be between 1 and 5.")
    if "star_award_criteria" in update_dict and update_dict["star_award_criteria"] is not None:
        update_dict["star_award_criteria"] = update_dict["star_award_criteria"].strip() or None
    for key, value in update_dict.items():
        setattr(week, key, value)

    week.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(week)

    return {"message": "Week updated successfully.", "week_id": week.id}


@router.delete("/weeks/{week_id}")
def delete_week(
    week_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Archive a week safely."""
    week = db.query(CurriculumWeek).filter(CurriculumWeek.id == week_id).first()
    if not week:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Week not found.")

    check_admin_domain_access(admin, week.domain_id, db)

    week.is_archived = True
    week.is_published = False
    week.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="ARCHIVE_WEEK",
        entity_type="curriculum_week",
        entity_id=week.id,
        details={
            "domain_id": week.domain_id,
            "phase_number": week.phase_number,
            "week_number": week.week_number,
            "title": week.title,
        },
    )
    db.commit()

    return {"message": f"Week {week.week_number} archived successfully."}


@router.post("/weeks/{week_id}/restore")
def restore_week(
    week_id: int,
    payload: WeekRestoreRequest = WeekRestoreRequest(),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin restores an archived week as Draft (default) or Published (after publication validation)."""
    week = db.query(CurriculumWeek).filter(CurriculumWeek.id == week_id).first()
    if not week:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Week not found.")

    check_admin_domain_access(admin, week.domain_id, db)

    if not week.is_archived:
        return {"message": "Week is already active.", "week_id": week.id}

    # Publication validation
    if payload.publish:
        if not week.title or not week.title.strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Week title is required for publishing.")

    week.is_archived = False
    week.is_published = payload.publish
    week.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="RESTORE_WEEK",
        entity_type="curriculum_week",
        entity_id=week.id,
        details={
            "domain_id": week.domain_id,
            "phase_number": week.phase_number,
            "week_number": week.week_number,
            "title": week.title,
            "restored_as": "published" if payload.publish else "draft",
        },
    )
    db.commit()

    status_label = "published to students" if payload.publish else "restored as draft"
    return {"message": f"Week {week.week_number} {status_label} successfully.", "week_id": week.id}


# ---------------------------------------------------------------------------
# Resources Endpoints (Documents, Slides, Links, Guides, Structured Files)
# ---------------------------------------------------------------------------

def _get_resource_task_references(db: Session, resource_id: int) -> List[Dict[str, Any]]:
    """Find any non-archived tasks referencing this curriculum resource."""
    ref_keys = [str(resource_id), f"curr_{resource_id}"]
    tasks = (
        db.query(Task)
        .filter(Task.related_resource_id.in_(ref_keys), Task.is_archived == False)
        .all()
    )
    return [{"id": t.id, "title": t.title} for t in tasks]


def _is_file_referenced_elsewhere(db: Session, stored_path: str, exclude_resource_id: Optional[int] = None) -> bool:
    """Check whether a stored physical file is still referenced by another curriculum or session resource."""
    if not stored_path:
        return False
    q = db.query(CurriculumResource).filter(CurriculumResource.file_url == stored_path)
    if exclude_resource_id is not None:
        q = q.filter(CurriculumResource.id != exclude_resource_id)
    if q.first() is not None:
        return True
    for sess in db.query(LearningSession).all():
        for sr in (sess.resources or []):
            if isinstance(sr, dict) and sr.get("stored_path") == stored_path:
                return True
    return False


def _validate_resource_session_association(db: Session, domain_id: int, session_id: Optional[int]) -> Optional[LearningSession]:
    """Ensure an optionally attached session exists and belongs to the same domain."""
    if session_id is None:
        return None
    sess = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not sess:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Associated session not found.")
    if sess.domain_id != domain_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Associated session must belong to the same domain as the resource.",
        )
    return sess


def _serialize_curriculum_resource(r: CurriculumResource, task_refs: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    refs = task_refs if task_refs is not None else []
    res_status = "archived" if r.is_archived else ("published" if r.is_published else "draft")
    is_standalone = (r.phase_number is None) and (r.week_number is None) and (r.session_id is None)
    return {
        "id": r.id,
        "source": "curriculum",
        "domain_id": r.domain_id,
        "domain_name": r.domain.name if r.domain else None,
        "phase_number": r.phase_number,
        "week_number": r.week_number,
        "session_id": r.session_id,
        "session_title": r.session.title if r.session else None,
        "title": r.title,
        "description": r.description,
        "resource_type": r.resource_type.value if hasattr(r.resource_type, "value") else str(r.resource_type),
        "file_name": r.file_name,
        "file_type": r.file_type,
        "file_size_bytes": r.file_size_bytes,
        "has_file": bool(r.file_url),
        "external_url": r.external_url,
        "preview_url": f"/api/v1/curriculum/resources/{r.id}/download" if r.file_url else None,
        "download_url": f"/api/v1/curriculum/resources/{r.id}/download?download=true" if r.file_url else None,
        "is_mandatory": r.is_mandatory,
        "is_published": r.is_published,
        "is_archived": r.is_archived,
        "status": res_status,
        "is_standalone": is_standalone,
        "uploaded_by": r.uploaded_by,
        "uploader_name": r.uploader.display_name if r.uploader else None,
        "order_index": r.order_index,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
        "task_references": refs,
        "can_hard_delete": (not r.is_published) and (len(refs) == 0),
    }


@router.get("/resources/config")
def get_resource_upload_config(
    current_user: User = Depends(require_active),
):
    """Return actual backend-configured file upload limits and allowed formats."""
    return {
        "max_file_size_bytes": MAX_RESOURCE_FILE_SIZE,
        "max_file_size_mb": round(MAX_RESOURCE_FILE_SIZE / (1024 * 1024)),
        "allowed_extensions": sorted(ALLOWED_CURRICULUM_EXTENSIONS),
    }


@router.get("/resources")
def list_resources(
    domain_id: Optional[int] = Query(None),
    phase_number: Optional[int] = Query(None),
    week_number: Optional[int] = Query(None),
    session_id: Optional[int] = Query(None),
    resource_type: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    standalone_only: Optional[bool] = Query(None),
    include_archived: bool = Query(False),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List curriculum resources with strict domain isolation and rich filters."""
    query = db.query(CurriculumResource)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        if domain_id is not None:
            if domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
            query = query.filter(CurriculumResource.domain_id == domain_id)
        else:
            if not enrolled_ids:
                return []
            query = query.filter(CurriculumResource.domain_id.in_(enrolled_ids))
        query = query.filter(
            CurriculumResource.is_published == True,
            CurriculumResource.is_archived == False,
        )
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(CurriculumResource.domain_id == domain_id)
        elif auth_ids is not None:
            if not auth_ids:
                return []
            query = query.filter(CurriculumResource.domain_id.in_(auth_ids))

        if status_filter == "archived":
            query = query.filter(CurriculumResource.is_archived == True)
        elif status_filter == "published":
            query = query.filter(CurriculumResource.is_archived == False, CurriculumResource.is_published == True)
        elif status_filter == "draft":
            query = query.filter(CurriculumResource.is_archived == False, CurriculumResource.is_published == False)
        elif not include_archived:
            query = query.filter(CurriculumResource.is_archived == False)

    if phase_number is not None:
        query = query.filter(CurriculumResource.phase_number == phase_number)
    if week_number is not None:
        query = query.filter(CurriculumResource.week_number == week_number)
    if session_id is not None:
        query = query.filter(CurriculumResource.session_id == session_id)
    if standalone_only:
        query = query.filter(
            CurriculumResource.phase_number.is_(None),
            CurriculumResource.week_number.is_(None),
            CurriculumResource.session_id.is_(None),
        )
    if resource_type:
        try:
            query = query.filter(CurriculumResource.resource_type == ResourceType(resource_type))
        except ValueError:
            pass
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.filter(
            or_(
                CurriculumResource.title.ilike(pattern),
                CurriculumResource.description.ilike(pattern),
                CurriculumResource.file_name.ilike(pattern),
            )
        )

    resources = query.order_by(CurriculumResource.created_at.desc(), CurriculumResource.id.desc()).all()

    return [
        _serialize_curriculum_resource(r, _get_resource_task_references(db, r.id))
        for r in resources
    ]


@router.post("/resources/link", status_code=status.HTTP_201_CREATED)
def create_link_resource(
    res_data: ResourceLinkCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin adds an external link resource (standalone or optionally linked to phase/week/session)."""
    check_admin_domain_access(admin, res_data.domain_id, db)

    if not res_data.title or not res_data.title.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource title is required.")

    try:
        safe_url = validate_external_url(res_data.external_url)
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

    _validate_resource_session_association(db, res_data.domain_id, res_data.session_id)

    try:
        rtype = ResourceType(res_data.resource_type)
    except ValueError:
        rtype = ResourceType.link

    res = CurriculumResource(
        domain_id=res_data.domain_id,
        phase_number=res_data.phase_number,
        week_number=res_data.week_number,
        session_id=res_data.session_id,
        title=res_data.title.strip(),
        description=(res_data.description or "").strip() or None,
        resource_type=rtype,
        external_url=safe_url,
        uploaded_by=admin.id,
        is_mandatory=bool(res_data.is_mandatory) if res_data.is_mandatory is not None else False,
        is_published=bool(res_data.is_published) if res_data.is_published is not None else True,
        order_index=res_data.order_index or 0,
    )
    db.add(res)
    db.flush()
    log_audit(
        db,
        actor_id=admin.id,
        action="CREATE_RESOURCE_LINK",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={
            "title": res.title,
            "domain_id": res.domain_id,
            "phase_number": res.phase_number,
            "week_number": res.week_number,
            "session_id": res.session_id,
            "is_published": res.is_published,
        },
    )
    db.commit()
    db.refresh(res)

    return {
        "message": "Resource created successfully.",
        "resource_id": res.id,
        "resource": _serialize_curriculum_resource(res),
    }


@router.post("/resources/upload", status_code=status.HTTP_201_CREATED)
async def upload_document_resource(
    domain_id: int = Form(...),
    phase_number: Optional[int] = Form(None),
    week_number: Optional[int] = Form(None),
    session_id: Optional[int] = Form(None),
    title: str = Form(...),
    description: Optional[str] = Form(None),
    resource_type: str = Form("document"),
    is_mandatory: bool = Form(False),
    is_published: bool = Form(True),
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    file_size: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin uploads a learning document, slide, image, archive, or structured text file.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    check_admin_domain_access(admin, domain_id, db)

    if not title or not title.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource title is required.")

    _validate_resource_session_association(db, domain_id, session_id)

    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("curriculum_resource")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Curriculum resource object not found in storage.")
        resolved_name = file_name or Path(storage_key).name
        file_info = {
            "stored_path": storage_key,
            "original_name": resolved_name,
            "size_bytes": file_size or 0,
            "mime_type": "application/octet-stream",
        }
    else:
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in ALLOWED_CURRICULUM_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file format '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_CURRICULUM_EXTENSIONS))}",
            )

        try:
            file_info = await save_upload(
                file,
                subfolder=f"curriculum_domain_{domain_id}",
                max_bytes=MAX_RESOURCE_FILE_SIZE,
                category="curriculum_resource",
            )
        except ValueError as ve:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

    try:
        rtype = ResourceType(resource_type)
    except ValueError:
        rtype = ResourceType.document

    mime = file_info.get("mime_type") or (file.content_type if file else None) or mimetypes.guess_type(file_info["original_name"])[0] or "application/octet-stream"

    res = CurriculumResource(
        domain_id=domain_id,
        phase_number=phase_number,
        week_number=week_number,
        session_id=session_id,
        title=title.strip(),
        description=(description or "").strip() or None,
        resource_type=rtype,
        file_url=file_info["stored_path"],
        file_name=file_info["original_name"],
        file_type=mime[:150],
        file_size_bytes=file_info["size_bytes"],
        uploaded_by=admin.id,
        is_mandatory=is_mandatory,
        is_published=is_published,
    )
    db.add(res)
    db.flush()
    log_audit(
        db,
        actor_id=admin.id,
        action="UPLOAD_RESOURCE",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={
            "title": res.title,
            "file_name": res.file_name,
            "size_bytes": res.file_size_bytes,
            "domain_id": res.domain_id,
            "phase_number": res.phase_number,
            "week_number": res.week_number,
            "session_id": res.session_id,
            "is_published": res.is_published,
        },
    )
    db.commit()
    db.refresh(res)

    return {
        "message": "Resource file uploaded successfully.",
        "resource_id": res.id,
        "resource": _serialize_curriculum_resource(res),
    }


@router.get("/resources/{resource_id}/download")
def download_resource(
    resource_id: int,
    download: bool = Query(False),
    ticket: Optional[str] = Query(None),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_curriculum_res_bearer),
    db: Session = Depends(get_db),
):
    """Secure in-app preview (inline) or download (attachment) of a curriculum resource file."""
    current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="curriculum_resource",
        resource_id=resource_id,
        db=db,
    )
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res or not res.file_url:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource file not found.")

    # Role & domain authorization check
    if current_user.is_admin:
        require_domain_admin_access(current_user, res.domain_id, db)
    elif current_user.role == UserRole.student:
        if not res.is_published or res.is_archived:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Resource is not published.")
        has_membership = db.query(DomainMembership).filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.domain_id == res.domain_id,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        if not has_membership:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must be an active student of this domain to access this resource.",
            )
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")

    filename = res.file_name or Path(res.file_url).name
    ext = os.path.splitext(filename)[1].lower()
    if ext == ".txt":
        media_type = "text/plain; charset=utf-8"
    elif ext == ".md":
        media_type = "text/markdown; charset=utf-8"
    elif ext == ".csv":
        media_type = "text/csv; charset=utf-8"
    elif ext == ".json":
        media_type = "application/json; charset=utf-8"
    elif ext in (".yaml", ".yml"):
        media_type = "text/plain; charset=utf-8"
    elif ext == ".pdf":
        media_type = "application/pdf"
    elif ext == ".docx":
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    elif ext == ".pptx":
        media_type = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    elif ext == ".xlsx":
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        media_type = res.file_type or mimetypes.guess_type(filename)[0] or "application/octet-stream"

    try:
        return get_file_response(
            stored_path=res.file_url,
            filename=filename,
            download=download,
            media_type=media_type,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-cache, no-store, must-revalidate",
            },
        )
    except PermissionError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access to this file path is denied.")
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Physical file not found on disk.")


@router.put("/resources/{resource_id}")
def update_resource(
    resource_id: int,
    res_data: ResourceUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates resource metadata, publication status, or optional learning associations."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    update_dict = res_data.dict(exclude_unset=True)

    target_domain_id = update_dict.get("domain_id", res.domain_id)
    if target_domain_id != res.domain_id:
        check_admin_domain_access(admin, target_domain_id, db)

    target_session_id = update_dict.get("session_id", res.session_id)
    _validate_resource_session_association(db, target_domain_id, target_session_id)

    if "title" in update_dict:
        if not update_dict["title"] or not update_dict["title"].strip():
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource title cannot be empty.")
        update_dict["title"] = update_dict["title"].strip()

    if "description" in update_dict and update_dict["description"] is not None:
        update_dict["description"] = update_dict["description"].strip() or None

    if "external_url" in update_dict and update_dict["external_url"] is not None:
        try:
            update_dict["external_url"] = validate_external_url(update_dict["external_url"])
        except ValueError as ve:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

    if "resource_type" in update_dict and update_dict["resource_type"]:
        try:
            update_dict["resource_type"] = ResourceType(update_dict["resource_type"])
        except ValueError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid resource_type value.")

    for key, value in update_dict.items():
        setattr(res, key, value)

    res.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="UPDATE_RESOURCE",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={
            "domain_id": res.domain_id,
            "fields": sorted(update_dict.keys()),
            "is_published": res.is_published,
        },
    )
    db.commit()
    db.refresh(res)

    return {
        "message": "Resource updated successfully.",
        "resource_id": res.id,
        "resource": _serialize_curriculum_resource(res, _get_resource_task_references(db, res.id)),
    }


@router.post("/resources/{resource_id}/replace-file")
async def replace_curriculum_resource_file(
    resource_id: int,
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    file_size: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Replace the physical file of an existing curriculum resource without changing its ID.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    if not res.file_url:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot replace file on an external link resource.")

    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("curriculum_resource")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Curriculum resource object not found in storage.")
        resolved_name = file_name or Path(storage_key).name
        file_info = {
            "stored_path": storage_key,
            "original_name": resolved_name,
            "size_bytes": file_size or 0,
            "mime_type": "application/octet-stream",
        }
    else:
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in ALLOWED_CURRICULUM_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file format '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_CURRICULUM_EXTENSIONS))}",
            )

        try:
            file_info = await save_upload(
                file,
                subfolder=f"curriculum_domain_{res.domain_id}",
                max_bytes=MAX_RESOURCE_FILE_SIZE,
                category="curriculum_resource",
                resource_id=str(resource_id),
            )
        except ValueError as ve:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

    old_path = res.file_url
    old_name = res.file_name
    task_refs = _get_resource_task_references(db, res.id)

    # Preserve previous file on disk if referenced elsewhere or by active tasks
    preserved_old = False
    if old_path:
        if task_refs or _is_file_referenced_elsewhere(db, old_path, exclude_resource_id=res.id):
            preserved_old = True
        else:
            delete_file(old_path)

    mime = file_info.get("mime_type") or (file.content_type if file else None) or mimetypes.guess_type(file_info["original_name"])[0] or "application/octet-stream"
    res.file_url = file_info["stored_path"]
    res.file_name = file_info["original_name"]
    res.file_type = mime[:150]
    res.file_size_bytes = file_info["size_bytes"]
    res.updated_at = datetime.now(timezone.utc)

    log_audit(
        db,
        actor_id=admin.id,
        action="REPLACE_RESOURCE_FILE",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={
            "domain_id": res.domain_id,
            "previous_file_name": old_name,
            "new_file_name": res.file_name,
            "preserved_previous_file": preserved_old,
        },
    )
    db.commit()
    db.refresh(res)

    return {
        "message": "Resource file replaced successfully.",
        "resource": _serialize_curriculum_resource(res, task_refs),
        "task_warning": (
            f"This resource is linked to {len(task_refs)} active task(s); the prior file version was preserved on disk."
            if task_refs
            else None
        ),
    }


@router.patch("/resources/{resource_id}/archive")
def archive_resource(
    resource_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Safely archive a curriculum resource while preserving historical records and files."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    res.is_archived = True
    res.is_published = False
    res.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="ARCHIVE_RESOURCE",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={"title": res.title, "domain_id": res.domain_id},
    )
    db.commit()
    db.refresh(res)
    return {
        "message": "Resource archived safely.",
        "resource": _serialize_curriculum_resource(res, _get_resource_task_references(db, res.id)),
    }


@router.patch("/resources/{resource_id}/restore")
def restore_resource(
    resource_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Restore an archived curriculum resource as Draft (requires explicit publish)."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    res.is_archived = False
    res.is_published = False
    res.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="RESTORE_RESOURCE",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={"title": res.title, "domain_id": res.domain_id},
    )
    db.commit()
    db.refresh(res)
    return {
        "message": "Resource restored as draft.",
        "resource": _serialize_curriculum_resource(res, _get_resource_task_references(db, res.id)),
    }


@router.delete("/resources/{resource_id}")
def delete_resource(
    resource_id: int,
    permanent: bool = Query(False),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Archive a resource by default; permanently delete ONLY if unused draft with zero references."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    if not permanent:
        res.is_archived = True
        res.is_published = False
        res.updated_at = datetime.now(timezone.utc)
        log_audit(
            db,
            actor_id=admin.id,
            action="ARCHIVE_RESOURCE",
            entity_type="curriculum_resource",
            entity_id=res.id,
            details={"title": res.title, "domain_id": res.domain_id},
        )
        db.commit()
        return {"message": "Resource archived successfully."}

    # Permanent delete strictly requires unpublished draft/archived state AND zero references
    task_refs = _get_resource_task_references(db, res.id)
    if task_refs:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot permanently delete a resource linked to active tasks. Archive it instead.",
        )
    if res.is_published:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Published resources cannot be permanently deleted. Unpublish or archive it instead.",
        )

    old_path = res.file_url
    title = res.title
    domain_id = res.domain_id

    if old_path and not _is_file_referenced_elsewhere(db, old_path, exclude_resource_id=res.id):
        delete_file(old_path)

    log_audit(
        db,
        actor_id=admin.id,
        action="DELETE_RESOURCE_PERMANENT",
        entity_type="curriculum_resource",
        entity_id=res.id,
        details={"title": title, "domain_id": domain_id},
    )
    db.delete(res)
    db.commit()
    return {"message": "Unused draft resource permanently deleted."}


# ---------------------------------------------------------------------------
# Project & Milestone Endpoints
# ---------------------------------------------------------------------------

def _serialize_project(proj: CurriculumProject, db: Session, current_user: User) -> dict:
    """Serialize a CurriculumProject with milestones, submission counts, and optional student submission."""
    my_submission = None
    if current_user.role == UserRole.student:
        sub = db.query(ProjectSubmission).filter(
            ProjectSubmission.project_id == proj.id,
            ProjectSubmission.student_id == current_user.id,
        ).first()
        if sub:
            my_submission = {
                "id": sub.id,
                "status": sub.status.value,
                "version": sub.version,
                "score": sub.score,
                "feedback": sub.feedback,
                "repo_url": sub.repo_url,
                "live_url": sub.live_url,
                "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
            }

    submissions_count = db.query(ProjectSubmission).filter(
        ProjectSubmission.project_id == proj.id
    ).count()
    pending_reviews_count = db.query(ProjectSubmission).filter(
        ProjectSubmission.project_id == proj.id,
        ProjectSubmission.status.in_([ProjectStatus.submitted, ProjectStatus.under_review]),
    ).count()

    sorted_milestones = sorted(
        proj.milestones or [],
        key=lambda m: (m.milestone_number or 0, m.id or 0),
    )
    milestones = [
        {
            "id": m.id,
            "project_id": m.project_id,
            "milestone_number": m.milestone_number,
            "title": m.title,
            "instructions": m.instructions,
            "deliverables": m.deliverables,
            "due_date": m.due_date.isoformat() if m.due_date else None,
            "is_mandatory": m.is_mandatory,
        }
        for m in sorted_milestones
    ]

    dom = proj.domain
    return {
        "id": proj.id,
        "domain_id": proj.domain_id,
        "domain_name": dom.name if dom else None,
        "domain_code": dom.code if dom else None,
        "phase_id": proj.phase_id,
        "phase_number": proj.phase_number,
        "week_number": proj.week_number,
        "title": proj.title,
        "problem_statement": proj.problem_statement,
        "learning_objectives": proj.learning_objectives,
        "difficulty": proj.difficulty,
        "is_team_based": proj.is_team_based,
        "required_technologies": proj.required_technologies or [],
        "instructions": proj.instructions,
        "deliverable_format": proj.deliverable_format,
        "repo_url_required": proj.repo_url_required,
        "deploy_url_required": proj.deploy_url_required,
        "evaluation_rubric": proj.evaluation_rubric or {},
        "deadline": proj.deadline.isoformat() if proj.deadline else None,
        "associated_badge_id": proj.associated_badge_id,
        "badge_name": proj.associated_badge.title if proj.associated_badge else None,
        "badge_icon": proj.associated_badge.badge_icon if proj.associated_badge else None,
        "is_published": proj.is_published,
        "is_archived": bool(proj.is_archived),
        "order_index": proj.order_index,
        "milestones": milestones,
        "submissions_count": submissions_count,
        "pending_reviews_count": pending_reviews_count,
        "can_delete": submissions_count == 0,
        "my_submission": my_submission,
        "created_at": proj.created_at.isoformat() if proj.created_at else None,
        "updated_at": proj.updated_at.isoformat() if proj.updated_at else None,
    }


@router.get("/projects")
def list_projects(
    domain_id: Optional[int] = Query(None),
    phase_number: Optional[int] = Query(None),
    include_archived: bool = Query(False),
    archived_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List projects across authorized domains (or a specific domain) with strict 4-role domain isolation."""
    query = db.query(CurriculumProject)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        if domain_id is not None:
            if domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
            query = query.filter(CurriculumProject.domain_id == domain_id)
        else:
            if not enrolled_ids:
                return []
            query = query.filter(CurriculumProject.domain_id.in_(enrolled_ids))
        query = query.filter(CurriculumProject.is_published == True, CurriculumProject.is_archived == False)
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(CurriculumProject.domain_id == domain_id)
        elif auth_ids is not None:
            if not auth_ids:
                return []
            query = query.filter(CurriculumProject.domain_id.in_(auth_ids))

        if archived_only:
            query = query.filter(CurriculumProject.is_archived == True)
        elif not include_archived:
            query = query.filter(CurriculumProject.is_archived == False)

    if phase_number is not None:
        query = query.filter(CurriculumProject.phase_number == phase_number)

    projects = query.order_by(
        CurriculumProject.domain_id,
        CurriculumProject.phase_number,
        CurriculumProject.order_index,
        CurriculumProject.id.desc(),
    ).all()

    return [_serialize_project(proj, db, current_user) for proj in projects]


@router.get("/projects/{project_id}")
def get_project_detail(
    project_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Retrieve a single capstone/milestone project with strict RBAC isolation."""
    proj = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    if current_user.role == UserRole.student:
        if proj.domain_id not in get_student_enrolled_domain_ids(current_user, db) or not proj.is_published or proj.is_archived:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to view this project.")
    else:
        check_admin_domain_access(current_user, proj.domain_id, db)

    return _serialize_project(proj, db, current_user)


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(
    proj_data: ProjectCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin creates a practical capstone or milestone project directly."""
    check_admin_domain_access(admin, proj_data.domain_id, db)

    clean_title = (proj_data.title or "").strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Project title is required.")

    if proj_data.phase_number is None or proj_data.phase_number < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Curriculum Phase number is required for capstone projects.")
    if proj_data.week_number is None or proj_data.week_number < 1:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Curriculum Week number is required for capstone projects.")

    phase = db.query(CurriculumPhase).filter(
        CurriculumPhase.domain_id == proj_data.domain_id,
        CurriculumPhase.phase_number == proj_data.phase_number,
    ).first()

    project = CurriculumProject(
        domain_id=proj_data.domain_id,
        phase_id=phase.id if phase else None,
        phase_number=proj_data.phase_number,
        week_number=proj_data.week_number,
        title=clean_title,
        problem_statement=proj_data.problem_statement,
        learning_objectives=proj_data.learning_objectives,
        difficulty=proj_data.difficulty or "intermediate",
        is_team_based=proj_data.is_team_based or False,
        required_technologies=proj_data.required_technologies or [],
        instructions=proj_data.instructions,
        deliverable_format=proj_data.deliverable_format or "repo_and_live_url",
        repo_url_required=proj_data.repo_url_required if proj_data.repo_url_required is not None else True,
        deploy_url_required=proj_data.deploy_url_required if proj_data.deploy_url_required is not None else True,
        evaluation_rubric=proj_data.evaluation_rubric or {},
        deadline=proj_data.deadline,
        associated_badge_id=proj_data.associated_badge_id,
        is_published=proj_data.is_published if proj_data.is_published is not None else False,
        order_index=proj_data.order_index or 0,
    )
    db.add(project)
    db.flush()
    log_audit(
        db,
        actor_id=admin.id,
        action="CREATE_PROJECT",
        entity_type="curriculum_project",
        entity_id=project.id,
        details={"title": project.title, "domain_id": project.domain_id, "phase_number": project.phase_number, "is_published": project.is_published},
    )
    db.commit()
    db.refresh(project)

    return {"message": "Project created successfully.", "project_id": project.id, "project": _serialize_project(project, db, admin)}


@router.put("/projects/{project_id}")
def update_project(
    project_id: int,
    proj_data: ProjectUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates project configuration without resetting existing milestones or student submissions."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    update_dict = proj_data.dict(exclude_unset=True)
    if "title" in update_dict and update_dict["title"] is not None:
        clean_title = update_dict["title"].strip()
        if not clean_title:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Project title cannot be empty.")
        update_dict["title"] = clean_title

    if "phase_number" in update_dict and update_dict["phase_number"] is not None:
        if update_dict["phase_number"] < 1:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Curriculum Phase number must be >= 1.")
        phase = db.query(CurriculumPhase).filter(
            CurriculumPhase.domain_id == project.domain_id,
            CurriculumPhase.phase_number == update_dict["phase_number"],
        ).first()
        project.phase_id = phase.id if phase else None

    if "week_number" in update_dict and update_dict["week_number"] is not None:
        if update_dict["week_number"] < 1:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Curriculum Week number must be >= 1.")

    for key, value in update_dict.items():
        setattr(project, key, value)

    project.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="UPDATE_PROJECT",
        entity_type="curriculum_project",
        entity_id=project.id,
        details={"title": project.title, "domain_id": project.domain_id, "is_published": project.is_published},
    )
    db.commit()
    db.refresh(project)

    return {"message": "Project updated successfully.", "project_id": project.id, "project": _serialize_project(project, db, admin)}


@router.post("/projects/{project_id}/restore")
def restore_project(
    project_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin restores an archived project as Draft while preserving all milestones and submissions."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    check_admin_domain_access(admin, project.domain_id, db)

    if not project.is_archived:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Project is already active.")

    project.is_archived = False
    project.is_published = False
    project.updated_at = datetime.now(timezone.utc)
    log_audit(
        db,
        actor_id=admin.id,
        action="RESTORE_PROJECT",
        entity_type="curriculum_project",
        entity_id=project.id,
        details={"title": project.title, "domain_id": project.domain_id},
    )
    db.commit()
    db.refresh(project)
    return {"message": "Project restored as draft.", "project_id": project.id, "project": _serialize_project(project, db, admin)}


@router.delete("/projects/{project_id}")
def delete_project(
    project_id: int,
    permanent: bool = Query(False),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Archive a project by default, or permanently delete ONLY when it has zero student submissions."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    if not permanent:
        project.is_archived = True
        project.is_published = False
        project.updated_at = datetime.now(timezone.utc)
        log_audit(
            db,
            actor_id=admin.id,
            action="ARCHIVE_PROJECT",
            entity_type="curriculum_project",
            entity_id=project.id,
            details={"title": project.title, "domain_id": project.domain_id},
        )
        db.commit()
        return {"message": "Project archived safely (historical submissions and milestones preserved)."}

    submissions_count = db.query(ProjectSubmission).filter(
        ProjectSubmission.project_id == project.id
    ).count()
    if submissions_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot permanently delete a project with student submissions. Archive it instead to preserve student history.",
        )

    title_copy = project.title
    domain_id_copy = project.domain_id
    log_audit(
        db,
        actor_id=admin.id,
        action="DELETE_PROJECT_PERMANENT",
        entity_type="curriculum_project",
        entity_id=project.id,
        details={"title": title_copy, "domain_id": domain_id_copy},
    )
    db.delete(project)
    db.commit()
    return {"message": "Project permanently deleted."}


@router.post("/projects/{project_id}/milestones", status_code=status.HTTP_201_CREATED)
def add_project_milestone(
    project_id: int,
    milestone_data: MilestoneCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin adds a milestone checkpoint to a project."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    clean_title = (milestone_data.title or "").strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Milestone title is required.")

    milestone = ProjectMilestone(
        project_id=project.id,
        milestone_number=milestone_data.milestone_number,
        title=clean_title,
        instructions=milestone_data.instructions,
        deliverables=milestone_data.deliverables,
        due_date=milestone_data.due_date,
        is_mandatory=milestone_data.is_mandatory if milestone_data.is_mandatory is not None else True,
    )
    db.add(milestone)
    db.flush()
    log_audit(
        db,
        actor_id=admin.id,
        action="ADD_PROJECT_MILESTONE",
        entity_type="project_milestone",
        entity_id=milestone.id,
        details={"project_id": project.id, "title": milestone.title, "milestone_number": milestone.milestone_number},
    )
    db.commit()
    db.refresh(milestone)

    return {"message": "Milestone added successfully.", "milestone_id": milestone.id}


@router.put("/milestones/{milestone_id}")
def update_project_milestone(
    milestone_id: int,
    milestone_data: MilestoneUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin edits an existing project milestone checkpoint."""
    milestone = db.query(ProjectMilestone).filter(ProjectMilestone.id == milestone_id).first()
    if not milestone:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")

    project = milestone.project
    check_admin_domain_access(admin, project.domain_id, db)

    update_dict = milestone_data.dict(exclude_unset=True)
    if "title" in update_dict and update_dict["title"] is not None:
        clean_title = update_dict["title"].strip()
        if not clean_title:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Milestone title cannot be empty.")
        update_dict["title"] = clean_title

    for key, value in update_dict.items():
        setattr(milestone, key, value)

    log_audit(
        db,
        actor_id=admin.id,
        action="UPDATE_PROJECT_MILESTONE",
        entity_type="project_milestone",
        entity_id=milestone.id,
        details={"project_id": project.id, "title": milestone.title},
    )
    db.commit()
    db.refresh(milestone)
    return {"message": "Milestone updated successfully.", "milestone_id": milestone.id}


@router.delete("/milestones/{milestone_id}")
def delete_project_milestone(
    milestone_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin removes a milestone checkpoint from a project."""
    milestone = db.query(ProjectMilestone).filter(ProjectMilestone.id == milestone_id).first()
    if not milestone:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found.")

    project = milestone.project
    check_admin_domain_access(admin, project.domain_id, db)

    title_copy = milestone.title
    proj_id_copy = project.id
    db.delete(milestone)
    log_audit(
        db,
        actor_id=admin.id,
        action="DELETE_PROJECT_MILESTONE",
        entity_type="project_milestone",
        entity_id=milestone_id,
        details={"project_id": proj_id_copy, "title": title_copy},
    )
    db.commit()
    return {"message": "Milestone deleted successfully."}


@router.get("/projects/{project_id}/submissions")
def list_project_submissions_admin(
    project_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Authorized Admin lists student submissions for a project to inspect and evaluate deliverables."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    subs = (
        db.query(ProjectSubmission)
        .filter(ProjectSubmission.project_id == project.id)
        .order_by(ProjectSubmission.submitted_at.desc())
        .all()
    )

    items = []
    for sub in subs:
        stu = sub.student
        sp = stu.student_profile if stu else None
        rev = sub.reviewer
        items.append({
            "id": sub.id,
            "project_id": sub.project_id,
            "student_id": sub.student_id,
            "student_name": sp.full_name if sp else (stu.full_name if stu and stu.full_name else (stu.email.split("@")[0] if stu else "Student")),
            "student_email": stu.email if stu else None,
            "student_reg_id": sp.student_id if sp else None,
            "student_avatar_url": stu.avatar_url if stu else None,
            "repo_url": sub.repo_url,
            "live_url": sub.live_url,
            "deliverable_text": sub.deliverable_text,
            "status": sub.status.value,
            "version": sub.version,
            "score": sub.score,
            "feedback": sub.feedback,
            "reviewer_name": rev.display_name if rev else None,
            "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
            "reviewed_at": sub.reviewed_at.isoformat() if sub.reviewed_at else None,
        })

    return {"items": items, "total": len(items)}


# ---------------------------------------------------------------------------
# Student Project Submission & Review
# ---------------------------------------------------------------------------

@router.post("/projects/{project_id}/submit")
def submit_project(
    project_id: int,
    submit_data: ProjectSubmit,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student submits or updates project deliverable with strict versioning."""
    if current_user.role != UserRole.student:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can submit project deliverables.")

    project = db.query(CurriculumProject).filter(
        CurriculumProject.id == project_id,
        CurriculumProject.is_published == True,
        CurriculumProject.is_archived == False,
    ).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    # Domain membership check
    has_membership = db.query(DomainMembership).filter(
        DomainMembership.user_id == current_user.id,
        DomainMembership.domain_id == project.domain_id,
        DomainMembership.status == MembershipStatus.active,
    ).first()
    if not has_membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not enrolled in the domain for this project.",
        )

    # Validate required URLs
    if project.repo_url_required and not submit_data.repo_url:
        raise HTTPException(status_code=400, detail="Repository URL is required for this project.")
    if project.deploy_url_required and not submit_data.live_url:
        raise HTTPException(status_code=400, detail="Live deployment URL is required for this project.")

    existing_sub = db.query(ProjectSubmission).filter(
        ProjectSubmission.project_id == project.id,
        ProjectSubmission.student_id == current_user.id,
    ).first()

    if existing_sub:
        # Prevent modification if already approved
        if existing_sub.status == ProjectStatus.approved:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Your project submission has already been approved and cannot be modified.",
            )

        # Increment version on resubmission
        existing_sub.version += 1
        existing_sub.repo_url = submit_data.repo_url or existing_sub.repo_url
        existing_sub.live_url = submit_data.live_url or existing_sub.live_url
        existing_sub.deliverable_text = submit_data.deliverable_text or existing_sub.deliverable_text
        existing_sub.status = ProjectStatus.submitted
        existing_sub.submitted_at = datetime.now(timezone.utc)
        existing_sub.feedback = None  # Clear previous feedback for fresh review
        db.commit()
        db.refresh(existing_sub)

        return {
            "message": f"Project resubmitted successfully as Version {existing_sub.version}.",
            "submission_id": existing_sub.id,
            "version": existing_sub.version,
            "status": existing_sub.status.value,
        }
    else:
        new_sub = ProjectSubmission(
            project_id=project.id,
            student_id=current_user.id,
            domain_id=project.domain_id,
            repo_url=submit_data.repo_url,
            live_url=submit_data.live_url,
            deliverable_text=submit_data.deliverable_text,
            status=ProjectStatus.submitted,
            version=1,
            submitted_at=datetime.now(timezone.utc),
        )
        db.add(new_sub)
        db.commit()
        db.refresh(new_sub)

        return {
            "message": "Project submitted successfully.",
            "submission_id": new_sub.id,
            "version": 1,
            "status": new_sub.status.value,
        }


@router.post("/project-submissions/{submission_id}/review")
def review_project_submission(
    submission_id: int,
    review_data: ProjectReviewAction,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin evaluates and scores a project submission."""
    sub = db.query(ProjectSubmission).filter(ProjectSubmission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found.")

    check_admin_domain_access(admin, sub.domain_id, db)

    try:
        new_status = ProjectStatus(review_data.status)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{review_data.status}'. Must be one of approved, revision_required, rejected.",
        )

    sub.status = new_status
    sub.score = review_data.score
    sub.feedback = review_data.feedback
    sub.reviewer_id = admin.id
    sub.reviewed_at = datetime.now(timezone.utc)

    # If approved, award badge if project has one
    project = sub.project
    if new_status == ProjectStatus.approved and project.associated_badge_id:
        existing_badge = db.query(StudentBadge).filter(
            StudentBadge.user_id == sub.student_id,
            StudentBadge.badge_id == project.associated_badge_id,
        ).first()
        if not existing_badge:
            student_badge = StudentBadge(
                user_id=sub.student_id,
                badge_id=project.associated_badge_id,
                domain_id=sub.domain_id,
                awarded_by=admin.id,
                verification_id=f"BADGE-{uuid.uuid4().hex[:12].upper()}",
                awarded_at=datetime.now(timezone.utc),
            )
            db.add(student_badge)

    log_audit(
        db,
        actor_id=admin.id,
        action="REVIEW_PROJECT_SUBMISSION",
        entity_type="project_submission",
        entity_id=sub.id,
        details={"project_id": sub.project_id, "student_id": sub.student_id, "status": new_status.value, "score": review_data.score},
    )
    db.commit()
    db.refresh(sub)

    return {
        "message": f"Project submission marked as {new_status.value}.",
        "submission_id": sub.id,
        "status": sub.status.value,
        "score": sub.score,
    }


# ---------------------------------------------------------------------------
# Student Dynamic Learning Journey View
# ---------------------------------------------------------------------------

@router.get("/student/journey")
def get_student_journey(
    domain_id: int = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Hierarchical Learning Journey for students:
    Domain → Phases → Weeks → Sessions & Resources & Tasks & Projects.
    """
    # Enforce domain membership / admin scope
    if current_user.role == UserRole.student:
        has_membership = db.query(DomainMembership).filter(
            DomainMembership.user_id == current_user.id,
            DomainMembership.domain_id == domain_id,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        if not has_membership:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not enrolled in this domain.",
            )
    else:
        require_domain_admin_access(current_user, domain_id, db)

    domain = db.query(Domain).filter(Domain.id == domain_id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domain not found.")

    # Fetch published phases
    phases = db.query(CurriculumPhase).filter(
        CurriculumPhase.domain_id == domain_id,
        CurriculumPhase.is_published == True,
        CurriculumPhase.is_archived == False,
    ).order_by(CurriculumPhase.phase_number, CurriculumPhase.order_index).all()

    # Pre-fetch student overrides
    progress_records = {
        rec.phase_number: rec
        for rec in db.query(StudentPhaseProgress).filter(
            StudentPhaseProgress.student_id == current_user.id,
            StudentPhaseProgress.domain_id == domain_id,
        ).all()
    }

    # Fetch published, non-archived tasks in this domain and enforce assignment isolation for students
    raw_tasks = db.query(Task).filter(
        Task.domain_id == domain_id,
        Task.is_published == True,
        Task.is_archived == False,
    ).all()
    tasks = (
        [t for t in raw_tasks if verify_student_task_access(db, current_user, t)]
        if current_user.role == UserRole.student
        else raw_tasks
    )

    # Fetch student's submissions for tasks
    student_task_subs = {}
    if current_user.role == UserRole.student:
        subs = db.query(Submission).filter(
            Submission.submitted_by == current_user.id
        ).order_by(desc(Submission.version)).all()
        for s in subs:
            if s.task_id not in student_task_subs:
                student_task_subs[s.task_id] = s

    # Pre-index tasks by (phase_number, week_number)
    tasks_by_pw: Dict[tuple, List[Task]] = {}
    for t in tasks:
        key = (t.phase_number, t.week_number)
        tasks_by_pw.setdefault(key, []).append(t)

    # Fetch published, non-archived sessions
    sessions = db.query(LearningSession).filter(
        LearningSession.domain_id == domain_id,
        LearningSession.is_published == True,
        LearningSession.is_archived == False,
    ).order_by(LearningSession.session_number).all()

    sessions_by_pw: Dict[tuple, List[LearningSession]] = {}
    for s in sessions:
        key = (s.phase_number, s.week_number)
        sessions_by_pw.setdefault(key, []).append(s)

    # Fetch resources
    resources = db.query(CurriculumResource).filter(
        CurriculumResource.domain_id == domain_id,
        CurriculumResource.is_published == True,
        CurriculumResource.is_archived == False,
    ).order_by(CurriculumResource.order_index).all()

    resources_by_pw: Dict[tuple, List[CurriculumResource]] = {}
    for r in resources:
        key = (r.phase_number, r.week_number)
        resources_by_pw.setdefault(key, []).append(r)

    # Fetch projects
    projects = db.query(CurriculumProject).filter(
        CurriculumProject.domain_id == domain_id,
        CurriculumProject.is_published == True,
        CurriculumProject.is_archived == False,
    ).order_by(CurriculumProject.order_index).all()

    projects_by_phase: Dict[int, List[CurriculumProject]] = {}
    for p in projects:
        projects_by_phase.setdefault(p.phase_number, []).append(p)

    # Fetch the logged-in student's earned Phase/Week star awards in this domain (read-only)
    student_phase_stars: Dict[int, StudentStarAward] = {}
    student_week_stars: Dict[tuple, StudentStarAward] = {}
    if current_user.role == UserRole.student:
        my_star_rows = db.query(StudentStarAward).filter(
            StudentStarAward.student_id == current_user.id,
            StudentStarAward.domain_id == domain_id,
        ).all()
        for sa in my_star_rows:
            if sa.target_type == "phase":
                student_phase_stars[sa.phase_number] = sa
            elif sa.target_type == "week" and sa.week_number is not None:
                student_week_stars[(sa.phase_number, sa.week_number)] = sa

    # Build response hierarchy
    phase_list = []
    previous_phase_completed = True

    for p in phases:
        # Unlock logic: Phase 1 unlocked by default; otherwise override or prior completion
        override = progress_records.get(p.phase_number)
        is_unlocked = (
            p.phase_number == 1
            or (override and override.is_unlocked)
            or previous_phase_completed
        )

        weeks = db.query(CurriculumWeek).filter(
            CurriculumWeek.domain_id == domain_id,
            CurriculumWeek.phase_number == p.phase_number,
            CurriculumWeek.is_published == True,
            CurriculumWeek.is_archived == False,
        ).order_by(CurriculumWeek.week_number, CurriculumWeek.order_index).all()

        week_list = []
        phase_total_tasks = 0
        phase_completed_tasks = 0

        for w in weeks:
            pw_key = (p.phase_number, w.week_number)
            w_sessions = sessions_by_pw.get(pw_key, [])
            w_resources = resources_by_pw.get(pw_key, [])
            w_tasks = tasks_by_pw.get(pw_key, [])

            # Index published session resources by resource_id for task linking
            published_session_resources_map = {}
            session_items = []
            for s in w_sessions:
                pub_s_res = []
                for sr in (s.resources or []):
                    if not isinstance(sr, dict):
                        continue
                    if current_user.role == UserRole.student and (
                        sr.get("is_archived", False) or sr.get("status") == "draft" or sr.get("is_published") is False
                    ):
                        continue
                    pub_s_res.append(sr)
                    if sr.get("id"):
                        published_session_resources_map[sr.get("id")] = (s, sr)

                session_items.append({
                    "id": s.id,
                    "title": s.title,
                    "description": s.description,
                    "objectives": s.objectives,
                    "session_number": s.session_number,
                    "scheduled_at": s.scheduled_at.isoformat() if s.scheduled_at else None,
                    "date": s.scheduled_at.strftime("%Y-%m-%d") if s.scheduled_at else None,
                    "start_time": s.scheduled_at.strftime("%I:%M %p") if s.scheduled_at else None,
                    "end_time": None,
                    "instructor_name": s.instructor_name or "Domain Instructor",
                    "meeting_link": s.meeting_link,
                    "recording_url": None,
                    "agenda": s.agenda,
                    "practical_activities": s.practical_activities,
                    "resources": pub_s_res,
                })

            task_items = []
            for t in w_tasks:
                phase_total_tasks += 1
                sub = student_task_subs.get(t.id)
                latest_review = sub.reviews[-1] if sub and sub.reviews else None

                is_task_done = latest_review and latest_review.decision.value == "approved"
                if is_task_done:
                    phase_completed_tasks += 1

                rel_res_obj = None
                if t.related_resource_id and t.related_resource_id in published_session_resources_map:
                    rel_sess, rel_sr = published_session_resources_map[t.related_resource_id]
                    rel_res_obj = {
                        "id": rel_sr.get("id"),
                        "session_id": rel_sess.id,
                        "title": rel_sr.get("title") or rel_sr.get("filename") or "Reference Document",
                        "filename": rel_sr.get("filename") or rel_sr.get("original_name"),
                        "file_size": rel_sr.get("file_size"),
                        "type": rel_sr.get("type", "document"),
                        "url": rel_sr.get("url"),
                    }

                task_items.append({
                    "id": t.id,
                    "title": t.title,
                    "description": t.description,
                    "priority": t.priority.value if hasattr(t.priority, "value") else str(t.priority),
                    "deadline": t.deadline.isoformat() if t.deadline else None,
                    "is_mandatory": t.is_mandatory,
                    "submission_format": t.submission_format,
                    "learning_objectives": t.learning_objectives,
                    "tools_required": t.tools_required,
                    "expected_outcome": t.expected_outcome,
                    "checklist": t.checklist or [],
                    "session_id": t.session_id,
                    "related_resource_id": t.related_resource_id,
                    "related_resource": rel_res_obj,
                    "my_submission": {
                        "id": sub.id,
                        "version": sub.version,
                        "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
                        "status": latest_review.decision.value if latest_review else "submitted",
                        "feedback": latest_review.feedback if latest_review else None,
                        "is_approved": is_task_done,
                    } if sub else None,
                })

            resource_items = [
                {
                    "id": r.id,
                    "title": r.title,
                    "description": r.description,
                    "resource_type": r.resource_type.value if hasattr(r.resource_type, "value") else str(r.resource_type),
                    "file_name": r.file_name,
                    "file_type": r.file_type,
                    "file_size_bytes": r.file_size_bytes,
                    "preview_url": f"/api/v1/curriculum/resources/{r.id}/download" if r.file_url else None,
                    "download_url": f"/api/v1/curriculum/resources/{r.id}/download?download=true" if r.file_url else None,
                    "external_url": r.external_url,
                    "is_mandatory": r.is_mandatory,
                    "source": "curriculum",
                }
                for r in w_resources
            ]

            # Aggregate published session documents & links into week resources
            for sess_item in session_items:
                for idx, sr in enumerate(sess_item["resources"]):
                    is_doc = (
                        sr.get("type") == "document"
                        or bool(sr.get("stored_path"))
                        or bool(sr.get("filename"))
                    )
                    ext_url = sr.get("url") or sr.get("external_url")
                    sr_id = sr.get("id") or f"sess_{sess_item['id']}_res_{idx}"
                    resource_items.append({
                        "id": sr_id,
                        "session_id": sess_item["id"],
                        "session_title": sess_item["title"],
                        "session_number": sess_item["session_number"],
                        "title": sr.get("title") or sr.get("filename") or "Learning Resource",
                        "description": sr.get("description") or "",
                        "resource_type": "document" if is_doc else "link",
                        "file_name": sr.get("filename") or sr.get("original_name"),
                        "file_type": sr.get("file_extension") or sr.get("mime_type"),
                        "file_size_bytes": sr.get("file_size"),
                        "download_url": f"/api/v1/sessions/{sess_item['id']}/resources/{sr.get('id')}/file?download=true" if (is_doc and sr.get("id")) else None,
                        "preview_url": f"/api/v1/sessions/{sess_item['id']}/resources/{sr.get('id')}/file" if (is_doc and sr.get("id")) else None,
                        "external_url": ext_url if not is_doc else None,
                        "is_mandatory": bool(sr.get("is_mandatory", False)),
                        "source": "session",
                    })

            wk_star = student_week_stars.get((p.phase_number, w.week_number))
            week_list.append({
                "id": w.id,
                "week_number": w.week_number,
                "title": w.title,
                "description": w.description,
                "learning_objectives": w.learning_objectives,
                "expected_outcomes": w.expected_outcomes,
                "completion_criteria": w.completion_criteria or [],
                "star_award_config": {
                    "enabled": bool(w.star_award_enabled),
                    "scale": w.star_award_scale or 5,
                    "criteria": w.star_award_criteria,
                },
                "earned_star_award": {
                    "id": wk_star.id,
                    "stars": wk_star.stars,
                    "reason": wk_star.reason,
                    "awarded_at": wk_star.awarded_at.isoformat() if wk_star.awarded_at else None,
                    "updated_at": wk_star.updated_at.isoformat() if wk_star.updated_at else None,
                    "awarded_by_name": wk_star.awarded_by_user.display_name if wk_star.awarded_by_user else None,
                    "student_seen_at": wk_star.student_seen_at.isoformat() if wk_star.student_seen_at else None,
                } if wk_star else None,
                "sessions": session_items,
                "resources": resource_items,
                "tasks": task_items,
            })

        # Phase Projects
        p_projects = projects_by_phase.get(p.phase_number, [])
        project_items = []
        phase_projects_approved = 0

        for prj in p_projects:
            sub = None
            if current_user.role == UserRole.student:
                sub = db.query(ProjectSubmission).filter(
                    ProjectSubmission.project_id == prj.id,
                    ProjectSubmission.student_id == current_user.id,
                ).first()

            is_proj_approved = sub and sub.status == ProjectStatus.approved
            if is_proj_approved:
                phase_projects_approved += 1

            project_items.append({
                "id": prj.id,
                "title": prj.title,
                "problem_statement": prj.problem_statement,
                "learning_objectives": prj.learning_objectives,
                "difficulty": prj.difficulty,
                "is_team_based": prj.is_team_based,
                "required_technologies": prj.required_technologies or [],
                "instructions": prj.instructions,
                "deliverable_format": prj.deliverable_format,
                "deadline": prj.deadline.isoformat() if prj.deadline else None,
                "badge_name": prj.associated_badge.title if prj.associated_badge else None,
                "milestones": [
                    {
                        "id": m.id,
                        "milestone_number": m.milestone_number,
                        "title": m.title,
                        "deliverables": m.deliverables,
                        "due_date": m.due_date.isoformat() if m.due_date else None,
                    }
                    for m in prj.milestones
                ],
                "my_submission": {
                    "id": sub.id,
                    "status": sub.status.value,
                    "version": sub.version,
                    "score": sub.score,
                    "feedback": sub.feedback,
                    "repo_url": sub.repo_url,
                    "live_url": sub.live_url,
                    "deliverable_text": sub.deliverable_text,
                    "is_approved": is_proj_approved,
                } if sub else None,
            })

        # Determine phase completion
        is_completed = (
            (override and override.is_completed)
            or (phase_total_tasks > 0 and phase_completed_tasks == phase_total_tasks)
        )
        previous_phase_completed = is_completed

        ph_star = student_phase_stars.get(p.phase_number)
        phase_list.append({
            "id": p.id,
            "phase_number": p.phase_number,
            "title": p.title,
            "description": p.description,
            "learning_objectives": p.learning_objectives,
            "duration_weeks": p.duration_weeks,
            "prerequisites": p.prerequisites,
            "completion_requirements": p.completion_requirements or {},
            "badge_name": p.associated_badge.title if p.associated_badge else None,
            "badge_icon": p.associated_badge.badge_icon if p.associated_badge else None,
            "star_award_config": {
                "enabled": bool(p.star_award_enabled),
                "scale": p.star_award_scale or 5,
                "criteria": p.star_award_criteria,
            },
            "earned_star_award": {
                "id": ph_star.id,
                "stars": ph_star.stars,
                "reason": ph_star.reason,
                "awarded_at": ph_star.awarded_at.isoformat() if ph_star.awarded_at else None,
                "updated_at": ph_star.updated_at.isoformat() if ph_star.updated_at else None,
                "awarded_by_name": ph_star.awarded_by_user.display_name if ph_star.awarded_by_user else None,
                "student_seen_at": ph_star.student_seen_at.isoformat() if ph_star.student_seen_at else None,
            } if ph_star else None,
            "is_unlocked": is_unlocked,
            "is_completed": is_completed,
            "progress_percent": int((phase_completed_tasks / phase_total_tasks) * 100) if phase_total_tasks > 0 else 0,
            "weeks": week_list,
            "projects": project_items,
        })

    # Collect published, non-archived CurriculumResources not placed inside a published week
    # (genuinely standalone resources with phase_number=None or phase-only resources with week_number=None)
    placed_resource_ids = set()
    for ph in phase_list:
        for wk in ph.get("weeks", []):
            for item in wk.get("resources", []):
                if item.get("source") == "curriculum":
                    placed_resource_ids.add(item.get("id"))

    standalone_resources = [
        {
            "id": r.id,
            "title": r.title,
            "description": r.description,
            "resource_type": r.resource_type.value if hasattr(r.resource_type, "value") else str(r.resource_type),
            "file_name": r.file_name,
            "file_type": r.file_type,
            "file_size_bytes": r.file_size_bytes,
            "preview_url": f"/api/v1/curriculum/resources/{r.id}/download" if r.file_url else None,
            "download_url": f"/api/v1/curriculum/resources/{r.id}/download?download=true" if r.file_url else None,
            "external_url": r.external_url,
            "phase_number": r.phase_number,
            "week_number": r.week_number,
            "session_id": r.session_id,
            "session_title": r.session.title if r.session else None,
            "is_mandatory": r.is_mandatory,
            "is_standalone": (r.phase_number is None and r.week_number is None and r.session_id is None),
            "source": "curriculum",
        }
        for r in resources
        if r.id not in placed_resource_ids
    ]

    return {
        "domain_id": domain.id,
        "domain_name": domain.name,
        "domain_code": domain.code,
        "phases": phase_list,
        "standalone_resources": standalone_resources,
    }


# ---------------------------------------------------------------------------
# Admin Manual Unlock Override
# ---------------------------------------------------------------------------

@router.post("/phases/{phase_id}/unlock-override")
def admin_unlock_override(
    phase_id: int,
    req: UnlockOverrideRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin manually unlocks a learning phase for a specific student."""
    check_admin_domain_access(admin, req.domain_id, db)

    record = db.query(StudentPhaseProgress).filter(
        StudentPhaseProgress.student_id == req.student_id,
        StudentPhaseProgress.domain_id == req.domain_id,
        StudentPhaseProgress.phase_number == req.phase_number,
    ).first()

    if not record:
        record = StudentPhaseProgress(
            student_id=req.student_id,
            domain_id=req.domain_id,
            phase_number=req.phase_number,
            is_unlocked=True,
            unlocked_at=datetime.now(timezone.utc),
            unlocked_by=admin.id,
            override_reason=req.override_reason.strip(),
        )
        db.add(record)
    else:
        record.is_unlocked = True
        record.unlocked_at = datetime.now(timezone.utc)
        record.unlocked_by = admin.id
        record.override_reason = req.override_reason.strip()

    db.commit()
    db.refresh(record)

    return {
        "message": f"Phase {req.phase_number} manually unlocked for student.",
        "student_id": req.student_id,
        "phase_number": req.phase_number,
    }


# ---------------------------------------------------------------------------
# Phase & Week Star Awards (Admin-Controlled Recognition, 1-5 Stars)
# Strictly separate from completion tracking, task approval, and badges.
# ---------------------------------------------------------------------------

def _serialize_star_award(award: StudentStarAward) -> dict:
    stu = award.student
    sp = stu.student_profile if stu else None
    dom = award.domain
    awarder = award.awarded_by_user
    updater = award.updated_by_user
    return {
        "id": award.id,
        "student_id": award.student_id,
        "student_name": (
            sp.full_name
            if sp and sp.full_name
            else (stu.full_name if stu and stu.full_name else (stu.email.split("@")[0] if stu else "Student"))
        ),
        "student_email": stu.email if stu else None,
        "student_reg_id": sp.student_id if sp else None,
        "domain_id": award.domain_id,
        "domain_name": dom.name if dom else None,
        "domain_code": dom.code if dom else None,
        "target_type": award.target_type,
        "phase_id": award.phase_id,
        "week_id": award.week_id,
        "phase_number": award.phase_number,
        "week_number": award.week_number,
        "target_title": award.target_title_snapshot,
        "stars": award.stars,
        "reason": award.reason,
        "awarded_by": award.awarded_by,
        "awarded_by_name": awarder.display_name if awarder else None,
        "awarded_at": award.awarded_at.isoformat() if award.awarded_at else None,
        "updated_by": award.updated_by,
        "updated_by_name": updater.display_name if updater else None,
        "updated_at": award.updated_at.isoformat() if award.updated_at else None,
        "student_seen_at": award.student_seen_at.isoformat() if award.student_seen_at else None,
        "is_unseen": award.student_seen_at is None,
    }


@router.get("/star-awards/my")
def list_my_star_awards(
    domain_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Logged-in student retrieves ONLY their own Phase/Week star awards across enrolled domains."""
    if current_user.role != UserRole.student:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is for student accounts only.",
        )

    enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
    if not enrolled_ids:
        return {"items": [], "total_stars": 0, "unseen_count": 0}

    q = db.query(StudentStarAward).filter(
        StudentStarAward.student_id == current_user.id,
        StudentStarAward.domain_id.in_(enrolled_ids),
    )
    if domain_id is not None:
        if domain_id not in enrolled_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
        q = q.filter(StudentStarAward.domain_id == domain_id)

    rows = q.order_by(StudentStarAward.awarded_at.desc(), StudentStarAward.id.desc()).all()
    items = [_serialize_star_award(r) for r in rows]
    total_stars = sum(r.stars for r in rows)
    unseen_count = sum(1 for r in rows if r.student_seen_at is None)
    return {
        "items": items,
        "total_stars": total_stars,
        "unseen_count": unseen_count,
    }


@router.post("/star-awards/{award_id}/mark-seen")
def mark_star_award_seen(
    award_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """Student acknowledges a star award notification without hiding it from achievement history."""
    if current_user.role != UserRole.student:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only students can mark their own achievement notifications as seen.")

    award = db.query(StudentStarAward).filter(StudentStarAward.id == award_id).first()
    if not award:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Star award not found.")
    if award.student_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only access your own achievements.")

    if award.student_seen_at is None:
        award.student_seen_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(award)

    return {"message": "Achievement notification acknowledged.", "award": _serialize_star_award(award)}


@router.get("/star-awards")
def list_star_awards_admin(
    domain_id: Optional[int] = Query(None),
    student_id: Optional[int] = Query(None),
    target_type: Optional[str] = Query(None),
    phase_number: Optional[int] = Query(None),
    week_number: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Authorized Admin lists Phase/Week star awards with strict domain isolation (fail-closed)."""
    auth_ids = get_authorized_domain_ids(admin, db)
    q = db.query(StudentStarAward)

    if domain_id is not None:
        require_domain_admin_access(admin, domain_id, db)
        q = q.filter(StudentStarAward.domain_id == domain_id)
    elif auth_ids is not None:
        if not auth_ids:
            return {"items": [], "total": 0}
        q = q.filter(StudentStarAward.domain_id.in_(auth_ids))

    if student_id is not None:
        q = q.filter(StudentStarAward.student_id == student_id)
    if target_type in ("phase", "week"):
        q = q.filter(StudentStarAward.target_type == target_type)
    if phase_number is not None:
        q = q.filter(StudentStarAward.phase_number == phase_number)
    if week_number is not None:
        q = q.filter(StudentStarAward.week_number == week_number)

    rows = q.order_by(StudentStarAward.awarded_at.desc(), StudentStarAward.id.desc()).all()
    items = [_serialize_star_award(r) for r in rows]
    return {"items": items, "total": len(items)}


@router.post("/star-awards", status_code=status.HTTP_201_CREATED)
def award_stars_to_student(
    req: StarAwardCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin manually awards 1-5 stars to an enrolled student for a Phase or Week.
    Never modifies completion status, task approvals, progress percentages, or badges.
    """
    check_admin_domain_access(admin, req.domain_id, db)

    target_type = (req.target_type or "").strip().lower()
    if target_type not in ("phase", "week"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="target_type must be 'phase' or 'week'.")

    if req.stars < 1 or req.stars > 5:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Stars must be an integer between 1 and 5.")

    student = db.query(User).filter(User.id == req.student_id, User.role == UserRole.student).first()
    if not student:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")

    enrolled = db.query(DomainMembership).filter(
        DomainMembership.user_id == student.id,
        DomainMembership.domain_id == req.domain_id,
        DomainMembership.status == MembershipStatus.active,
    ).first()
    if not enrolled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Student is not actively enrolled in this technical domain.",
        )

    phase_obj = None
    week_obj = None
    if target_type == "phase":
        if req.phase_id is not None:
            phase_obj = db.query(CurriculumPhase).filter(
                CurriculumPhase.id == req.phase_id,
                CurriculumPhase.domain_id == req.domain_id,
                CurriculumPhase.is_archived == False,
            ).first()
        elif req.phase_number is not None:
            phase_obj = db.query(CurriculumPhase).filter(
                CurriculumPhase.domain_id == req.domain_id,
                CurriculumPhase.phase_number == req.phase_number,
                CurriculumPhase.is_archived == False,
            ).first()
        if not phase_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target Phase not found in this domain.")
        resolved_phase_num = phase_obj.phase_number
        resolved_week_num = None
        target_title = f"Phase {phase_obj.phase_number}: {phase_obj.title}"
        max_scale = phase_obj.star_award_scale or 5
    else:
        if req.week_id is not None:
            week_obj = db.query(CurriculumWeek).filter(
                CurriculumWeek.id == req.week_id,
                CurriculumWeek.domain_id == req.domain_id,
                CurriculumWeek.is_archived == False,
            ).first()
        elif req.phase_number is not None and req.week_number is not None:
            week_obj = db.query(CurriculumWeek).filter(
                CurriculumWeek.domain_id == req.domain_id,
                CurriculumWeek.phase_number == req.phase_number,
                CurriculumWeek.week_number == req.week_number,
                CurriculumWeek.is_archived == False,
            ).first()
        if not week_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target Week not found in this domain.")
        resolved_phase_num = week_obj.phase_number
        resolved_week_num = week_obj.week_number
        target_title = f"Phase {week_obj.phase_number} · Week {week_obj.week_number}: {week_obj.title}"
        max_scale = week_obj.star_award_scale or 5

    if req.stars > max_scale:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Stars ({req.stars}) exceed the configured maximum scale ({max_scale}) for this {target_type}.",
        )

    clean_reason = (req.reason or "").strip() or None
    now = datetime.now(timezone.utc)

    # Canonical uniqueness check per (student, domain, target_type, phase_number, week_number)
    existing_q = db.query(StudentStarAward).filter(
        StudentStarAward.student_id == student.id,
        StudentStarAward.domain_id == req.domain_id,
        StudentStarAward.target_type == target_type,
        StudentStarAward.phase_number == resolved_phase_num,
    )
    if target_type == "phase":
        existing_q = existing_q.filter(StudentStarAward.week_number.is_(None))
    else:
        existing_q = existing_q.filter(StudentStarAward.week_number == resolved_week_num)
    existing = existing_q.first()

    if existing:
        prev_stars = existing.stars
        prev_reason = existing.reason
        existing.stars = req.stars
        existing.reason = clean_reason
        existing.target_title_snapshot = target_title
        existing.phase_id = phase_obj.id if phase_obj else (week_obj.phase_id if week_obj else existing.phase_id)
        existing.week_id = week_obj.id if week_obj else None
        existing.updated_by = admin.id
        existing.updated_at = now
        existing.student_seen_at = None  # Notify student of updated star award
        log_audit(
            db,
            actor_id=admin.id,
            action="UPDATE_STAR_AWARD",
            entity_type="student_star_award",
            entity_id=existing.id,
            details={
                "student_id": student.id,
                "domain_id": req.domain_id,
                "target_type": target_type,
                "phase_number": resolved_phase_num,
                "week_number": resolved_week_num,
                "previous_stars": prev_stars,
                "new_stars": req.stars,
                "previous_reason": prev_reason,
                "new_reason": clean_reason,
            },
        )
        db.commit()
        db.refresh(existing)
        return {
            "message": "Existing star award updated with audit trail.",
            "updated": True,
            "award": _serialize_star_award(existing),
        }

    award = StudentStarAward(
        student_id=student.id,
        domain_id=req.domain_id,
        target_type=target_type,
        phase_id=phase_obj.id if phase_obj else (week_obj.phase_id if week_obj else None),
        week_id=week_obj.id if week_obj else None,
        phase_number=resolved_phase_num,
        week_number=resolved_week_num,
        target_title_snapshot=target_title,
        stars=req.stars,
        reason=clean_reason,
        awarded_by=admin.id,
        awarded_at=now,
    )
    db.add(award)
    db.flush()
    log_audit(
        db,
        actor_id=admin.id,
        action="AWARD_STARS",
        entity_type="student_star_award",
        entity_id=award.id,
        details={
            "student_id": student.id,
            "domain_id": req.domain_id,
            "target_type": target_type,
            "phase_number": resolved_phase_num,
            "week_number": resolved_week_num,
            "stars": req.stars,
            "reason": clean_reason,
        },
    )
    db.commit()
    db.refresh(award)
    return {
        "message": f"Awarded {award.stars} star(s) successfully.",
        "updated": False,
        "award": _serialize_star_award(award),
    }


@router.put("/star-awards/{award_id}")
def update_star_award(
    award_id: int,
    req: StarAwardUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Authorized Admin corrects an existing star award while preserving full before/after audit trail."""
    award = db.query(StudentStarAward).filter(StudentStarAward.id == award_id).first()
    if not award:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Star award not found.")

    check_admin_domain_access(admin, award.domain_id, db)

    prev_stars = award.stars
    prev_reason = award.reason

    if req.stars is not None:
        if req.stars < 1 or req.stars > 5:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Stars must be an integer between 1 and 5.")
        # Respect configured target scale if target still exists
        max_scale = 5
        if award.target_type == "phase" and award.phase and award.phase.star_award_scale:
            max_scale = award.phase.star_award_scale
        elif award.target_type == "week" and award.week and award.week.star_award_scale:
            max_scale = award.week.star_award_scale
        if req.stars > max_scale:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Stars ({req.stars}) exceed configured maximum scale ({max_scale}).",
            )
        award.stars = req.stars

    if req.reason is not None:
        award.reason = req.reason.strip() or None

    award.updated_by = admin.id
    award.updated_at = datetime.now(timezone.utc)
    award.student_seen_at = None

    log_audit(
        db,
        actor_id=admin.id,
        action="UPDATE_STAR_AWARD",
        entity_type="student_star_award",
        entity_id=award.id,
        details={
            "student_id": award.student_id,
            "domain_id": award.domain_id,
            "target_type": award.target_type,
            "phase_number": award.phase_number,
            "week_number": award.week_number,
            "previous_stars": prev_stars,
            "new_stars": award.stars,
            "previous_reason": prev_reason,
            "new_reason": award.reason,
        },
    )
    db.commit()
    db.refresh(award)
    return {"message": "Star award updated with audit record.", "award": _serialize_star_award(award)}
