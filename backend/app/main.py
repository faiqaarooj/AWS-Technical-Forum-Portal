"""Main FastAPI application entry point."""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os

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
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: ensure tables exist and Firebase is initialized
    Base.metadata.create_all(bind=engine)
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

