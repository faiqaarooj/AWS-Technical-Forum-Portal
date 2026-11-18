"""Events router — create, edit, archive, and list community & domain events with RBAC."""

from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.database import get_db
from app.models.event import Event
from app.models.domain import Domain
from app.models.user import User, UserRole
from app.schemas.event import EventCreate, EventUpdate, EventResponse
from app.middleware.auth import (
    require_active,
    require_admin,
    get_authorized_domain_ids,
    require_domain_admin_access,
    get_student_enrolled_domain_ids,
)
from app.services.audit_service import log_audit

router = APIRouter(prefix="/events", tags=["Events"])


@router.get("", response_model=List[dict])
def list_events(
    domain_id: Optional[int] = Query(None),
    include_archived: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_active),
):
    """List events with role-based audience & domain isolation."""
    query = db.query(Event)

    if current_user.role == UserRole.student:
        enrolled_ids = get_student_enrolled_domain_ids(current_user, db)
        query = query.filter(Event.is_published == True, Event.is_archived == False)
        if enrolled_ids:
            query = query.filter(or_(Event.domain_id.is_(None), Event.domain_id.in_(enrolled_ids)))
        else:
            query = query.filter(Event.domain_id.is_(None))
    else:
        if not include_archived:
            query = query.filter(Event.is_archived == False)
        auth_ids = get_authorized_domain_ids(current_user, db)
        if domain_id is not None:
            require_domain_admin_access(current_user, domain_id, db)
            query = query.filter(Event.domain_id == domain_id)
        elif auth_ids is not None:
            if auth_ids:
                query = query.filter(or_(Event.domain_id.is_(None), Event.domain_id.in_(auth_ids)))
            else:
                query = query.filter(Event.domain_id.is_(None))

    events = query.order_by(Event.starts_at.asc()).all()
    return [
        {
            "id": e.id,
            "title": e.title,
            "description": e.description,
            "starts_at": e.starts_at,
            "ends_at": e.ends_at,
            "venue_or_link": e.venue_or_link,
            "registration_url": e.registration_url,
            "audience": e.audience or "all",
            "domain_id": e.domain_id,
            "domain_name": e.domain.name if e.domain else None,
            "is_published": e.is_published,
            "is_archived": e.is_archived,
            "created_by": e.created_by if current_user.is_admin else None,
            "author_name": e.creator.display_name if e.creator else "Community Admin",
            "author_avatar_url": e.creator.avatar_url if e.creator else None,
            "created_at": e.created_at,
        }
        for e in events
    ]


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create_event(
    data: EventCreate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin creates a new event (Domain Admins must target an authorized domain_id)."""
    target_domain_id = data.domain_id
    if admin_user.role == UserRole.domain_admin:
        if target_domain_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Domain Admins can only create domain-scoped events (global events require Main or Super Admin).",
            )
        require_domain_admin_access(admin_user, target_domain_id, db)

    if target_domain_id is not None:
        if not db.query(Domain).filter(Domain.id == target_domain_id).first():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Domain not found")

    if data.ends_at and data.ends_at < data.starts_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Event end time cannot be before start time.")

    event = Event(
        title=data.title,
        description=data.description,
        starts_at=data.starts_at,
        ends_at=data.ends_at,
        venue_or_link=data.venue_or_link,
        registration_url=data.registration_url,
        audience=data.audience or ("domain" if target_domain_id else "all"),
        domain_id=target_domain_id,
        created_by=admin_user.id,
        is_published=True if data.is_published is None else data.is_published,
        is_archived=False,
    )
    db.add(event)
    db.flush()
    log_audit(
        db,
        actor_id=admin_user.id,
        action="CREATE_EVENT",
        entity_type="event",
        entity_id=event.id,
        details={"title": event.title, "domain_id": event.domain_id},
    )
    db.commit()
    db.refresh(event)
    return event


@router.put("/{event_id}", response_model=EventResponse)
def update_event(
    event_id: int,
    data: EventUpdate,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin updates an event (domain-scoped for Domain Admins)."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if admin_user.role == UserRole.domain_admin:
        if event.domain_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Admins cannot edit global events.")
        require_domain_admin_access(admin_user, event.domain_id, db)
        if data.domain_id is not None:
            require_domain_admin_access(admin_user, data.domain_id, db)

    if data.title is not None:
        event.title = data.title
    if data.description is not None:
        event.description = data.description
    if data.starts_at is not None:
        event.starts_at = data.starts_at
    if data.ends_at is not None:
        event.ends_at = data.ends_at
    if data.venue_or_link is not None:
        event.venue_or_link = data.venue_or_link
    if data.registration_url is not None:
        event.registration_url = data.registration_url
    if data.audience is not None:
        event.audience = data.audience
    if data.domain_id is not None:
        event.domain_id = data.domain_id
    if data.is_published is not None:
        event.is_published = data.is_published
    if data.is_archived is not None:
        event.is_archived = data.is_archived
        if data.is_archived:
            event.is_published = False

    log_audit(
        db,
        actor_id=admin_user.id,
        action="UPDATE_EVENT",
        entity_type="event",
        entity_id=event.id,
        details={"title": event.title, "is_published": event.is_published, "is_archived": event.is_archived},
    )
    db.commit()
    db.refresh(event)
    return event


@router.delete("/{event_id}")
def archive_event(
    event_id: int,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_admin),
):
    """Admin archives an event (non-destructive; preserves audit history)."""
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    if admin_user.role == UserRole.domain_admin:
        if event.domain_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Domain Admins cannot archive global events.")
        require_domain_admin_access(admin_user, event.domain_id, db)

    event.is_archived = True
    event.is_published = False
    log_audit(
        db,
        actor_id=admin_user.id,
        action="ARCHIVE_EVENT",
        entity_type="event",
        entity_id=event.id,
        details={"title": event.title, "domain_id": event.domain_id},
    )
    db.commit()
    return {"message": "Event archived successfully"}
