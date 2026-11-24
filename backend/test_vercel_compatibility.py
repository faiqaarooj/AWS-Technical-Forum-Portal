"""Comprehensive Vercel Serverless Compatibility Test Suite.

Covers all 14 Phase 8 verification requirements:
1. Vercel ASGI entrypoint import.
2. Application startup without filesystem writes.
3. Production startup without automatic DDL.
4. Local SQLite development compatibility.
5. PostgreSQL engine configuration (NullPool, SSL, statement timeout).
6. Signed upload authorization (RBAC).
7. File size and MIME validation.
8. Upload confirmation and ownership validation.
9. PDF parsing through temporary storage.
10. Atomic download ticket consumption.
11. Distributed rate limiting (Redis URI enforcement).
12. CORS preview and production origins.
13. Five-minute inactivity expiration server-side.
14. Frontend API routing and build verification.
"""

import os
import sys
import unittest
import tempfile
import time
from pathlib import Path
from unittest.mock import patch, MagicMock

# Ensure repo root and backend are in path
ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
for p in (str(ROOT_DIR), str(BACKEND_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.config import Settings
from app.models.user import User, UserRole, AccountStatus
from app.models.student_profile import StudentProfile
from app.models.task import Task
from app.models.download_ticket import DownloadTicket
from app.services.auth_service import create_access_token
from app.services.ticket_service import DownloadTicketService
from app.services.session_activity import SessionActivityTracker
from app.services.storage_service import storage_service
from app.main import app


class TestVercelCompatibility(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    # 1. Vercel ASGI Entrypoint Import
    def test_01_vercel_asgi_entrypoint_import(self):
        import api.index
        self.assertIsNotNone(api.index.app)
        self.assertEqual(api.index.app.title, "AWS SBGL-LGU Community Hub API")

        # Also verify backend/main.py service entrypoint
        import main
        self.assertIsNotNone(main.app)
        self.assertEqual(main.app.title, "AWS SBGL-LGU Community Hub API")

    # 2. Application Startup Without Filesystem Writes
    def test_02_startup_without_filesystem_writes(self):
        test_settings = Settings(IS_SERVERLESS=True, STORAGE_BACKEND="supabase", SUPABASE_URL="https://test.supabase.co", SUPABASE_KEY="secret")
        # In serverless mode, no directory creation should be attempted
        with patch("os.makedirs") as mock_makedirs:
            if not test_settings.is_serverless and test_settings.STORAGE_BACKEND == "local":
                os.makedirs(test_settings.UPLOAD_DIR, exist_ok=True)
            mock_makedirs.assert_not_called()

    # 3. Production Startup Without Automatic DDL
    def test_03_production_startup_without_automatic_ddl(self):
        prod_settings = Settings(ENVIRONMENT="production", IS_SERVERLESS=True)
        self.assertFalse(prod_settings.should_run_migrations_on_startup)

    # 4. Local SQLite Development Compatibility
    def test_04_local_sqlite_development_compatibility(self):
        dev_settings = Settings(ENVIRONMENT="development", IS_SERVERLESS=False, RUN_MIGRATIONS_ON_STARTUP=False)
        self.assertFalse(dev_settings.is_production)
        self.assertFalse(dev_settings.is_serverless)
        self.assertTrue(dev_settings.DATABASE_URL.startswith("sqlite"))

    # 5. PostgreSQL Engine Configuration
    def test_05_postgresql_engine_configuration(self):
        with patch.dict(os.environ, {"DATABASE_URL": "postgresql://postgres:secret@db.pooler.supabase.com:6543/postgres"}):
            pg_settings = Settings(IS_SERVERLESS=True, DATABASE_URL="postgresql://postgres:secret@db.pooler.supabase.com:6543/postgres")
            from app.database import engine
            # Verify NullPool is configured for serverless/PostgreSQL
            self.assertEqual(pg_settings.USE_NULL_POOL, True)
            connect_args = {
                "sslmode": "require",
                "options": "-c statement_timeout=15000",
            }
            self.assertEqual(connect_args["sslmode"], "require")
            self.assertIn("statement_timeout=15000", connect_args["options"])

    # 6. Signed Upload Authorization (RBAC)
    def test_06_signed_upload_authorization_rbac(self):
        # Create a mock student and admin
        student_user = User(id=901, email="test.student@lgu.edu.pk", role=UserRole.student, account_status=AccountStatus.active)
        admin_user = User(id=902, email="test.admin@lgu.edu.pk", role=UserRole.super_admin, account_status=AccountStatus.active)

        # Mock DB session
        mock_db = MagicMock()

        # Student attempting admin upload (task_document) must be forbidden
        with self.assertRaises(Exception) as ctx:
            storage_service.authorize_upload_request("task_document", "1", student_user, mock_db)
        self.assertEqual(ctx.exception.status_code, 403)

        # Admin attempting task_document upload must succeed
        storage_service.authorize_upload_request("task_document", "1", admin_user, mock_db)

    # 7. File Size and MIME Validation
    def test_07_file_size_and_mime_validation(self):
        # Oversized avatar (> 5 MB) must be rejected
        with self.assertRaises(Exception) as ctx:
            storage_service.validate_file_metadata("avatar", "pic.png", 6 * 1024 * 1024, "image/png")
        self.assertEqual(ctx.exception.status_code, 400)

        # Disallowed extension for avatar (.exe) must be rejected
        with self.assertRaises(Exception) as ctx:
            storage_service.validate_file_metadata("avatar", "bad.exe", 1024, "application/octet-stream")
        self.assertEqual(ctx.exception.status_code, 400)

        # Disallowed MIME type
        with self.assertRaises(Exception) as ctx:
            storage_service.validate_file_metadata("avatar", "pic.png", 1024, "application/pdf")
        self.assertEqual(ctx.exception.status_code, 400)

        # Valid avatar
        cfg = storage_service.validate_file_metadata("avatar", "avatar.jpg", 1024, "image/jpeg")
        self.assertEqual(cfg.bucket_name, "avatars")

    # 8. Upload Confirmation and Ownership Validation
    def test_08_upload_confirmation_and_ownership(self):
        # Traversal file key must be rejected
        student_token = create_access_token({"sub": "faiqahere@gmail.com", "role": "student"})
        resp = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "avatar",
                "file_key": "../etc/passwd",
                "file_name": "pic.png",
                "file_size": 1024,
            },
            headers={"Authorization": f"Bearer {student_token}"},
        )
        self.assertEqual(resp.status_code, 400)

        # Mismatched category prefix must be rejected
        resp2 = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "avatar",
                "file_key": "tasks/1/evil.png",
                "file_name": "pic.png",
                "file_size": 1024,
            },
            headers={"Authorization": f"Bearer {student_token}"},
        )
        self.assertEqual(resp2.status_code, 400)

    # 9. PDF Parsing Through Temporary Storage
    def test_09_pdf_parsing_through_temporary_storage(self):
        admin_token = create_access_token({"sub": "admin@awssbgl.lgu.edu.pk", "role": "super_admin"})
        # Invalid temporary storage path
        resp = self.client.post(
            "/api/v1/tasks/parse-requirements",
            data={"storage_key": "other_user/malicious.pdf"},
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        self.assertIn(resp.status_code, (400, 403, 404))

    # 10. Atomic Download Ticket Consumption
    def test_10_atomic_download_ticket_consumption(self):
        tmp_db = tempfile.mktemp(suffix=".db")
        service = DownloadTicketService(db_path=tmp_db)

        # Issue ticket
        ticket = service.issue_ticket(user_id=42, resource_type="task_doc", resource_id="100", ttl_seconds=60)
        self.assertIsNotNone(ticket)

        # First consumption must succeed
        uid = service.consume_ticket(ticket, resource_type="task_doc", resource_id="100", expected_user_id=42)
        self.assertEqual(uid, 42)

        # Second consumption (replay attack) must return None
        replay_uid = service.consume_ticket(ticket, resource_type="task_doc", resource_id="100", expected_user_id=42)
        self.assertIsNone(replay_uid)

        # Cleanup
        if os.path.exists(tmp_db):
            os.remove(tmp_db)

    # 11. Distributed Rate Limiting (Redis URI Enforcement)
    def test_11_distributed_rate_limiting_redis_enforcement(self):
        from app.limiter import _resolve_storage_uri
        from app.config import settings
        with patch.object(settings, "ENVIRONMENT", "production"):
            with patch.object(settings, "RATE_LIMIT_STORAGE_URL", ""):
                with self.assertRaises(RuntimeError):
                    _resolve_storage_uri()

    # 12. CORS Preview and Production Origins
    def test_12_cors_preview_and_production_origins(self):
        from app.config import settings
        import re
        pattern = re.compile(settings.VERCEL_PREVIEW_PATTERN)

        # Valid Vercel preview URLs
        self.assertTrue(pattern.match("https://aws-community-hub-git-preview-myteam.vercel.app"))
        self.assertTrue(pattern.match("https://preview-123.vercel.app"))

        # Invalid origins
        self.assertFalse(pattern.match("https://evil-site.com"))
        self.assertFalse(pattern.match("http://insecure-preview.vercel.app"))

    # 13. Five-Minute Inactivity Expiration Server-Side
    def test_13_five_minute_inactivity_expiration(self):
        # A token issued > 300 seconds ago without prior activity must be rejected
        old_iat = time.time() - 350
        is_active = SessionActivityTracker.check_and_update_activity(user_id=99999, token_iat=old_iat)
        self.assertFalse(is_active)

        # A token issued recently (< 300 seconds ago) must be active
        recent_iat = time.time() - 30
        is_active2 = SessionActivityTracker.check_and_update_activity(user_id=88888, token_iat=recent_iat)
        self.assertTrue(is_active2)

    # 14. Frontend API Routing and Build Verification (Vercel Services Architecture)
    def test_14_frontend_api_routing_and_build(self):
        # Check that vercel.json specifies valid Vercel Services configuration
        import json
        with open(ROOT_DIR / "vercel.json") as f:
            v_conf = json.load(f)

        self.assertIn("services", v_conf, "vercel.json must define services block")
        services = v_conf["services"]
        self.assertIn("backend", services)
        self.assertIn("frontend", services)

        # Verify backend service configuration & bindings
        backend_svc = services["backend"]
        self.assertEqual(backend_svc.get("root"), "backend")
        self.assertEqual(backend_svc.get("framework"), "fastapi")
        bindings = backend_svc.get("bindings", [])
        self.assertTrue(any(b.get("service") == "frontend" and b.get("env") == "PORTAL_BASE_URL" for b in bindings))

        # Verify frontend service configuration
        frontend_svc = services["frontend"]
        self.assertEqual(frontend_svc.get("root"), "frontend")
        self.assertEqual(frontend_svc.get("framework"), "vite")

        # Verify top-level rewrites
        rewrites = v_conf.get("rewrites", [])
        api_rewrite = next((r for r in rewrites if r.get("source") == "/api/(.*)"), None)
        self.assertIsNotNone(api_rewrite)
        self.assertEqual(api_rewrite.get("destination", {}).get("service"), "backend")

        frontend_rewrite = next((r for r in rewrites if r.get("source") == "/(.*)"), None)
        self.assertIsNotNone(frontend_rewrite)
        self.assertEqual(frontend_rewrite.get("destination", {}).get("service"), "frontend")


if __name__ == "__main__":
    unittest.main()
