"""Learning Sessions router — Week 1 session scheduling and access."""

import os
import uuid
import mimetypes
from pathlib import Path
from typing import Optional, List, Dict, Any, Union
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from pydantic import BaseModel, HttpUrl

from app.database import get_db
from app.models.learning_session import LearningSession
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.user import User, UserRole, AccountStatus
from app.middleware.auth import (
    require_active,
    require_admin,
    get_current_user_flexible,
    get_authorized_domain_ids,
    require_domain_admin_access,
    resolve_user_from_ticket_or_credentials,
)
from app.services.audit_service import log_audit
from app.services.file_service import (
    save_upload,
    get_file_path,
    delete_file,
    get_file_response,
    is_storage_key,
    ALLOWED_RESOURCE_EXTENSIONS,
    validate_external_url,
)
from app.models.task import Task
from app.models.curriculum import CurriculumPhase, CurriculumResource
from app.config import settings

check_admin_domain_access = require_domain_admin_access

router = APIRouter(prefix="/sessions", tags=["Learning Sessions"])

ALLOWED_DOCUMENT_EXTENSIONS = ALLOWED_RESOURCE_EXTENSIONS
MAX_FILE_SIZE = settings.MAX_RESOURCE_UPLOAD_BYTES


def normalize_objectives(obj: Any) -> Optional[str]:
    """Convert objectives to newline-separated text for DB storage."""
    if obj is None:
        return None
    if isinstance(obj, list):
        return "\n".join(str(item).strip() for item in obj if str(item).strip())
    return str(obj).strip()


def parse_objectives_to_list(obj: Any) -> List[str]:
    """Parse objectives into a clean list of strings for API clients."""
    if not obj:
        return []
    if isinstance(obj, list):
        return [str(item).strip() for item in obj if str(item).strip()]
    return [line.strip() for line in str(obj).splitlines() if line.strip()]


def normalize_resource_dict(r: Any, session: Optional[LearningSession] = None) -> dict:
    """Ensure consistent resource schema for legacy and newly created resources."""
    if not isinstance(r, dict):
        return {}
    res = dict(r)
    if not res.get("id"):
        # Stable unique ID
        res["id"] = f"res_{uuid.uuid4().hex[:12]}"
    if not res.get("type"):
        res["type"] = "document" if res.get("stored_path") else "link"
    if not res.get("status"):
        res["status"] = "published" if res.get("is_published", True) is not False else "draft"
    if "is_published" not in res:
        res["is_published"] = (res.get("status") == "published")
    if "is_mandatory" not in res:
        res["is_mandatory"] = False
    if not res.get("title"):
        res["title"] = res.get("original_name") or res.get("filename") or "Resource"
    if "description" not in res:
        res["description"] = ""

    # Attach parent session and domain context if available
    if session:
        res["session_id"] = session.id
        res["session_title"] = session.title
        res["phase_number"] = session.phase_number
        res["week_number"] = session.week_number
        res["domain_id"] = session.domain_id
        res["domain_name"] = session.domain.name if session.domain else None
        res["parent_type"] = "session"

    # Derive file extension if document
    if res.get("type") == "document" and not res.get("file_extension"):
        fn = res.get("filename") or res.get("original_name") or ""
        res["file_extension"] = os.path.splitext(fn)[1].lower() if fn else ""

    return res


class SessionCreate(BaseModel):
    domain_id: int
    phase_number: Optional[int] = 1
    week_number: Optional[int] = 1
    session_number: int  # 1, 2, ...
    title: str
    description: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    duration_minutes: Optional[int] = None
    agenda: Optional[str] = None
    objectives: Optional[Union[List[str], str]] = None
    practical_activities: Optional[str] = None
    resources: Optional[List[Dict[str, Any]]] = []
    meeting_link: Optional[str] = None
    is_published: bool = True


class SessionUpdate(BaseModel):
    phase_number: Optional[int] = None
    week_number: Optional[int] = None
    session_number: Optional[int] = None
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    duration_minutes: Optional[int] = None
    agenda: Optional[str] = None
    objectives: Optional[Union[List[str], str]] = None
    practical_activities: Optional[str] = None
    resources: Optional[List[Dict[str, Any]]] = None
    meeting_link: Optional[str] = None
    is_published: Optional[bool] = None


class LinkResourceCreate(BaseModel):
    title: str
    url: str
    description: Optional[str] = None
    is_mandatory: bool = False
    status: str = "published"  # "published" or "draft"


class ResourceUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    url: Optional[str] = None
    is_mandatory: Optional[bool] = None
    status: Optional[str] = None  # "published" or "draft"
    is_archived: Optional[bool] = None
    target_session_id: Optional[int] = None


def _get_session_resource_task_refs(db: Session, resource_id: str) -> List[Dict[str, Any]]:
    """Return active tasks referencing this session resource ID."""
    if not resource_id:
        return []
    tasks = (
        db.query(Task)
        .filter(Task.related_resource_id == resource_id, Task.is_archived == False)
        .all()
    )
    return [{"id": t.id, "title": t.title} for t in tasks]


