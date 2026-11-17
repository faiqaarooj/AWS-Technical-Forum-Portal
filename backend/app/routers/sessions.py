"""Learning Sessions router — Week 1 session scheduling and access."""

import os
import uuid
import mimetypes
from typing import Optional, List, Dict, Any, Union
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from pydantic import BaseModel, HttpUrl

from app.database import get_db
from app.models.learning_session import LearningSession
from app.models.domain_membership import DomainMembership, MembershipStatus
from app.models.user import User, UserRole, AccountStatus
from app.middleware.auth import require_admin, get_current_user, security
from app.services.file_service import save_upload, get_file_path, delete_file
from app.services.auth_service import decode_access_token, verify_firebase_token
from app.config import settings

router = APIRouter(prefix="/sessions", tags=["Learning Sessions"])

ALLOWED_DOCUMENT_EXTENSIONS = {
    ".pdf", ".docx", ".doc", ".pptx", ".ppt",
    ".xlsx", ".xls", ".txt", ".md", ".zip",
    ".png", ".jpg", ".jpeg", ".webp"
}
MAX_FILE_SIZE = 50 * 1024 * 1024  # 50 MB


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


def check_admin_domain_access(user: User, domain_id: int, db: Session):
    """Ensure Domain Admins only manage resources in their assigned domains."""
    if user.role == UserRole.super_admin:
        return True
    if user.role == UserRole.admin:
        has_domain = db.query(DomainMembership).filter(
            DomainMembership.user_id == user.id,
            DomainMembership.domain_id == domain_id,
            DomainMembership.status == MembershipStatus.active,
        ).first()
        total_assigned = db.query(DomainMembership).filter(
            DomainMembership.user_id == user.id,
            DomainMembership.status == MembershipStatus.active,
        ).count()
        if total_assigned > 0 and not has_domain:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Domain Permission: You are only authorized to manage resources within your assigned domain.",
            )
        return True
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")


async def get_current_user_flexible(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
    token: Optional[str] = Query(None),
    db: Session = Depends(get_db),
) -> User:
    """Authenticate via Authorization header or ?token= query parameter (for direct browser file views/downloads)."""
    auth_token = None
    if credentials:
        auth_token = credentials.credentials
    elif token:
        auth_token = token

    if not auth_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required to access this resource",
        )

    user_email = None
    if settings.firebase_enabled:
        decoded = verify_firebase_token(auth_token)
        if decoded:
            user_email = decoded.get("email")

    if not user_email:
        payload = decode_access_token(auth_token)
        if payload is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session token",
            )
        user_email = payload.get("sub")

    if not user_email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
        )

    user = db.query(User).filter(User.email == user_email).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if user.account_status != AccountStatus.active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active")
    return user


class SessionCreate(BaseModel):
    domain_id: int
    session_number: int  # 1, 2, ...
    title: str
    description: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    objectives: Optional[Union[List[str], str]] = None
    resources: Optional[List[Dict[str, Any]]] = []
    meeting_link: Optional[str] = None
    is_published: bool = True


class SessionUpdate(BaseModel):
    session_number: Optional[int] = None
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_at: Optional[datetime] = None
    objectives: Optional[Union[List[str], str]] = None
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
    target_session_id: Optional[int] = None


