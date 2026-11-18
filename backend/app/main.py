"""Main FastAPI application entry point."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os
import json

from app.config import settings
from app.database import engine, Base
import app.models  # Ensure all models are registered with Base
from app.services.auth_service import init_firebase

# Import routers
from app.routers import (
    auth,
    students,
    teams,
    tasks,
    submissions,
    announcements,
    events,
    dashboard,
    domains,
    email_logs,
    sessions,
    badges,
    admins,
    settings as settings_router,
    curriculum,
    audit_logs,
)


from sqlalchemy import inspect, text


def _ensure_user_avatar_columns():
    """Safely add profile/avatar columns to existing users table without data loss."""
    inspector = inspect(engine)
    if "users" in inspector.get_table_names():
        cols = {c["name"] for c in inspector.get_columns("users")}
        with engine.begin() as conn:
            if "full_name" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN full_name VARCHAR(200)"))
            if "avatar_path" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN avatar_path VARCHAR(500)"))
            if "avatar_updated_at" not in cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN avatar_updated_at TIMESTAMP"))


def _ensure_phase1_schema_and_roles():
    """Idempotent Phase 1 migration:
    1. Adds non-destructive archive/scoping columns to existing tables.
    2. Migrates legacy generic users.role='admin' rows without revoking admin access:
       - 'admin' with >= 1 active domain membership -> 'domain_admin' (and ensures DomainRole='domain_admin')
       - 'admin' with 0 active domain memberships -> 'main_admin' (preserving global ops access + audit entry)
    """
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    with engine.begin() as conn:
        if "tasks" in tables:
            cols = {c["name"] for c in inspector.get_columns("tasks")}
            if "is_archived" not in cols:
                conn.execute(text("ALTER TABLE tasks ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT 0"))

        if "learning_sessions" in tables:
            cols = {c["name"] for c in inspector.get_columns("learning_sessions")}
            if "is_archived" not in cols:
                conn.execute(text("ALTER TABLE learning_sessions ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT 0"))

        if "announcements" in tables:
            cols = {c["name"] for c in inspector.get_columns("announcements")}
            if "domain_id" not in cols:
                conn.execute(text("ALTER TABLE announcements ADD COLUMN domain_id INTEGER"))
            if "is_published" not in cols:
                conn.execute(text("ALTER TABLE announcements ADD COLUMN is_published BOOLEAN NOT NULL DEFAULT 1"))
            if "is_archived" not in cols:
                conn.execute(text("ALTER TABLE announcements ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT 0"))

        if "events" in tables:
            cols = {c["name"] for c in inspector.get_columns("events")}
            if "domain_id" not in cols:
                conn.execute(text("ALTER TABLE events ADD COLUMN domain_id INTEGER"))
            if "audience" not in cols:
                conn.execute(text("ALTER TABLE events ADD COLUMN audience VARCHAR(50) DEFAULT 'all'"))
            if "created_by" not in cols:
                conn.execute(text("ALTER TABLE events ADD COLUMN created_by INTEGER"))
            if "is_published" not in cols:
                conn.execute(text("ALTER TABLE events ADD COLUMN is_published BOOLEAN NOT NULL DEFAULT 1"))
            if "is_archived" not in cols:
                conn.execute(text("ALTER TABLE events ADD COLUMN is_archived BOOLEAN NOT NULL DEFAULT 0"))

        # Migrate legacy generic role='admin' rows cleanly and deterministically
        if "users" in tables and "domain_memberships" in tables:
            legacy_admins = conn.execute(
                text("SELECT id, email FROM users WHERE role = 'admin'")
            ).fetchall()
            for uid, email in legacy_admins:
                active_domains = conn.execute(
                    text(
                        "SELECT id, domain_id FROM domain_memberships "
                        "WHERE user_id = :uid AND status = 'active'"
                    ),
                    {"uid": uid},
                ).fetchall()
                if active_domains:
                    conn.execute(
                        text("UPDATE users SET role = 'domain_admin' WHERE id = :uid"),
                        {"uid": uid},
                    )
                    conn.execute(
                        text(
                            "UPDATE domain_memberships SET role = 'domain_admin' "
                            "WHERE user_id = :uid AND status = 'active'"
                        ),
                        {"uid": uid},
                    )
                    if "audit_logs" in tables:
                        conn.execute(
                            text(
                                "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details) "
                                "VALUES (NULL, 'MIGRATE_ROLE_ADMIN_TO_DOMAIN_ADMIN', 'user', :uid, :details)"
                            ),
                            {
                                "uid": uid,
                                "details": json.dumps({"email": email, "assigned_domain_ids": [r[1] for r in active_domains]}),
                            },
                        )
                else:
                    conn.execute(
                        text("UPDATE users SET role = 'main_admin' WHERE id = :uid"),
                        {"uid": uid},
                    )
                    if "audit_logs" in tables:
                        conn.execute(
                            text(
                                "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details) "
                                "VALUES (NULL, 'MIGRATE_ROLE_ADMIN_TO_MAIN_ADMIN', 'user', :uid, :details)"
                            ),
                            {
                                "uid": uid,
                                "details": json.dumps({"email": email, "reason": "legacy_admin_without_domain_memberships"}),
                            },
                        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: ensure tables exist and Firebase is initialized
    Base.metadata.create_all(bind=engine)
    _ensure_user_avatar_columns()
    _ensure_phase1_schema_and_roles()
    init_firebase()
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    yield
    # Shutdown logic if any


app = FastAPI(
    title="AWS SBGL-LGU Community Hub API",
    description="Internal web portal for AWS Student Builder Group — Lahore Garrison University",
    version="1.1.0",
    lifespan=lifespan,
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # For dev flexibility with Vite
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers under /api/v1
api_v1_prefix = "/api/v1"
app.include_router(auth.router, prefix=api_v1_prefix)
app.include_router(students.router, prefix=api_v1_prefix)
app.include_router(teams.router, prefix=api_v1_prefix)
app.include_router(tasks.router, prefix=api_v1_prefix)
app.include_router(submissions.router, prefix=api_v1_prefix)
app.include_router(announcements.router, prefix=api_v1_prefix)
app.include_router(events.router, prefix=api_v1_prefix)
app.include_router(dashboard.router, prefix=api_v1_prefix)
app.include_router(domains.router, prefix=api_v1_prefix)
app.include_router(email_logs.router, prefix=api_v1_prefix)
app.include_router(sessions.router, prefix=api_v1_prefix)
app.include_router(badges.router, prefix=api_v1_prefix)
app.include_router(admins.router, prefix=api_v1_prefix)
app.include_router(settings_router.router, prefix=api_v1_prefix)
app.include_router(curriculum.router, prefix=api_v1_prefix)
app.include_router(audit_logs.router, prefix=api_v1_prefix)


@app.get("/api/health")
def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "aws-community-hub-api", "version": "1.1.0"}


@app.get("/")
def root():
    return {
        "message": "AWS SBGL-LGU Community Hub API is running",
        "docs": "/docs",
        "health": "/api/health",
    }

