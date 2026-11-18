"""Curriculum router — Dynamic Learning Journey management for phases, weeks, sessions, resources, projects, and progression."""

import os
import uuid
import mimetypes
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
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
)
from app.services.task_progress_service import verify_student_task_access
from app.services.file_service import save_upload, get_file_path, delete_file
from app.config import settings

router = APIRouter(prefix="/curriculum", tags=["Curriculum & Learning Journey"])

ALLOWED_CURRICULUM_EXTENSIONS = {
    ".pdf", ".docx", ".doc", ".pptx", ".ppt",
    ".xlsx", ".xls", ".txt", ".md", ".zip",
    ".png", ".jpg", ".jpeg", ".webp",
}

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
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class WeekUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    learning_objectives: Optional[str] = None
    expected_outcomes: Optional[str] = None
    completion_criteria: Optional[List[str]] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class ResourceLinkCreate(BaseModel):
    domain_id: int
    phase_number: int = 1
    week_number: Optional[int] = None
    session_id: Optional[int] = None
    title: str
    description: Optional[str] = None
    resource_type: str = "link"
    external_url: str
    is_mandatory: Optional[bool] = True
    is_published: Optional[bool] = True
    order_index: Optional[int] = 0


class ResourceUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    resource_type: Optional[str] = None
    external_url: Optional[str] = None
    is_mandatory: Optional[bool] = None
    is_published: Optional[bool] = None
    order_index: Optional[int] = None


class ProjectCreate(BaseModel):
    domain_id: int
    phase_number: int = 1
    week_number: Optional[int] = None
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


# ---------------------------------------------------------------------------
# Phase Endpoints
# ---------------------------------------------------------------------------

@router.get("/phases")
def list_phases(
    domain_id: Optional[int] = Query(None),
    include_unpublished: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List phases with strict role & domain isolation (students never see unpublished phases)."""
    query = db.query(CurriculumPhase).filter(CurriculumPhase.is_archived == False)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        if domain_id is not None:
            if domain_id not in enrolled_ids:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
            query = query.filter(CurriculumPhase.domain_id == domain_id)
        else:
            query = query.filter(CurriculumPhase.domain_id.in_(enrolled_ids)) if enrolled_ids else query.filter(CurriculumPhase.id == -1)
        # Unconditionally enforce published-only for students (ignore include_unpublished)
        query = query.filter(CurriculumPhase.is_published == True)
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(CurriculumPhase.domain_id == domain_id)
        elif auth_ids is not None:
            query = query.filter(CurriculumPhase.domain_id.in_(auth_ids)) if auth_ids else query.filter(CurriculumPhase.id == -1)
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
            "is_published": p.is_published,
            "order_index": p.order_index,
            "weeks_count": weeks_count,
            "sessions_count": sessions_count,
            "projects_count": projects_count,
            "tasks_count": tasks_count,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        })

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
    """Archive a phase."""
    phase = db.query(CurriculumPhase).filter(CurriculumPhase.id == phase_id).first()
    if not phase:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Phase not found.")

    check_admin_domain_access(admin, phase.domain_id, db)

    # Soft archive
    phase.is_archived = True
    phase.is_published = False
    db.commit()

    return {"message": f"Phase {phase.phase_number} archived successfully."}


# ---------------------------------------------------------------------------
# Week Endpoints
# ---------------------------------------------------------------------------

@router.get("/weeks")
def list_weeks(
    domain_id: int = Query(...),
    phase_number: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List weeks within a domain and optional phase with strict domain isolation."""
    if current_user.role == UserRole.student:
        if domain_id not in get_student_enrolled_domain_ids(current_user, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
    else:
        require_domain_admin_access(current_user, domain_id, db)

    query = db.query(CurriculumWeek).filter(
        CurriculumWeek.domain_id == domain_id,
        CurriculumWeek.is_archived == False,
    )
    if phase_number is not None:
        query = query.filter(CurriculumWeek.phase_number == phase_number)

    if current_user.role == UserRole.student:
        query = query.filter(CurriculumWeek.is_published == True)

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
            "is_published": w.is_published,
            "order_index": w.order_index,
            "sessions_count": sessions_count,
            "tasks_count": tasks_count,
            "resources_count": resources_count,
        })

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
    """Archive a week."""
    week = db.query(CurriculumWeek).filter(CurriculumWeek.id == week_id).first()
    if not week:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Week not found.")

    check_admin_domain_access(admin, week.domain_id, db)

    week.is_archived = True
    week.is_published = False
    db.commit()

    return {"message": f"Week {week.week_number} archived successfully."}


# ---------------------------------------------------------------------------
# Resources Endpoints (Documents, Slides, Links, Guides)
# ---------------------------------------------------------------------------