@router.get("/resources")
def list_learning_resources(
    domain_id: Optional[int] = Query(None),
    phase_number: Optional[int] = Query(None),
    session_id: Optional[int] = Query(None),
    resource_type: Optional[str] = Query(None, alias="type"),
    status_filter: Optional[str] = Query(None, alias="status"),
    is_mandatory: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all learning documents and links across sessions with domain isolation and publication status checks."""
    query = db.query(LearningSession)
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
        if domain_id:
            query = query.filter(LearningSession.domain_id == domain_id)

    sessions = query.all()
    all_resources = []
    for s in sessions:
        raw_resources = s.resources or []
        for r in raw_resources:
            normalized = normalize_resource_dict(r, session=s)
            if current_user.role == UserRole.student:
                if normalized.get("status") != "published" or normalized.get("is_published") is False:
                    continue
            if resource_type and normalized.get("type") != resource_type:
                continue
            if status_filter and normalized.get("status") != status_filter:
                continue
            if is_mandatory is not None and normalized.get("is_mandatory") != is_mandatory:
                continue
            all_resources.append(normalized)

    return {"items": all_resources, "total": len(all_resources)}


@router.get("")
def list_sessions(
    domain_id: Optional[int] = Query(None),
    phase_number: int = Query(1),
    week_number: int = Query(1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List Week 1 sessions with domain isolation:
    - Students only see sessions for their enrolled domain and ONLY published resources.
    - Admins see all sessions (or filtered by domain_id) with both published and draft resources.
    """
    query = db.query(LearningSession).filter(
        LearningSession.phase_number == phase_number,
        LearningSession.week_number == week_number,
    )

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

        # Students only see published sessions
        query = query.filter(LearningSession.is_published == True)
    else:
        # Admin or Super Admin
        if domain_id:
            query = query.filter(LearningSession.domain_id == domain_id)

    sessions = query.order_by(LearningSession.session_number.asc()).all()

    items = []
    for s in sessions:
        dom = s.domain
        raw_resources = s.resources or []
        normalized_resources = [normalize_resource_dict(r, session=s) for r in raw_resources]

        # Students MUST NOT see draft or unpublished resources
        if current_user.role == UserRole.student:
            visible_resources = [
                r for r in normalized_resources
                if r.get("status") == "published" and r.get("is_published") is not False
            ]
        else:
            visible_resources = normalized_resources

        items.append({
            "id": s.id,
            "domain_id": s.domain_id,
            "domain_name": dom.name if dom else None,
            "domain_code": dom.code if dom else None,
            "phase_number": s.phase_number,
            "week_number": s.week_number,
            "session_number": s.session_number,
            "title": s.title,
            "description": s.description,
            "scheduled_at": s.scheduled_at.isoformat() if s.scheduled_at else None,
            "objectives": parse_objectives_to_list(s.objectives),
            "objectives_text": s.objectives or "",
            "resources": visible_resources,
            "meeting_link": s.meeting_link,
            "is_published": s.is_published,
            "created_at": s.created_at.isoformat() if s.created_at else None,
        })

    return {"items": items, "total": len(items)}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_session(
    data: SessionCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin creates a session for Week 1."""
    check_admin_domain_access(admin_user, data.domain_id, db)

    if data.session_number < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session number must be at least 1.",
        )

    # Check if session already exists for this domain and session number
    existing = db.query(LearningSession).filter(
        LearningSession.domain_id == data.domain_id,
        LearningSession.phase_number == 1,
        LearningSession.week_number == 1,
        LearningSession.session_number == data.session_number,
    ).first()

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Session {data.session_number} already exists for this domain. Please edit the existing session.",
        )

    normalized_res = [normalize_resource_dict(r) for r in (data.resources or [])]

    session_obj = LearningSession(
        domain_id=data.domain_id,
        phase_number=1,
        week_number=1,
        session_number=data.session_number,
        title=data.title,
        description=data.description,
        scheduled_at=data.scheduled_at,
        objectives=normalize_objectives(data.objectives),
        resources=normalized_res,
        meeting_link=data.meeting_link,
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
    """Domain Admin updates a Week 1 session."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    if data.session_number is not None:
        if data.session_number < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Session number must be at least 1.",
            )
        # Check collision with other sessions for the same domain
        if data.session_number != session_obj.session_number:
            conflict = db.query(LearningSession).filter(
                LearningSession.domain_id == session_obj.domain_id,
                LearningSession.phase_number == session_obj.phase_number,
                LearningSession.week_number == session_obj.week_number,
                LearningSession.session_number == data.session_number,
                LearningSession.id != session_id,
            ).first()
            if conflict:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Session {data.session_number} already exists for this domain.",
                )
            session_obj.session_number = data.session_number

    if data.title is not None:
        session_obj.title = data.title
    if data.description is not None:
        session_obj.description = data.description
    if data.scheduled_at is not None:
        session_obj.scheduled_at = data.scheduled_at
    if data.objectives is not None:
        session_obj.objectives = normalize_objectives(data.objectives)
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

        # Retain any existing document resources that were omitted from client payload
        for existing in existing_res:
            if isinstance(existing, dict) and existing.get("type") == "document":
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