@router.get("/resources")
def list_learning_resources(
    domain_id: Optional[int] = Query(None),
    phase_number: Optional[int] = Query(None),
    session_id: Optional[int] = Query(None),
    resource_type: Optional[str] = Query(None, alias="type"),
    status_filter: Optional[str] = Query(None, alias="status"),
    is_mandatory: Optional[bool] = Query(None),
    include_archived: bool = Query(False),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List all learning documents and links across sessions with domain isolation, archive & task reference awareness."""
    query = db.query(LearningSession).filter(LearningSession.is_archived == False)
    if phase_number is not None:
        query = query.filter(LearningSession.phase_number == phase_number)
    if session_id is not None:
        query = query.filter(LearningSession.id == session_id)

    if current_user.role == UserRole.student:
        enrolled_domain_ids = [
            m.domain_id
            for m in db.query(DomainMembership.domain_id)
            .filter(
                DomainMembership.user_id == current_user.id,
                DomainMembership.status == MembershipStatus.active,
            )
            .all()
        ]
        if domain_id:
            if domain_id not in enrolled_domain_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Domain Isolation: You are not enrolled in this domain.",
                )
            query = query.filter(LearningSession.domain_id == domain_id)
        else:
            query = query.filter(LearningSession.domain_id.in_(enrolled_domain_ids))
        query = query.filter(LearningSession.is_published == True)
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(LearningSession.domain_id == domain_id)
        elif auth_ids is not None:
            query = query.filter(LearningSession.domain_id.in_(auth_ids)) if auth_ids else query.filter(LearningSession.id == -1)

    sessions = query.all()
    all_resources = []
    q_text = search.strip().lower() if search and search.strip() else None

    for s in sessions:
        raw_resources = s.resources or []
        for r in raw_resources:
            normalized = normalize_resource_dict(r, session=s)
            is_arch = bool(normalized.get("is_archived", False))
            normalized["is_archived"] = is_arch
            normalized["source"] = "session"
            normalized["effective_status"] = "archived" if is_arch else ("published" if normalized.get("is_published", True) else "draft")

            if current_user.role == UserRole.student:
                if is_arch or normalized.get("status") != "published" or normalized.get("is_published") is False:
                    continue
            else:
                if status_filter == "archived":
                    if not is_arch:
                        continue
                elif status_filter in ("published", "draft"):
                    if is_arch or normalized.get("effective_status") != status_filter:
                        continue
                elif not include_archived and is_arch:
                    continue

            if resource_type and normalized.get("type") != resource_type:
                continue
            if is_mandatory is not None and normalized.get("is_mandatory") != is_mandatory:
                continue
            if q_text:
                hay = f"{normalized.get('title', '')} {normalized.get('description', '')} {normalized.get('filename', '')} {normalized.get('session_title', '')}".lower()
                if q_text not in hay:
                    continue

            if current_user.is_admin:
                refs = _get_session_resource_task_refs(db, normalized.get("id"))
                normalized["task_references"] = refs
                normalized["can_hard_delete"] = (not normalized.get("is_published", True)) and (len(refs) == 0)

            all_resources.append(normalized)

    return {"items": all_resources, "total": len(all_resources)}


@router.get("")
def list_sessions(
    domain_id: Optional[int] = Query(None),
    phase_number: Optional[int] = Query(None),
    week_number: Optional[int] = Query(None),
    include_archived: bool = Query(False),
    archived_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List learning sessions with strict role & domain isolation."""
    query = db.query(LearningSession)
    if phase_number is not None:
        query = query.filter(LearningSession.phase_number == phase_number)
    if week_number is not None:
        query = query.filter(LearningSession.week_number == week_number)

    active_count = 0
    archived_count = 0

    if current_user.role == UserRole.student:
        enrolled_domain_ids = [
            m.domain_id
            for m in db.query(DomainMembership.domain_id)
            .filter(
                DomainMembership.user_id == current_user.id,
                DomainMembership.status == MembershipStatus.active,
            )
            .all()
        ]
        if domain_id:
            if domain_id not in enrolled_domain_ids:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Domain Isolation: You are not enrolled in this domain.",
                )
            query = query.filter(LearningSession.domain_id == domain_id)
        else:
            query = query.filter(LearningSession.domain_id.in_(enrolled_domain_ids))

        query = query.filter(LearningSession.is_published == True, LearningSession.is_archived == False)
    else:
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(LearningSession.domain_id == domain_id)
        elif auth_ids is not None:
            query = query.filter(LearningSession.domain_id.in_(auth_ids)) if auth_ids else query.filter(LearningSession.id == -1)

        # Compute accurate scoped counts before applying active/archived view filter
        active_count = query.filter(LearningSession.is_archived == False).count()
        archived_count = query.filter(LearningSession.is_archived == True).count()

        if archived_only:
            query = query.filter(LearningSession.is_archived == True)
        elif not include_archived:
            query = query.filter(LearningSession.is_archived == False)

    sessions = query.order_by(
        LearningSession.phase_number.asc(),
        LearningSession.week_number.asc(),
        LearningSession.session_number.asc(),
    ).all()

    # Map (domain_id, phase_number) -> phase title and session_id -> attached CurriculumResource count
    phase_title_map = {
        (p.domain_id, p.phase_number): p.title
        for p in db.query(CurriculumPhase).filter(CurriculumPhase.is_archived == False).all()
    }
    session_ids = [s.id for s in sessions]
    curr_res_counts = {}
    if session_ids:
        cr_q = db.query(CurriculumResource.session_id).filter(
            CurriculumResource.session_id.in_(session_ids),
            CurriculumResource.is_archived == False,
        )
        if current_user.role == UserRole.student:
            cr_q = cr_q.filter(CurriculumResource.is_published == True)
        for (sid_val,) in cr_q.all():
            curr_res_counts[sid_val] = curr_res_counts.get(sid_val, 0) + 1

    items = []
    for s in sessions:
        dom = s.domain
        raw_resources = s.resources or []
        normalized_resources = [normalize_resource_dict(r, session=s) for r in raw_resources]

        # Students MUST NOT see draft, unpublished, or archived resources;
        # Admins see active (non-archived) resources unless include_archived=True
        if current_user.role == UserRole.student:
            visible_resources = [
                r for r in normalized_resources
                if r.get("status") == "published" and r.get("is_published") is not False and not r.get("is_archived", False)
            ]
        elif not include_archived and not archived_only:
            visible_resources = [
                r for r in normalized_resources
                if not r.get("is_archived", False)
            ]
        else:
            visible_resources = [
                r for r in normalized_resources
                if not r.get("is_archived", False)
            ] if archived_only else normalized_resources

        total_attached_resources = len(visible_resources) + curr_res_counts.get(s.id, 0)

        items.append({
            "id": s.id,
            "domain_id": s.domain_id,
            "domain_name": dom.name if dom else None,
            "domain_code": dom.code if dom else None,
            "phase_number": s.phase_number,
            "phase_title": phase_title_map.get((s.domain_id, s.phase_number)),
            "week_number": s.week_number,
            "session_number": s.session_number,
            "title": s.title,
            "description": s.description,
            "scheduled_at": s.scheduled_at.isoformat() if s.scheduled_at else None,
            "duration_minutes": s.duration_minutes,
            "agenda": s.agenda,
            "practical_activities": s.practical_activities,
            "objectives": parse_objectives_to_list(s.objectives),
            "objectives_text": s.objectives or "",
            "resources": visible_resources,
            "resources_count": total_attached_resources,
            "meeting_link": s.meeting_link,
            "is_published": s.is_published,
            "is_archived": bool(s.is_archived),
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "updated_at": s.updated_at.isoformat() if s.updated_at else None,
        })

    if current_user.role == UserRole.student:
        active_count = len(items)

    return {
        "items": items,
        "total": len(items),
        "active_count": active_count,
        "archived_count": archived_count,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_session(
    data: SessionCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin creates a learning session connected to a phase & week."""
    check_admin_domain_access(admin_user, data.domain_id, db)

    if data.session_number < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session number must be at least 1.",
        )

    target_phase = data.phase_number if data.phase_number is not None and data.phase_number >= 1 else 1
    target_week = data.week_number if data.week_number is not None and data.week_number >= 1 else 1

    # Check if an active (non-archived) session already exists for this domain, phase, week and session number
    existing = db.query(LearningSession).filter(
        LearningSession.domain_id == data.domain_id,
        LearningSession.phase_number == target_phase,
        LearningSession.week_number == target_week,
        LearningSession.session_number == data.session_number,
        LearningSession.is_archived == False,
    ).first()

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Session {data.session_number} already exists for Phase {target_phase}, Week {target_week} in this domain.",
        )

    normalized_res = [normalize_resource_dict(r) for r in (data.resources or [])]

    session_obj = LearningSession(
        domain_id=data.domain_id,
        phase_number=target_phase,
        week_number=target_week,
        session_number=data.session_number,
        title=data.title.strip(),
        description=(data.description or "").strip() or None,
        scheduled_at=data.scheduled_at,
        duration_minutes=data.duration_minutes,
        agenda=(data.agenda or "").strip() or None,
        objectives=normalize_objectives(data.objectives),
        practical_activities=(data.practical_activities or "").strip() or None,
        resources=normalized_res,
        meeting_link=(data.meeting_link or "").strip() or None,
        is_published=data.is_published,
    )
    db.add(session_obj)
    db.commit()
    db.refresh(session_obj)

    return {"message": f"Session {data.session_number} created successfully", "id": session_obj.id}


@router.put("/{session_id}")
def update_session(
    session_id: int,
    data: SessionUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin updates a learning session without losing attached resources."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    next_phase = data.phase_number if (data.phase_number is not None and data.phase_number >= 1) else session_obj.phase_number
    next_week = data.week_number if (data.week_number is not None and data.week_number >= 1) else session_obj.week_number
    next_num = data.session_number if data.session_number is not None else session_obj.session_number

    if next_num < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session number must be at least 1.",
        )

    if (next_phase, next_week, next_num) != (session_obj.phase_number, session_obj.week_number, session_obj.session_number):
        conflict = db.query(LearningSession).filter(
            LearningSession.domain_id == session_obj.domain_id,
            LearningSession.phase_number == next_phase,
            LearningSession.week_number == next_week,
            LearningSession.session_number == next_num,
            LearningSession.is_archived == False,
            LearningSession.id != session_id,
        ).first()
        if conflict:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Session {next_num} already exists for Phase {next_phase}, Week {next_week} in this domain.",
            )
        session_obj.phase_number = next_phase
        session_obj.week_number = next_week
        session_obj.session_number = next_num

    if data.title is not None:
        session_obj.title = data.title.strip()
    if data.description is not None:
        session_obj.description = data.description.strip() or None
    if data.scheduled_at is not None:
        session_obj.scheduled_at = data.scheduled_at
    if data.duration_minutes is not None:
        session_obj.duration_minutes = data.duration_minutes if data.duration_minutes > 0 else None
    if data.agenda is not None:
        session_obj.agenda = data.agenda.strip() or None
    if data.objectives is not None:
        session_obj.objectives = normalize_objectives(data.objectives)
    if data.practical_activities is not None:
        session_obj.practical_activities = data.practical_activities.strip() or None
    if data.resources is not None:
        # Reconcile resources preserving all server-side document metadata & stored paths
        existing_res = list(session_obj.resources or [])
        existing_by_id = {r.get("id"): r for r in existing_res if isinstance(r, dict) and r.get("id")}
        existing_by_title = {
            (r.get("title") or "").strip().lower(): r for r in existing_res if isinstance(r, dict)
        }

        merged_resources = []
        reconciled_ids = set()

        for r in data.resources:
            if not isinstance(r, dict):
                continue
            r_id = r.get("id")
            r_title = (r.get("title") or "").strip().lower()

            matched = existing_by_id.get(r_id) or existing_by_title.get(r_title)

            if matched and matched.get("type") == "document":
                # PRESERVE all document file metadata from the server's record!
                doc = dict(matched)
                if r.get("title") and str(r["title"]).strip():
                    doc["title"] = str(r["title"]).strip()
                if "description" in r and r["description"] is not None:
                    doc["description"] = str(r["description"]).strip()
                if "is_mandatory" in r and r["is_mandatory"] is not None:
                    doc["is_mandatory"] = bool(r["is_mandatory"])
                if "status" in r and r["status"] is not None:
                    pub_status = "published" if str(r["status"]).lower() == "published" else "draft"
                    doc["status"] = pub_status
                    doc["is_published"] = (pub_status == "published")
                doc["session_id"] = session_obj.id
                doc["session_title"] = session_obj.title
                doc["phase_number"] = session_obj.phase_number
                doc["domain_id"] = session_obj.domain_id
                merged_resources.append(doc)
                if doc.get("id"):
                    reconciled_ids.add(doc["id"])
            else:
                # Link or new resource
                norm = normalize_resource_dict(r, session=session_obj)
                # Security: client cannot inject or alter stored_path
                if not matched or not matched.get("stored_path"):
                    norm.pop("stored_path", None)
                    if norm.get("type") == "document" and not norm.get("stored_path"):
                        norm["type"] = "link"
                merged_resources.append(norm)
                if norm.get("id"):
                    reconciled_ids.add(norm["id"])

        # Retain any existing document resources or archived historical resources omitted from client payload
        for existing in existing_res:
            if isinstance(existing, dict) and (existing.get("type") == "document" or existing.get("is_archived", False)):
                if existing.get("id") and existing.get("id") not in reconciled_ids:
                    merged_resources.append(existing)

        session_obj.resources = merged_resources
        flag_modified(session_obj, "resources")
    if data.meeting_link is not None:
        session_obj.meeting_link = data.meeting_link
    if data.is_published is not None:
        session_obj.is_published = data.is_published

    db.commit()
    return {"message": "Session updated successfully", "id": session_obj.id}


class SessionRestoreRequest(BaseModel):
    publish: bool = False


@router.post("/{session_id}/restore")
def restore_session(
    session_id: int,
    req: Optional[SessionRestoreRequest] = None,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Authorized Admin restores an archived learning session without losing resources or linked tasks.
    Defaults to Draft (is_published=False) unless publish=True is explicitly requested.
    """
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    if not session_obj.is_archived:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This session is already active and not archived.",
        )

    # Prevent duplicate active session numbers in the same (domain, phase, week)
    conflict = db.query(LearningSession).filter(
        LearningSession.domain_id == session_obj.domain_id,
        LearningSession.phase_number == session_obj.phase_number,
        LearningSession.week_number == session_obj.week_number,
        LearningSession.session_number == session_obj.session_number,
        LearningSession.is_archived == False,
        LearningSession.id != session_id,
    ).first()
    if conflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot restore: Active Session {session_obj.session_number} already exists for "
                f"Phase {session_obj.phase_number}, Week {session_obj.week_number} in this domain."
            ),
        )

    should_publish = bool(req.publish) if req is not None else False
    session_obj.is_archived = False
    session_obj.is_published = should_publish

    active_res_count = sum(
        1 for r in (session_obj.resources or [])
        if isinstance(r, dict) and not r.get("is_archived", False)
    )
    log_audit(
        db,
        actor_id=admin_user.id,
        action="RESTORE_SESSION",
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={
            "title": session_obj.title,
            "domain_id": session_obj.domain_id,
            "restored_as_published": should_publish,
            "preserved_resources_count": active_res_count,
        },
    )
    db.commit()
    db.refresh(session_obj)

    return {
        "message": (
            "Session restored and published."
            if should_publish
            else "Session restored as draft (attached resources preserved)."
        ),
        "id": session_obj.id,
        "is_archived": False,
        "is_published": session_obj.is_published,
        "preserved_resources_count": active_res_count,
    }


