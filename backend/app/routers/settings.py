"""System Settings Router — Centralized Global Appearance and Configuration."""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, timezone

from app.database import get_db
from app.models.system_setting import SystemSetting
from app.models.user import User
from app.middleware.auth import require_super_admin
from app.services.audit_service import log_audit

router = APIRouter(prefix="/settings", tags=["System Settings"])

VALID_THEMES = ["original", "white", "black"]


class AppearanceUpdateRequest(BaseModel):
    mode: str


@router.get("/appearance")
def get_appearance(db: Session = Depends(get_db)):
    """Public / Authenticated: Get the active global appearance mode (original | white | black)."""
    setting = db.query(SystemSetting).filter(SystemSetting.key == "global_theme").first()
    mode = setting.value if setting and setting.value in VALID_THEMES else "original"
    return {
        "mode": mode,
        "updated_at": setting.updated_at.isoformat() if setting and setting.updated_at else None,
    }


@router.put("/appearance")
def update_appearance(
    req: AppearanceUpdateRequest,
    db: Session = Depends(get_db),
    super_admin: User = Depends(require_super_admin),
):
    """Super Admin only: Update the global appearance mode for all portals."""
    mode = req.mode.lower().strip()
    if mode not in VALID_THEMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid theme mode '{req.mode}'. Must be one of: {', '.join(VALID_THEMES)}",
        )

    setting = db.query(SystemSetting).filter(SystemSetting.key == "global_theme").first()
    old_mode = setting.value if setting else "original"

    if not setting:
        setting = SystemSetting(key="global_theme", value=mode)
        db.add(setting)
    else:
        setting.value = mode
        setting.updated_at = datetime.now(timezone.utc)

    log_audit(
        db,
        actor_id=super_admin.id,
        action="UPDATE_GLOBAL_APPEARANCE",
        entity_type="system_settings",
        entity_id=None,
        details={
            "key": "global_theme",
            "old_mode": old_mode,
            "new_mode": mode,
            "updated_by": super_admin.email,
        },
    )
    db.commit()
    db.refresh(setting)

    return {
        "success": True,
        "message": f"Global appearance updated to '{mode}'",
        "mode": setting.value,
        "updated_at": setting.updated_at.isoformat() if setting.updated_at else None,
    }

