"""Common utility helpers."""

import math
from datetime import datetime, timezone
from typing import TypeVar, List, Type, Optional
from sqlalchemy.orm import Session, Query


def is_task_overdue(deadline: Optional[datetime], current_status: str) -> bool:
    """Safe timezone-agnostic check if a deadline has passed."""
    if not deadline:
        return False
    if current_status in ["approved", "submitted", "under_review"]:
        return False

    try:
        if deadline.tzinfo is not None:
            now = datetime.now(timezone.utc)
        else:
            now = datetime.utcnow()
        return deadline < now
    except Exception:
        return False


def paginate(query: Query, page: int = 1, page_size: int = 20) -> dict:
    """
    Apply pagination to a SQLAlchemy query.

    Returns dict with items, total, page, page_size, total_pages.
    """
    page = max(1, page)
    page_size = min(max(1, page_size), 100)

    total = query.count()
    total_pages = math.ceil(total / page_size) if total > 0 else 1
    items = query.offset((page - 1) * page_size).limit(page_size).all()

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


def get_or_404(db: Session, model: Type, id: int, detail: str = "Not found"):
    """Get an object by ID or raise a 404-like value."""
    from fastapi import HTTPException, status
    obj = db.query(model).filter(model.id == id).first()
    if obj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail)
    return obj
