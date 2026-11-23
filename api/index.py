"""Vercel Python Serverless Function entry point.

Exports the FastAPI ASGI application as 'app' for Vercel's Python runtime.
Configures IS_SERVERLESS=true and ensures backend modules resolve cleanly.
"""

import os
import sys
from pathlib import Path

# Mark environment as serverless for configuration guards
os.environ.setdefault("IS_SERVERLESS", "true")

# Ensure repository root and backend directory are in sys.path
root_dir = Path(__file__).resolve().parent.parent
backend_dir = root_dir / "backend"

for directory in (str(backend_dir), str(root_dir)):
    if directory not in sys.path:
        sys.path.insert(0, directory)

from app.main import app

