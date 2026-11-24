"""Main FastAPI application entry point."""

import sys
import os
from pathlib import Path

# Ensure backend directory is in sys.path regardless of execution working directory
_backend_dir = str(Path(__file__).resolve().parent.parent)
if _backend_dir not in sys.path:
    sys.path.insert(0, _backend_dir)

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi import _rate_limit_exceeded_handler
import json
import hashlib

from app.config import settings
from app.database import engine, Base
import app.models  # Ensure all models are registered with Base
from app.services.auth_service import init_firebase
from app.limiter import limiter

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
    storage,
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
            if "link_url" not in cols:
                conn.execute(text("ALTER TABLE announcements ADD COLUMN link_url VARCHAR(512)"))
            if "link_text" not in cols:
                conn.execute(text("ALTER TABLE announcements ADD COLUMN link_text VARCHAR(100)"))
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


def _ensure_phase3_resource_schema(target_engine=None):
    """Idempotent Phase 3B resource schema migration & deterministic legacy session resource ID backfill.
    - Adds uploaded_by to curriculum_resources.
    - Allows phase_number = NULL (genuinely standalone resources) and widens file_type to VARCHAR(150).
    - Supports both SQLite (atomic copy-verify-swap inside a transaction) and PostgreSQL (in-place ALTER).
    - Deterministically backfills missing `id` values on legacy learning_sessions.resources entries once.
    """
    eng = target_engine or engine
    inspector = inspect(eng)
    tables = set(inspector.get_table_names())
    dialect = eng.dialect.name

    with eng.begin() as conn:
        if "curriculum_resources" in tables:
            cols_info = {c["name"]: c for c in inspector.get_columns("curriculum_resources")}
            col_names = set(cols_info.keys())

            if "uploaded_by" not in col_names:
                conn.execute(text("ALTER TABLE curriculum_resources ADD COLUMN uploaded_by INTEGER"))
                col_names.add("uploaded_by")

            phase_col = cols_info.get("phase_number")
            phase_is_not_null = phase_col is not None and not phase_col.get("nullable", True)
            file_type_col = cols_info.get("file_type")
            file_type_len = getattr(file_type_col["type"], "length", None) if file_type_col else None
            needs_type_widen = file_type_len is not None and file_type_len < 150

            if phase_is_not_null or needs_type_widen:
                if dialect == "postgresql":
                    if phase_is_not_null:
                        conn.execute(text("ALTER TABLE curriculum_resources ALTER COLUMN phase_number DROP NOT NULL"))
                        conn.execute(text("ALTER TABLE curriculum_resources ALTER COLUMN phase_number DROP DEFAULT"))
                    if needs_type_widen:
                        conn.execute(text("ALTER TABLE curriculum_resources ALTER COLUMN file_type TYPE VARCHAR(150)"))
                elif dialect == "sqlite":
                    # Atomic SQLite schema evolution with strict row-count verification & transactional rollback
                    old_count = conn.execute(text("SELECT COUNT(*) FROM curriculum_resources")).scalar()
                    conn.execute(text("DROP TABLE IF EXISTS curriculum_resources__v3_tmp"))
                    conn.execute(
                        text(
                            """
                            CREATE TABLE curriculum_resources__v3_tmp (
                                id INTEGER NOT NULL PRIMARY KEY,
                                domain_id INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
                                phase_number INTEGER NULL,
                                week_number INTEGER NULL,
                                session_id INTEGER NULL REFERENCES learning_sessions(id) ON DELETE SET NULL,
                                title VARCHAR(255) NOT NULL,
                                description TEXT NULL,
                                resource_type VARCHAR(50) NOT NULL DEFAULT 'document',
                                file_url VARCHAR(512) NULL,
                                file_name VARCHAR(255) NULL,
                                file_type VARCHAR(150) NULL,
                                file_size_bytes BIGINT NULL,
                                external_url VARCHAR(512) NULL,
                                uploaded_by INTEGER NULL REFERENCES users(id) ON DELETE SET NULL,
                                is_mandatory BOOLEAN NOT NULL DEFAULT 1,
                                is_published BOOLEAN NOT NULL DEFAULT 1,
                                is_archived BOOLEAN NOT NULL DEFAULT 0,
                                order_index INTEGER NOT NULL DEFAULT 0,
                                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                            )
                            """
                        )
                    )
                    copy_cols = [
                        "id", "domain_id", "phase_number", "week_number", "session_id",
                        "title", "description", "resource_type", "file_url", "file_name",
                        "file_type", "file_size_bytes", "external_url", "uploaded_by",
                        "is_mandatory", "is_published", "is_archived", "order_index",
                        "created_at", "updated_at",
                    ]
                    cols_sql = ", ".join(copy_cols)
                    conn.execute(
                        text(
                            f"INSERT INTO curriculum_resources__v3_tmp ({cols_sql}) "
                            f"SELECT {cols_sql} FROM curriculum_resources"
                        )
                    )
                    new_count = conn.execute(text("SELECT COUNT(*) FROM curriculum_resources__v3_tmp")).scalar()
                    if new_count != old_count:
                        raise RuntimeError(
                            f"Migration integrity check failed for curriculum_resources: expected {old_count} rows, copied {new_count}"
                        )
                    conn.execute(text("DROP TABLE curriculum_resources"))
                    conn.execute(text("ALTER TABLE curriculum_resources__v3_tmp RENAME TO curriculum_resources"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_curriculum_resources_domain_id ON curriculum_resources (domain_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_curriculum_resources_session_id ON curriculum_resources (session_id)"))
                    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_curriculum_resources_uploaded_by ON curriculum_resources (uploaded_by)"))

        # Deterministic one-time backfill for legacy learning_sessions.resources entries missing an `id`
        if "learning_sessions" in tables:
            rows = conn.execute(text("SELECT id, resources FROM learning_sessions")).fetchall()
            backfilled_total = 0
            backfilled_details = []
            for sess_id, raw_res in rows:
                if not raw_res:
                    continue
                if isinstance(raw_res, str):
                    try:
                        res_list = json.loads(raw_res)
                    except Exception:
                        continue
                elif isinstance(raw_res, list):
                    res_list = list(raw_res)
                else:
                    continue

                changed = False
                new_list = []
                for idx, item in enumerate(res_list):
                    if isinstance(item, dict) and not item.get("id"):
                        entry = dict(item)
                        seed = f"legacy_session_res:{sess_id}:{idx}:{entry.get('title', '')}:{entry.get('url', '')}:{entry.get('stored_path', '')}"
                        stable_id = f"res_{hashlib.sha1(seed.encode('utf-8')).hexdigest()[:12]}"
                        entry["id"] = stable_id
                        if not entry.get("type"):
                            entry["type"] = "document" if entry.get("stored_path") else "link"
                        if not entry.get("status"):
                            entry["status"] = "published" if entry.get("is_published", True) is not False else "draft"
                        if "is_published" not in entry:
                            entry["is_published"] = entry["status"] == "published"
                        if "is_archived" not in entry:
                            entry["is_archived"] = False
                        new_list.append(entry)
                        changed = True
                        backfilled_total += 1
                        backfilled_details.append({"session_id": sess_id, "id": stable_id, "title": entry.get("title")})
                    else:
                        new_list.append(item)

                if changed:
                    conn.execute(
                        text("UPDATE learning_sessions SET resources = :res WHERE id = :sid"),
                        {"res": json.dumps(new_list), "sid": sess_id},
                    )

            if backfilled_total > 0 and "audit_logs" in tables:
                conn.execute(
                    text(
                        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details) "
                        "VALUES (NULL, 'BACKFILL_LEGACY_SESSION_RESOURCE_IDS', 'learning_session', NULL, :details)"
                    ),
                    {"details": json.dumps({"count": backfilled_total, "items": backfilled_details})},
                )


def _ensure_badge_management_schema():
    """Idempotent additive migration for dedicated Badge Management & Artwork columns."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "badges" not in tables:
        return

    cols = {c["name"] for c in inspector.get_columns("badges")}
    with engine.begin() as conn:
        if "category" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN category VARCHAR(100) NOT NULL DEFAULT 'Technical Milestone'"))
        if "skill_competency" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN skill_competency VARCHAR(255)"))
        if "criteria" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN criteria TEXT"))
        if "difficulty_level" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN difficulty_level VARCHAR(50) NOT NULL DEFAULT 'Beginner'"))
        if "status" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN status VARCHAR(32) NOT NULL DEFAULT 'published'"))
        if "image_stored_path" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN image_stored_path VARCHAR(500)"))
        if "image_original_name" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN image_original_name VARCHAR(255)"))
        if "image_mime_type" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN image_mime_type VARCHAR(100)"))
        if "image_size_bytes" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN image_size_bytes INTEGER"))
        if "image_updated_at" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN image_updated_at TIMESTAMP"))
        if "created_by" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN created_by INTEGER"))
        if "updated_by" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN updated_by INTEGER"))
        if "updated_at" not in cols:
            conn.execute(text("ALTER TABLE badges ADD COLUMN updated_at TIMESTAMP"))
            conn.execute(text("UPDATE badges SET updated_at = created_at WHERE updated_at IS NULL"))


def _ensure_task_document_columns():
    """Idempotent additive migration for persisted task requirement document metadata."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "tasks" not in tables:
        return

    cols = {c["name"] for c in inspector.get_columns("tasks")}
    with engine.begin() as conn:
        if "requirement_doc_stored_path" not in cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN requirement_doc_stored_path VARCHAR(500)"))
        if "requirement_doc_mime_type" not in cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN requirement_doc_mime_type VARCHAR(100)"))
        if "requirement_doc_size_bytes" not in cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN requirement_doc_size_bytes INTEGER"))


def _ensure_star_award_schema():
    """Idempotent additive migration for Phase/Week potential star-award configuration columns."""
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for tbl in ("curriculum_phases", "curriculum_weeks"):
            if tbl not in tables:
                continue
            cols = {c["name"] for c in inspector.get_columns(tbl)}
            if "star_award_enabled" not in cols:
                conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN star_award_enabled BOOLEAN NOT NULL DEFAULT 0"))
            if "star_award_scale" not in cols:
                conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN star_award_scale INTEGER DEFAULT 5"))
            if "star_award_criteria" not in cols:
                conn.execute(text(f"ALTER TABLE {tbl} ADD COLUMN star_award_criteria TEXT"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup validation: abort boot immediately if security settings are compromised in production
    settings.validate_security()

    # Startup validation: verify critical document parsing dependency is available
    try:
        import pypdf
    except ImportError as exc:
        raise RuntimeError(
            "Missing required PDF dependency 'pypdf'. Ensure 'pypdf==6.21.4' is installed."
        ) from exc

    # Startup: ensure tables exist and Firebase is initialized
    # Guard runtime DDL execution: skipped in serverless/production where migrations are handled by Alembic
    if settings.should_run_migrations_on_startup:
        Base.metadata.create_all(bind=engine)
        _ensure_user_avatar_columns()
        _ensure_phase1_schema_and_roles()
        _ensure_phase3_resource_schema()
        _ensure_badge_management_schema()
        _ensure_task_document_columns()
        _ensure_star_award_schema()

    init_firebase()

    # Avoid attempting to create directories on read-only serverless filesystems
    if not settings.is_serverless and settings.STORAGE_BACKEND == "local":
        os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    yield
    # Shutdown logic if any


app = FastAPI(
    title="AWS SBGL-LGU Community Hub API",
    description="Internal web portal for AWS Student Builder Group — Lahore Garrison University",
    version="1.1.0",
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

# SlowAPI rate limiter registration
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)

# CORS configuration — strictly allow configured origins; safely support scoped Vercel previews
cors_kwargs = {
    "allow_origins": settings.cors_origins_list,
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*"],
}
if getattr(settings, "ALLOW_VERCEL_PREVIEWS", True) and getattr(settings, "VERCEL_PREVIEW_PATTERN", None):
    cors_kwargs["allow_origin_regex"] = settings.VERCEL_PREVIEW_PATTERN

app.add_middleware(CORSMiddleware, **cors_kwargs)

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
app.include_router(storage.router, prefix=api_v1_prefix)


@app.get("/api/health")
def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "aws-community-hub-api", "version": "1.1.0"}


@app.get("/")
def root():
    return {
        "message": "AWS SBGL-LGU Community Hub API is running",
        "docs": "/api/docs",
        "health": "/api/health",
    }