@router.delete("/{session_id}")
def delete_session(
    session_id: int,
    permanent: bool = Query(False),
    force_unassign: bool = Query(False),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin archives a session by default, or permanently deletes it if requested."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    if not permanent:
        session_obj.is_archived = True
        session_obj.is_published = False
        log_audit(
            db,
            actor_id=admin_user.id,
            action="ARCHIVE_SESSION",
            entity_type="learning_session",
            entity_id=session_obj.id,
            details={"title": session_obj.title, "domain_id": session_obj.domain_id},
        )
        db.commit()
        return {"message": "Session archived safely (historical resources and linked tasks preserved)."}

    # Permanent delete protection: check linked tasks & tasks referencing this session's resources
    linked_tasks = db.query(Task).filter(Task.session_id == session_id).all()
    if linked_tasks:
        if force_unassign:
            for t in linked_tasks:
                t.session_id = None
        else:
            task_titles = ", ".join(t.title for t in linked_tasks[:3])
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot permanently delete session linked to {len(linked_tasks)} active task(s) ({task_titles}). Reassign or unassign tasks first, or archive the session instead.",
            )

    res_ids = [
        r.get("id") for r in (session_obj.resources or [])
        if isinstance(r, dict) and r.get("id")
    ]
    if res_ids:
        res_linked_tasks = db.query(Task).filter(Task.related_resource_id.in_(res_ids)).all()
        if res_linked_tasks:
            if force_unassign:
                for t in res_linked_tasks:
                    t.related_resource_id = None
            else:
                task_titles = ", ".join(t.title for t in res_linked_tasks[:3])
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot permanently delete session because its resource is linked to task(s) ({task_titles}). Archive it instead.",
                )

    # Preserve standalone curriculum resources by detaching optional session_id FK
    db.query(CurriculumResource).filter(CurriculumResource.session_id == session_id).update(
        {CurriculumResource.session_id: None}, synchronize_session=False
    )

    # Clean up physical files attached to session resources if not referenced elsewhere
    files_deleted_count = 0
    resources = list(session_obj.resources or [])
    for r in resources:
        if isinstance(r, dict):
            stored_path = r.get("stored_path")
            if stored_path:
                other_refs = (
                    db.query(CurriculumResource.id)
                    .filter(CurriculumResource.file_url == stored_path)
                    .first()
                )
                if not other_refs:
                    delete_file(stored_path)
                    files_deleted_count += 1

    title_copy = session_obj.title
    domain_id_copy = session_obj.domain_id
    db.delete(session_obj)
    log_audit(
        db,
        actor_id=admin_user.id,
        action="DELETE_SESSION_PERMANENT",
        entity_type="learning_session",
        entity_id=session_id,
        details={"title": title_copy, "domain_id": domain_id_copy, "files_deleted": files_deleted_count},
    )
    db.commit()
    return {"message": "Session permanently deleted."}