@router.delete("/{session_id}")
def delete_session(
    session_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Domain Admin deletes a session and associated physical files."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    # Delete physical resource files associated with this session
    for r in (session_obj.resources or []):
        if r.get("stored_path"):
            delete_file(r["stored_path"])

    db.delete(session_obj)
    db.commit()
    return {"message": "Session deleted successfully"}


# =========================================================================
# RESOURCE MANAGEMENT ENDPOINTS (DOCUMENTS & LINKS)
# =========================================================================

@router.post("/{session_id}/resources/upload")
async def upload_session_resource(
    session_id: int,
    file: UploadFile = File(...),
    title: str = Form(...),
    description: Optional[str] = Form(None),
    is_mandatory: bool = Form(False),
    status_field: str = Form("published", alias="status"),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Upload a learning document (PDF, DOCX, PPTX, etc.) for a session."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    # Validate file extension
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported format '{ext}'. Allowed: PDF, DOCX, PPTX, XLSX, TXT, MD, ZIP, PNG, JPG.",
        )

    # Save file to disk with strict validation
    try:
        file_info = await save_upload(file, subfolder=f"session_{session_id}")
    except ValueError as ve:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(ve),
        )

    if file_info["size_bytes"] > MAX_FILE_SIZE:
        delete_file(file_info["stored_path"])
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File exceeds maximum allowed size of 50 MB.",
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
        "mime_type": file_info["mime_type"] or mimetypes.guess_type(file.filename or "")[0] or "application/octet-stream",
        "stored_path": file_info["stored_path"],
        "session_id": session_obj.id,
        "session_title": session_obj.title,
        "phase_number": session_obj.phase_number,
        "week_number": session_obj.week_number,
        "domain_id": session_obj.domain_id,
        "domain_name": dom.name if dom else None,
        "parent_type": "session",
        "is_mandatory": bool(is_mandatory),
        "status": pub_status,
        "is_published": (pub_status == "published"),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    current_res = list(session_obj.resources or [])
    current_res.append(new_resource)
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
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

    res_id = f"res_{uuid.uuid4().hex[:12]}"
    pub_status = "published" if data.status.lower() == "published" else "draft"
    dom = session_obj.domain

    new_resource = {
        "id": res_id,
        "type": "link",
        "title": data.title.strip(),
        "url": data.url.strip(),
        "description": (data.description or "").strip(),
        "session_id": session_obj.id,
        "session_title": session_obj.title,
        "phase_number": session_obj.phase_number,
        "week_number": session_obj.week_number,
        "domain_id": session_obj.domain_id,
        "domain_name": dom.name if dom else None,
        "parent_type": "session",
        "is_mandatory": bool(data.is_mandatory),
        "status": pub_status,
        "is_published": (pub_status == "published"),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    current_res = list(session_obj.resources or [])
    current_res.append(new_resource)
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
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
    """Edit resource title, description, URL, mandatory flag, or publication status."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    current_res = list(session_obj.resources or [])
    found = False
    updated_resource = None

    for i, r in enumerate(current_res):
        normalized = normalize_resource_dict(r)
        if normalized["id"] == resource_id:
            found = True
            if data.title is not None:
                normalized["title"] = data.title.strip()
            if data.description is not None:
                normalized["description"] = data.description.strip()
            if data.url is not None and normalized["type"] == "link":
                normalized["url"] = data.url.strip()
            if data.is_mandatory is not None:
                normalized["is_mandatory"] = bool(data.is_mandatory)
            if data.status is not None:
                pub_status = "published" if data.status.lower() == "published" else "draft"
                normalized["status"] = pub_status
                normalized["is_published"] = (pub_status == "published")
            normalized["updated_at"] = datetime.now(timezone.utc).isoformat()
            current_res[i] = normalized
            updated_resource = normalized
            break

    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    # If reassigning to another session (e.g., across phases or sessions)
    if data.target_session_id and data.target_session_id != session_id:
        target_session = db.query(LearningSession).filter(LearningSession.id == data.target_session_id).first()
        if not target_session:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target session not found")
        check_admin_domain_access(admin_user, target_session.domain_id, db)

        # Remove from current session
        session_obj.resources = [r for r in current_res if r.get("id") != resource_id]
        flag_modified(session_obj, "resources")

        # Append to target session
        target_res = list(target_session.resources or [])
        target_res.append(updated_resource)
        target_session.resources = target_res
        flag_modified(target_session, "resources")
    else:
        session_obj.resources = current_res
        flag_modified(session_obj, "resources")

    db.commit()

    return {"message": "Resource updated successfully", "resource": updated_resource}


@router.post("/{session_id}/resources/{resource_id}/replace-file")
async def replace_session_resource_file(
    session_id: int,
    resource_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Replace the underlying file of an existing document resource."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    # Validate file extension
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported format '{ext}'. Allowed: PDF, DOCX, PPTX, XLSX, TXT, MD, ZIP, PNG, JPG.",
        )

    current_res = list(session_obj.resources or [])
    target_idx = None
    old_path = None

    for i, r in enumerate(current_res):
        normalized = normalize_resource_dict(r)
        if normalized["id"] == resource_id:
            target_idx = i
            old_path = normalized.get("stored_path")
            break

    if target_idx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    # Save new file
    try:
        file_info = await save_upload(file, subfolder=f"session_{session_id}")
    except ValueError as ve:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(ve),
        )

    # Remove old file if it existed and is not referenced elsewhere
    if old_path:
        other_refs = 0
        for other_sess in db.query(LearningSession).filter(LearningSession.id != session_id).all():
            for other_r in (other_sess.resources or []):
                if isinstance(other_r, dict) and other_r.get("stored_path") == old_path:
                    other_refs += 1
        if other_refs == 0:
            delete_file(old_path)

    updated = normalize_resource_dict(current_res[target_idx], session=session_obj)
    updated["filename"] = file_info["original_name"]
    updated["original_name"] = file_info["original_name"]
    updated["file_extension"] = ext
    updated["file_size"] = file_info["size_bytes"]
    updated["mime_type"] = file_info["mime_type"] or mimetypes.guess_type(file.filename or "")[0] or "application/octet-stream"
    updated["stored_path"] = file_info["stored_path"]
    updated["updated_at"] = datetime.now(timezone.utc).isoformat()

    current_res[target_idx] = updated
    session_obj.resources = current_res
    flag_modified(session_obj, "resources")
    db.commit()

    return {"message": "Document file replaced successfully", "resource": updated}


@router.delete("/{session_id}/resources/{resource_id}")
def delete_session_resource(
    session_id: int,
    resource_id: str,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Remove a resource and delete its associated physical file from disk if not referenced elsewhere."""
    session_obj = db.query(LearningSession).filter(LearningSession.id == session_id).first()
    if not session_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")

    check_admin_domain_access(admin_user, session_obj.domain_id, db)

    current_res = list(session_obj.resources or [])
    found = False
    new_res_list = []
    file_to_delete = None

    for r in current_res:
        normalized = normalize_resource_dict(r, session=session_obj)
        if normalized["id"] == resource_id:
            found = True
            if normalized.get("stored_path"):
                file_to_delete = normalized["stored_path"]
        else:
            new_res_list.append(r)

    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found in this session")

    # Only delete physical file if no other session references it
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
    db.commit()

    return {"message": "Resource deleted successfully"}


@router.get("/{session_id}/resources/{resource_id}/file")
async def get_session_resource_file(
    session_id: int,
    resource_id: str,
    download: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_flexible),
):
    """Secure document download and in-app preview endpoint with domain and role-based access control."""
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
    if current_user.role == UserRole.super_admin:
        pass
    elif current_user.role == UserRole.admin:
        # Check domain permission
        check_admin_domain_access(current_user, session_obj.domain_id, db)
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

        # Check session publication
        if not session_obj.is_published:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: This session is not currently published.",
            )

        # Check resource publication (must not be draft)
        res_status = target_resource.get("status", "published")
        is_pub = target_resource.get("is_published", True)
        if res_status == "draft" or is_pub is False:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access Denied: This resource is currently a draft.",
            )
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    try:
        path = get_file_path(target_resource["stored_path"])
        filename = target_resource.get("filename") or target_resource.get("original_name") or "document"
        
        # Determine exact media type with proper charset for browser rendering
        ext = os.path.splitext(filename)[1].lower()
        if ext == ".txt":
            media_type = "text/plain; charset=utf-8"
        elif ext == ".md":
            media_type = "text/markdown; charset=utf-8"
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

        disposition = "attachment" if download else "inline"
        return FileResponse(
            path=str(path),
            filename=filename,
            media_type=media_type,
            content_disposition_type=disposition,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, max-age=3600",
            },
        )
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