@router.get("/resources")
def list_resources(
    domain_id: int = Query(...),
    phase_number: Optional[int] = Query(None),
    week_number: Optional[int] = Query(None),
    session_id: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List curriculum resources with strict domain isolation."""
    if current_user.role == UserRole.student:
        if domain_id not in get_student_enrolled_domain_ids(current_user, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
    else:
        require_domain_admin_access(current_user, domain_id, db)

    query = db.query(CurriculumResource).filter(
        CurriculumResource.domain_id == domain_id,
        CurriculumResource.is_archived == False,
    )
    if phase_number is not None:
        query = query.filter(CurriculumResource.phase_number == phase_number)
    if week_number is not None:
        query = query.filter(CurriculumResource.week_number == week_number)
    if session_id is not None:
        query = query.filter(CurriculumResource.session_id == session_id)

    if current_user.role == UserRole.student:
        query = query.filter(CurriculumResource.is_published == True)

    resources = query.order_by(CurriculumResource.order_index, CurriculumResource.id).all()

    return [
        {
            "id": r.id,
            "domain_id": r.domain_id,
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
            "is_mandatory": r.is_mandatory,
            "is_published": r.is_published,
            "order_index": r.order_index,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in resources
    ]


@router.post("/resources/link", status_code=status.HTTP_201_CREATED)
def create_link_resource(
    res_data: ResourceLinkCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin adds an external link or guide resource."""
    check_admin_domain_access(admin, res_data.domain_id, db)

    res = CurriculumResource(
        domain_id=res_data.domain_id,
        phase_number=res_data.phase_number,
        week_number=res_data.week_number,
        session_id=res_data.session_id,
        title=res_data.title.strip(),
        description=res_data.description,
        resource_type=ResourceType.link,
        external_url=res_data.external_url.strip(),
        is_mandatory=res_data.is_mandatory if res_data.is_mandatory is not None else True,
        is_published=res_data.is_published if res_data.is_published is not None else True,
        order_index=res_data.order_index or 0,
    )
    db.add(res)
    db.commit()
    db.refresh(res)

    return {"message": "Resource created successfully.", "resource_id": res.id}


@router.post("/resources/upload", status_code=status.HTTP_201_CREATED)
async def upload_document_resource(
    domain_id: int = Form(...),
    phase_number: int = Form(1),
    week_number: Optional[int] = Form(None),
    session_id: Optional[int] = Form(None),
    title: str = Form(...),
    description: Optional[str] = Form(None),
    resource_type: str = Form("document"),  # document, slide, code
    is_mandatory: bool = Form(True),
    is_published: bool = Form(True),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin uploads a document, slide, or code archive resource."""
    check_admin_domain_access(admin, domain_id, db)

    # Validate file extension & size
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_CURRICULUM_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_CURRICULUM_EXTENSIONS))}",
        )

    contents = await file.read()
    if len(contents) > 50 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds maximum allowed size of 50 MB.")

    await file.seek(0)
    file_info = await save_upload(file, subfolder=f"curriculum_domain_{domain_id}")

    try:
        rtype = ResourceType(resource_type)
    except ValueError:
        rtype = ResourceType.document

    res = CurriculumResource(
        domain_id=domain_id,
        phase_number=phase_number,
        week_number=week_number,
        session_id=session_id,
        title=title.strip(),
        description=description,
        resource_type=rtype,
        file_url=file_info["stored_path"],
        file_name=file_info["original_name"],
        file_type=file_info.get("mime_type") or file.content_type or mimetypes.guess_type(file.filename)[0],
        file_size_bytes=file_info.get("size_bytes", len(contents)),
        is_mandatory=is_mandatory,
        is_published=is_published,
    )
    db.add(res)
    db.commit()
    db.refresh(res)

    return {
        "message": "Resource file uploaded successfully.",
        "resource": {
            "id": res.id,
            "title": res.title,
            "file_name": res.file_name,
            "file_size_bytes": res.file_size_bytes,
        }
    }


@router.get("/resources/{resource_id}/download")
def download_resource(
    resource_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    """Secure download/preview of a curriculum resource file."""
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

    try:
        full_path = get_file_path(res.file_url)
    except PermissionError:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access to this file path is denied.")
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Physical file not found on disk.")

    media_type = res.file_type or mimetypes.guess_type(res.file_name or str(full_path))[0] or "application/octet-stream"
    return FileResponse(
        path=str(full_path),
        media_type=media_type,
        filename=res.file_name or os.path.basename(str(full_path)),
    )


@router.put("/resources/{resource_id}")
def update_resource(
    resource_id: int,
    res_data: ResourceUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates resource details."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    update_dict = res_data.dict(exclude_unset=True)
    if "resource_type" in update_dict and update_dict["resource_type"]:
        try:
            update_dict["resource_type"] = ResourceType(update_dict["resource_type"])
        except ValueError:
            pass

    for key, value in update_dict.items():
        setattr(res, key, value)

    res.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(res)

    return {"message": "Resource updated successfully.", "resource_id": res.id}


@router.delete("/resources/{resource_id}")
def delete_resource(
    resource_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin archives or removes a resource."""
    res = db.query(CurriculumResource).filter(CurriculumResource.id == resource_id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")

    check_admin_domain_access(admin, res.domain_id, db)

    res.is_archived = True
    res.is_published = False
    db.commit()

    return {"message": "Resource archived successfully."}


# ---------------------------------------------------------------------------
# Project & Milestone Endpoints
# ---------------------------------------------------------------------------

@router.get("/projects")
def list_projects(
    domain_id: int = Query(...),
    phase_number: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List projects for a domain and optional phase with strict domain isolation."""
    if current_user.role == UserRole.student:
        if domain_id not in get_student_enrolled_domain_ids(current_user, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You are not enrolled in this domain.")
    else:
        require_domain_admin_access(current_user, domain_id, db)

    query = db.query(CurriculumProject).filter(
        CurriculumProject.domain_id == domain_id,
        CurriculumProject.is_archived == False,
    )
    if phase_number is not None:
        query = query.filter(CurriculumProject.phase_number == phase_number)

    if current_user.role == UserRole.student:
        query = query.filter(CurriculumProject.is_published == True)

    projects = query.order_by(CurriculumProject.phase_number, CurriculumProject.order_index).all()

    result = []
    for proj in projects:
        # Check student submission if student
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

        milestones = [
            {
                "id": m.id,
                "milestone_number": m.milestone_number,
                "title": m.title,
                "instructions": m.instructions,
                "deliverables": m.deliverables,
                "due_date": m.due_date.isoformat() if m.due_date else None,
                "is_mandatory": m.is_mandatory,
            }
            for m in proj.milestones
        ]

        result.append({
            "id": proj.id,
            "domain_id": proj.domain_id,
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
            "order_index": proj.order_index,
            "milestones": milestones,
            "submissions_count": submissions_count,
            "my_submission": my_submission,
        })

    return result


@router.post("/projects", status_code=status.HTTP_201_CREATED)
def create_project(
    proj_data: ProjectCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin creates a practical capstone or milestone project."""
    check_admin_domain_access(admin, proj_data.domain_id, db)

    phase = db.query(CurriculumPhase).filter(
        CurriculumPhase.domain_id == proj_data.domain_id,
        CurriculumPhase.phase_number == proj_data.phase_number,
    ).first()

    project = CurriculumProject(
        domain_id=proj_data.domain_id,
        phase_id=phase.id if phase else None,
        phase_number=proj_data.phase_number,
        week_number=proj_data.week_number,
        title=proj_data.title.strip(),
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
        is_published=proj_data.is_published if proj_data.is_published is not None else True,
        order_index=proj_data.order_index or 0,
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    return {"message": "Project created successfully.", "project_id": project.id}


@router.put("/projects/{project_id}")
def update_project(
    project_id: int,
    proj_data: ProjectUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Admin updates project configuration."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    update_dict = proj_data.dict(exclude_unset=True)
    for key, value in update_dict.items():
        setattr(project, key, value)

    project.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(project)

    return {"message": "Project updated successfully.", "project_id": project.id}


@router.delete("/projects/{project_id}")
def delete_project(
    project_id: int,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """Archive a project."""
    project = db.query(CurriculumProject).filter(CurriculumProject.id == project_id).first()
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")

    check_admin_domain_access(admin, project.domain_id, db)

    project.is_archived = True
    project.is_published = False
    db.commit()

    return {"message": "Project archived successfully."}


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

    milestone = ProjectMilestone(
        project_id=project.id,
        milestone_number=milestone_data.milestone_number,
        title=milestone_data.title.strip(),
        instructions=milestone_data.instructions,
        deliverables=milestone_data.deliverables,
        due_date=milestone_data.due_date,
        is_mandatory=milestone_data.is_mandatory if milestone_data.is_mandatory is not None else True,
    )
    db.add(milestone)
    db.commit()
    db.refresh(milestone)

    return {"message": "Milestone added successfully.", "milestone_id": milestone.id}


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
                        sr.get("status") == "draft" or sr.get("is_published") is False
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
                    "download_url": f"/api/v1/curriculum/resources/{r.id}/download" if r.file_url else None,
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

            week_list.append({
                "id": w.id,
                "week_number": w.week_number,
                "title": w.title,
                "description": w.description,
                "learning_objectives": w.learning_objectives,
                "expected_outcomes": w.expected_outcomes,
                "completion_criteria": w.completion_criteria or [],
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
            "is_unlocked": is_unlocked,
            "is_completed": is_completed,
            "progress_percent": int((phase_completed_tasks / phase_total_tasks) * 100) if phase_total_tasks > 0 else 0,
            "weeks": week_list,
            "projects": project_items,
        })

    return {
        "domain_id": domain.id,
        "domain_name": domain.name,
        "domain_code": domain.code,
        "phases": phase_list,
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