# =========================================================================
# RESOURCE MANAGEMENT ENDPOINTS (DOCUMENTS & LINKS)
# =========================================================================

@router.post("/{session_id}/resources/upload")
async def upload_session_resource(
    session_id: int,
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    file_size: Optional[int] = Form(None),
    title: str = Form(...),
    description: Optional[str] = Form(None),
    is_mandatory: bool = Form(False),
    status_field: str = Form("published", alias="status"),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Upload a learning document (PDF, DOCX, PPTX, etc.) for a session.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("session_resource")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session resource object not found in storage.")
        resolved_name = file_name or Path(storage_key).name
        ext = Path(resolved_name).suffix.lower()
        file_info = {
            "stored_path": storage_key,
            "original_name": resolved_name,
            "size_bytes": file_size or 0,
            "mime_type": mimetypes.guess_type(resolved_name)[0] or "application/octet-stream",
        }
    else:
        # Validate file extension
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported format '{ext}'. Allowed: PDF, DOCX, PPTX, XLSX, TXT, MD, ZIP, PNG, JPG.",
            )

        # Save file to disk or Supabase with strict validation (including 50 MB limit)
        try:
            file_info = await save_upload(
                file,
                subfolder=f"session_{session_id}",
                max_bytes=MAX_FILE_SIZE,
                category="session_resource",
                resource_id=str(session_id),
            )
        except ValueError as ve:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(ve),
            )

    res_id = f"res_{uuid.uuid4().hex[:12]}"
    pub_status = "published" if status_field.lower() == "published" else "draft"
    dom = session_obj.domain

    new_resource = {
        "id": res_id,
        "type": "document",
        "title": title.strip(),
        "description": (description or "").strip(),
        "filename": file_info["original_name"],
        "original_name": file_info["original_name"],
        "file_extension": ext,
        "file_size": file_info["size_bytes"],
        "mime_type": file_info["mime_type"] or (mimetypes.guess_type(file.filename or "")[0] if file else None) or "application/octet-stream",
        "stored_path": file_info["stored_path"],
        "session_id": session_obj.id,
        "session_title": session_obj.title,
        "phase_number": session_obj.phase_number,
        "week_number": session_obj.week_number,
        "domain_id": session_obj.domain_id,
        "domain_name": dom.name if dom else None,
        "parent_type": "session",
        "uploaded_by": admin_user.id,
        "uploader_name": admin_user.display_name,
        "is_mandatory": bool(is_mandatory),
        "status": pub_status,
        "is_published": (pub_status == "published"),
        "is_archived": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    current_res = list(session_obj.resources or [])
    current_res.append(new_resource)
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPLOAD_SESSION_RESOURCE",
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={"resource_id": res_id, "title": new_resource["title"], "domain_id": session_obj.domain_id},
    )
    db.commit()

    return {"message": "Document uploaded successfully", "resource": new_resource}


