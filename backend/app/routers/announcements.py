"""Announcements router — publish, edit, archive, and view announcements with strict RBAC & audience scoping."""

from typing import Optional, List
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.database import get_db
from app.models.announcement import Announcement
from app.models.domain import Domain
from app.models.user import User, UserRole
from app.schemas.announcement import AnnouncementCreate, AnnouncementUpdate, AnnouncementResponse
from app.middleware.auth import (
    require_active,
    require_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
    get_student_enrolled_domain_ids,
)
from app.services.audit_service import log_audit

router = APIRouter(prefix="/announcements", tags=["Announcements"])


@router.get("", response_model=List[dict])
def list_announcements(
    domain_id: Optional[int] = Query(None),
    include_archived: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List announcements with role-based audience & domain isolation."""
    query = db.query(Announcement)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        query = query.filter(
            Announcement.is_published == True,
            Announcement.is_archived == False,
        )
        if enrolled_ids:
            query = query.filter(or_(Announcement.domain_id.is_(None), Announcement.domain_id.in_(enrolled_ids)))
        else:
            query = query.filter(Announcement.domain_id.is_(None))
    else:
        if not include_archived:
            query = query.filter(Announcement.is_archived == False)
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(Announcement.domain_id == domain_id)
        elif auth_ids is not None:
            if auth_ids:
                query = query.filter(or_(Announcement.domain_id.is_(None), Announcement.domain_id.in_(auth_ids)))
            else:
                query = query.filter(Announcement.domain_id.is_(None))

    announcements = query.order_by(Announcement.published_at.desc()).all()
    res = []
    for a in announcements:
        author_name = a.creator.display_name if a.creator else "Community Admin"
        res.append({
            "id": a.id,
            "title": a.title,
            "body": a.body,
            "link_url": a.link_url,
            "link_text": a.link_text,
            "audience": a.audience,
            "domain_id": a.domain_id,
            "domain_name": a.domain.name if a.domain else None,
            "is_published": a.is_published,
            "is_archived": a.is_archived,
            "published_at": a.published_at,
            "created_by": a.created_by if current_user.is_admin else None,
            "author_name": author_name,
            "author_avatar_url": a.creator.avatar_url if a.creator else None,
            "created_at": a.created_at,
        })
    return res


@router.post("", response_model=AnnouncementResponse, status_code=status.HTTP_201_CREATED)
def create_announcement(
    data: AnnouncementCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin creates an announcement.
    - Super Admin & Main Admin: global (domain_id=None) or any domain.
    - Domain Admin: must target an authorized domain_id (global announcements forbidden).
    """
    target_domain_id = data.domain_id
    if admin_user.role == UserRole.domain_admin:
        if target_domain_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Domain Admins can only create domain-scoped announcements (global announcements require Main or Super Admin).",
            )
        require_domain_admin_access(admin_user, target_domain_id, db)

    if target_domain_id is not None:
        if not db.query(Domain).filter(Domain.id == target_domain_id).first():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Domain not found")

    audience = data.audience or ("domain" if target_domain_id else "all")
    ann = Announcement(
        title=data.title,
        body=data.body,
        link_url=(data.link_url or "").strip() or None,
        link_text=(data.link_text or "").strip() or None,
        audience=audience,
        domain_id=target_domain_id,
        is_published=True if data.is_published is None else data.is_published,
        is_archived=False,
        published_at=datetime.now(timezone.utc),
        created_by=admin_user.id,
    )
    db.add(ann)
    db.flush()
    log_audit(
        db,
        actor_id=admin_user.id,
        action="CREATE_ANNOUNCEMENT",
        entity_type="announcement",
        entity_id=ann.id,
        details={"title": ann.title, "audience": ann.audience, "domain_id": ann.domain_id},
    )
    db.commit()
    db.refresh(ann)
    return ann


@router.put("/{announcement_id}", response_model=AnnouncementResponse)
def update_announcement(
    announcement_id: int,
    data: AnnouncementUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin updates an announcement (domain-scoped for Domain Admins)."""
    ann = db.query(Announcement).filter(Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found")

    if admin_user.role == UserRole.domain_admin:
        if ann.domain_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Admins cannot edit global announcements.")
        require_domain_admin_access(admin_user, ann.domain_id, db)
        if data.domain_id is not None:
            require_domain_admin_access(admin_user, data.domain_id, db)

    if data.title is not None:
        ann.title = data.title
    if data.body is not None:
        ann.body = data.body
    if data.audience is not None:
        ann.audience = data.audience
    if data.domain_id is not None:
        ann.domain_id = data.domain_id
    if data.is_published is not None:
        ann.is_published = data.is_published
    if data.is_archived is not None:
        ann.is_archived = data.is_archived
        if data.is_archived:
            ann.is_published = False

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_ANNOUNCEMENT",
        entity_type="announcement",
        entity_id=ann.id,
        details={"title": ann.title, "is_published": ann.is_published, "is_archived": ann.is_archived},
    )
    db.commit()
    db.refresh(ann)
    return ann


@router.delete("/{announcement_id}")
def archive_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin archives an announcement (non-destructive; preserves audit history)."""
    ann = db.query(Announcement).filter(Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found")

    if admin_user.role == UserRole.domain_admin:
        if ann.domain_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Admins cannot archive global announcements.")
        require_domain_admin_access(admin_user, ann.domain_id, db)

    ann.is_archived = True
    ann.is_published = False
    log_audit(
        db,
        actor_id=admin_user.id,
        action="ARCHIVE_ANNOUNCEMENT",
        entity_type="announcement",
        entity_id=ann.id,
        details={"title": ann.title, "domain_id": ann.domain_id},
    )
    db.commit()
    return {"message": "Announcement archived successfully"}
