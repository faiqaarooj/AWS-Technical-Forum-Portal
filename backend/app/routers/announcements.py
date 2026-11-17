"""Announcements router — publish, edit, view announcements."""

from typing import Optional, List
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.announcement import Announcement
from app.models.user import User, UserRole
from app.schemas.announcement import AnnouncementCreate, AnnouncementUpdate, AnnouncementResponse
from app.middleware.auth import require_admin, get_current_user

router = APIRouter(prefix="/announcements", tags=["Announcements"])


@router.get("", response_model=List[dict])
def list_announcements(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List announcements. Active students and admins can view."""
    announcements = db.query(Announcement).order_by(Announcement.published_at.desc()).all()
    res = []
    for a in announcements:
        author_name = a.creator.display_name if a.creator else "Community Admin"

        res.append({
            "id": a.id,
            "title": a.title,
            "body": a.body,
            "audience": a.audience,
            "published_at": a.published_at,
            "created_by": a.created_by if current_user.role in (UserRole.admin, UserRole.super_admin) else None,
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
    """Admin creates a new community announcement."""
    ann = Announcement(
        title=data.title,
        body=data.body,
        audience=data.audience or "all",
        published_at=datetime.now(timezone.utc),
        created_by=admin_user.id,
    )
    db.add(ann)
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
    """Admin updates an announcement."""
    ann = db.query(Announcement).filter(Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found")

    if data.title is not None:
        ann.title = data.title
    if data.body is not None:
        ann.body = data.body
    if data.audience is not None:
        ann.audience = data.audience

    db.commit()
    db.refresh(ann)
    return ann


@router.delete("/{announcement_id}")
def delete_announcement(
    announcement_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin deletes an announcement."""
    ann = db.query(Announcement).filter(Announcement.id == announcement_id).first()
    if not ann:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Announcement not found")

    db.delete(ann)
    db.commit()
    return {"message": "Announcement deleted successfully"}