@router.post("/{session_id}/resources/link")
def add_session_link_resource(
    session_id: int,
    data: LinkResourceCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Add an external web resource URL for a session."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    try:
        safe_url = validate_external_url(data.url)
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))

    res_id = f"res_{uuid.uuid4().hex[:12]}"
    pub_status = "published" if data.status.lower() == "published" else "draft"
    dom = session_obj.domain

    new_resource = {
        "id": res_id,
        "type": "link",
        "title": data.title.strip(),
        "url": safe_url,
        "description": (data.description or "").strip(),
        "session_id": session_obj.id,
        "session_title": session_obj.title,
        "phase_number": session_obj.phase_number,
        "week_number": session_obj.week_number,
        "domain_id": session_obj.domain_id,
        "domain_name": dom.name if dom else None,
        "parent_type": "session",
        "uploaded_by": admin_user.id,
        "uploader_name": admin_user.display_name,
        "is_mandatory": bool(data.is_mandatory),
        "status": pub_status,
        "is_published": (pub_status == "published"),
        "is_archived": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    current_res = list(session_obj.resources or [])
    current_res.append(new_resource)
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
    log_audit(
        db,
        actor_id=admin_user.id,
        action="CREATE_SESSION_RESOURCE_LINK",
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={"resource_id": res_id, "title": new_resource["title"], "domain_id": session_obj.domain_id},
    )
    db.commit()

    return {"message": "Resource link added successfully", "resource": new_resource}


@router.put("/{session_id}/resources/{resource_id}")
def update_session_resource(
    session_id: int,
    resource_id: str,
    data: ResourceUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Edit resource title, description, URL, mandatory flag, publication status, or archive state."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    current_res = list(session_obj.resources or [])
    found = False
    updated_resource = None

    for i, r in enumerate(current_res):
        normalized = normalize_resource_dict(r, session=session_obj)
        if normalized["id"] == resource_id:
            found = True
            if data.title is not None:
                if not data.title.strip():
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource title cannot be empty.")
                normalized["title"] = data.title.strip()
            if data.description is not None:
                normalized["description"] = data.description.strip()
            if data.url is not None and normalized["type"] == "link":
                try:
                    normalized["url"] = validate_external_url(data.url)
                except ValueError as ve:
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))
            if data.is_mandatory is not None:
                normalized["is_mandatory"] = bool(data.is_mandatory)
            if data.is_archived is not None:
                normalized["is_archived"] = bool(data.is_archived)
                if normalized["is_archived"]:
                    normalized["status"] = "draft"
                    normalized["is_published"] = False
            if data.status is not None and not normalized.get("is_archived", False):
                pub_status = "published" if data.status.lower() == "published" else "draft"
                normalized["status"] = pub_status
                normalized["is_published"] = (pub_status == "published")
            normalized["updated_at"] = datetime.now(timezone.utc).isoformat()
            current_res[i] = normalized
            updated_resource = normalized
            break

    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    # If reassigning to another session (must belong to same domain or authorized domain)
    if data.target_session_id and data.target_session_id != session_id:
        target_session = db.query(LearningSession).filter(LearningSession.id == data.target_session_id).first()
        if not target_session:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target session not found")
        check_admin_domain_access(admin_user, target_session.domain_id, db)

        # Prevent breaking active tasks referencing this session+resource pair
        task_refs = _get_session_resource_task_refs(db, resource_id)
        if task_refs:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot move a resource currently referenced by an active task to a different session.",
            )

        session_obj.resources = [r for r in current_res if r.get("id") != resource_id]
        flag_modified(session_obj, "resources")

        updated_resource["session_id"] = target_session.id
        updated_resource["session_title"] = target_session.title
        updated_resource["phase_number"] = target_session.phase_number
        updated_resource["week_number"] = target_session.week_number
        updated_resource["domain_id"] = target_session.domain_id
        target_res = list(target_session.resources or [])
        target_res.append(updated_resource)
        target_session.resources = target_res
        flag_modified(target_session, "resources")
    else:
        session_obj.resources = current_res
        flag_modified(session_obj, "resources")

    audit_action = (
        "ARCHIVE_SESSION_RESOURCE"
        if data.is_archived is True
        else ("RESTORE_SESSION_RESOURCE" if data.is_archived is False else "UPDATE_SESSION_RESOURCE")
    )
    log_audit(
        db,
        actor_id=admin_user.id,
        action=audit_action,
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={"resource_id": resource_id, "domain_id": session_obj.domain_id},
    )
    db.commit()

    return {"message": "Resource updated successfully", "resource": updated_resource}


