"""Database engine, session, and Base configuration."""

import os
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

# Resolve relative SQLite paths strictly relative to backend directory to prevent split-brain DB files
db_url = settings.DATABASE_URL
if db_url.startswith("sqlite:///./"):
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    rel_file = db_url.replace("sqlite:///./", "")
    abs_db_path = os.path.join(backend_dir, rel_file)
    db_url = f"sqlite:///{abs_db_path}"

connect_args = {}
engine_kwargs = {"pool_pre_ping": True}

if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    # PostgreSQL / Supabase configuration:
    # 1. Enforce SSL encryption in transit
    # 2. Limit query execution time to 15 seconds to prevent serverless execution hangs
    connect_args = {
        "sslmode": "require",
        "options": "-c statement_timeout=15000",
    }
    # 3. In serverless lambdas connecting to Supavisor transaction pooler, NullPool eliminates
    #    stale/idle connection buildup across ephemeral container invocations.
    if settings.is_serverless or getattr(settings, "USE_NULL_POOL", True):
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs["pool_size"] = 2
        engine_kwargs["max_overflow"] = 3

engine = create_engine(db_url, connect_args=connect_args, **engine_kwargs)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """FastAPI dependency that yields a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
