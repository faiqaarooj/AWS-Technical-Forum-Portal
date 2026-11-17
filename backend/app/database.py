"""Database engine, session, and Base configuration."""

import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base
from app.config import settings

# Resolve relative SQLite paths strictly relative to backend directory to prevent split-brain DB files
db_url = settings.DATABASE_URL
if db_url.startswith("sqlite:///./"):
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    rel_file = db_url.replace("sqlite:///./", "")
    abs_db_path = os.path.join(backend_dir, rel_file)
    db_url = f"sqlite:///{abs_db_path}"

# Use connect_args for SQLite thread safety; skip for PostgreSQL
connect_args = {}
if db_url.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(db_url, connect_args=connect_args, pool_pre_ping=True)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    """FastAPI dependency that yields a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