@router.post("/{session_id}/resources/{resource_id}/replace-file")
async def replace_session_resource_file(
    session_id: int,
    resource_id: str,
    file: Optional[UploadFile] = File(None),
    storage_key: Optional[str] = Form(None),
    file_name: Optional[str] = Form(None),
    file_size: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Replace the underlying file of an existing document resource without changing its ID.
    Supports direct signed upload key (Supabase Storage) or direct file upload.
    """
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    if not file and not storage_key:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either 'file' or 'storage_key' must be provided.",
        )

    current_res = list(session_obj.resources or [])
    target_idx = None
    old_path = None
    old_name = None

    for i, r in enumerate(current_res):
        normalized = normalize_resource_dict(r, session=session_obj)
        if normalized["id"] == resource_id:
            target_idx = i
            old_path = normalized.get("stored_path")
            old_name = normalized.get("filename") or normalized.get("original_name")
            break

    if target_idx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    if storage_key:
        from app.services.storage_service import storage_service
        cfg = storage_service.get_category_config("session_resource")
        if not storage_service.verify_object_exists(cfg.bucket_name, storage_key):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session resource object not found in storage.")
        resolved_name = file_name or Path(storage_key).name
        ext = Path(resolved_name).suffix.lower()
        file_info = {
            "stored_path": storage_key,
            "original_name": resolved_name,
            "size_bytes": file_size or 0,
            "mime_type": mimetypes.guess_type(resolved_name)[0] or "application/octet-stream",
        }
    else:
        # Validate file extension
        ext = os.path.splitext(file.filename or "")[1].lower()
        if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported format '{ext}'. Allowed formats: {', '.join(sorted(ALLOWED_DOCUMENT_EXTENSIONS))}",
            )

        # Save new file with strict 50 MB limit and content validation
        try:
            file_info = await save_upload(
                file,
                subfolder=f"session_{session_id}",
                max_bytes=MAX_FILE_SIZE,
                category="session_resource",
                resource_id=str(session_id),
            )
        except ValueError as ve:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(ve),
            )

    task_refs = _get_session_resource_task_refs(db, resource_id)

    # Preserve old physical file if referenced by active tasks OR any other session/curriculum resource
    preserved_old = False
    if old_path:
        other_refs = 0
        for other_sess in db.query(LearningSession).filter(LearningSession.id != session_id).all():
            for other_r in (other_sess.resources or []):
                if isinstance(other_r, dict) and other_r.get("stored_path") == old_path:
                    other_refs += 1
        if task_refs or other_refs > 0:
            preserved_old = True
        else:
            delete_file(old_path)

    updated = normalize_resource_dict(current_res[target_idx], session=session_obj)
    if preserved_old and old_path:
        prev_versions = list(updated.get("previous_versions") or [])
        prev_versions.append({
            "filename": old_name,
            "stored_path": old_path,
            "replaced_at": datetime.now(timezone.utc).isoformat(),
            "replaced_by": admin_user.id,
        })
        updated["previous_versions"] = prev_versions

    updated["filename"] = file_info["original_name"]
    updated["original_name"] = file_info["original_name"]
    updated["file_extension"] = ext
    updated["file_size"] = file_info["size_bytes"]
    updated["mime_type"] = file_info["mime_type"] or (mimetypes.guess_type(file.filename or "")[0] if file else None) or "application/octet-stream"
    updated["stored_path"] = file_info["stored_path"]
    updated["updated_at"] = datetime.now(timezone.utc).isoformat()

    current_res[target_idx] = updated
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
    log_audit(
        db,
        actor_id=admin_user.id,
        action="REPLACE_SESSION_RESOURCE_FILE",
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={
            "resource_id": resource_id,
            "previous_file": old_name,
            "new_file": updated["filename"],
            "preserved_previous_file": preserved_old,
            "active_task_refs": len(task_refs),
        },
    )
    db.commit()

    return {
        "message": "Document file replaced successfully",
        "resource": updated,
        "task_warning": (
            f"This resource is linked to {len(task_refs)} active task(s); the prior file version was preserved on disk."
            if task_refs
            else None
        ),
    }


@router.delete("/{session_id}/resources/{resource_id}")
def delete_session_resource(
    session_id: int,
    resource_id: str,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Permanently delete a session resource ONLY if it is an unreferenced draft.
    Resources referenced by tasks or currently published are protected (409) and must be archived instead."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    current_res = list(session_obj.resources or [])
    target = None
    new_res_list = []

    for r in current_res:
        normalized = normalize_resource_dict(r, session=session_obj)
        if normalized["id"] == resource_id:
            target = normalized
        else:
            new_res_list.append(r)

    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    # Protect resources referenced by active tasks (e.g., Task #9 -> res_1aa32eae3028)
    task_refs = _get_session_resource_task_refs(db, resource_id)
    if task_refs:
        task_titles = ", ".join(t["title"] for t in task_refs[:3])
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot permanently delete resource linked to active task(s) ({task_titles}). Archive it instead.",
        )

    if target.get("is_published", True) and not target.get("is_archived", False):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Published resources cannot be permanently deleted. Unpublish or archive it instead.",
        )

    file_to_delete = target.get("stored_path")
    if file_to_delete:
        other_refs = 0
        for other_sess in db.query(LearningSession).filter(LearningSession.id != session_id).all():
            for other_r in (other_sess.resources or []):
                if isinstance(other_r, dict) and other_r.get("stored_path") == file_to_delete:
                    other_refs += 1
        if other_refs == 0:
            delete_file(file_to_delete)

    session_obj.resources = new_res_list
    flag_modified(session_obj, "resources")
    log_audit(
        db,
        actor_id=admin_user.id,
        action="DELETE_SESSION_RESOURCE",
        entity_type="learning_session",
        entity_id=session_obj.id,
        details={"resource_id": resource_id, "title": target.get("title"), "domain_id": session_obj.domain_id},
    )
    db.commit()

    return {"message": "Resource deleted successfully"}


_session_res_bearer = HTTPBearer(auto_error=False)


@router.get("/{session_id}/resources/{resource_id}/file")
async def get_session_resource_file(
    session_id: int,
    resource_id: str,
    download: bool = Query(False),
    ticket: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_session_res_bearer),
):
    """Secure document download and in-app preview endpoint with domain and role-based access control.
    Accepts Authorization Bearer header or ephemeral single-use download ticket.
    Revalidates user account status, session publication/archival, and domain scope.
    """
    current_user = resolve_user_from_ticket_or_credentials(
        credentials=credentials,
        ticket=ticket,
        resource_type="session_resource",
        resource_id=f"{session_id}:{resource_id}",
        db=db,
    )
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    target_resource = None
    for r in (session_obj.resources or []):
        normalized = normalize_resource_dict(r, session=session_obj)
        if normalized["id"] == resource_id:
            target_resource = normalized
            break

    if not target_resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")

    if not target_resource.get("stored_path"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resource is an external link, not a document file")

    # Authorize Access
    if current_user.is_admin:
        require_domain_admin_access(current_user, session_obj.domain_id, db)
    elif current_user.role == UserRole.student:
        # Check active enrollment in this specific domain if session is domain-scoped
        if session_obj.domain_id is not None:
            enrolled = db.query(DomainMembership).filter(
                DomainMembership.user_id == current_user.id,
                DomainMembership.domain_id == session_obj.domain_id,
                DomainMembership.status == MembershipStatus.active,
            ).first()
            if not enrolled:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access Denied: You are not enrolled in this domain.",
                )

        # Check session publication & non-archived
        if not session_obj.is_published or session_obj.is_archived:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: This session is not currently published.",
            )

        # Check resource publication & non-archived (must not be draft or archived)
        res_status = target_resource.get("status", "published")
        is_pub = target_resource.get("is_published", True)
        if target_resource.get("is_archived", False) or res_status == "draft" or is_pub is False:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: This resource is not published.",
            )
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    filename = target_resource.get("filename") or target_resource.get("original_name") or "document"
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
        media_type = target_resource.get("mime_type") or mimetypes.guess_type(filename)[0] or "application/octet-stream"

    try:
        return get_file_response(
            stored_path=target_resource["stored_path"],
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
    except PermissionError as pe:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(pe),
        )
    except FileNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Physical document missing on server",
        )


