"""Vercel Serverless Function entry point for FastAPI backend service.

Exports the FastAPI ASGI application as 'app' for Vercel's Python runtime.
Configures IS_SERVERLESS=true and ensures backend modules resolve cleanly.
"""

import os
import sys
from pathlib import Path

# Mark environment as serverless for configuration guards
os.environ.setdefault("IS_SERVERLESS", "true")

backend_dir = Path(__file__).resolve().parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.main import app

__all__ = ["app"]

