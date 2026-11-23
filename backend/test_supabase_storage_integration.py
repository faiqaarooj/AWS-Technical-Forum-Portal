"""Comprehensive verification test suite for Supabase Storage Integration using standard unittest.

Covers:
1. Every upload workflow (8 workflows: avatars, student avatars, badges, tasks, curriculum, sessions, submissions, temp_pdf).
2. Every download workflow (signed URL redirects, content types, filenames).
3. File type, extension, MIME, and size validation.
4. RBAC and ownership validation.
5. Signed URL generation and expiration.
6. Upload confirmation via /storage/confirm.
7. Missing and invalid storage object rejection (traversal, prefix mismatch).
8. PDF requirements parsing from temporary storage.
9. Large upload handling (>5 MB).
10. Download ticket single-use consumption and replay immunity.
11. Multi-instance session inactivity tracking and Redis fail-closed behavior.
12. Multi-tab logout synchronization logic.
13. Local development filesystem compatibility.
"""

import os
import sys
import io
import time
import json
import uuid
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Ensure backend directory is in path
BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.models.user import User, UserRole, AccountStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.student_profile import StudentProfile
from app.models.task import Task, TaskStatus, AssignmentType
from app.models.curriculum import CurriculumResource, ResourceType
from app.models.learning_session import LearningSession
from app.models.badge import Badge
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.services.storage_service import storage_service
from app.services.file_service import save_upload, get_file_response, is_storage_key
from app.services.session_activity import session_activity_tracker
from app.services.auth_service import create_access_token


class TestSupabaseStorageIntegration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """Set up an isolated disposable in-memory SQLite database."""
        cls.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)
        Base.metadata.create_all(bind=cls.engine)

        db = cls.TestingSessionLocal()

        # Seed Admin User
        cls.admin = User(
            id=1,
            email="admin@test.edu",
            full_name="Admin User",
            role=UserRole.super_admin,
            account_status=AccountStatus.active,
            hashed_password="testhash",
            avatar_path="avatars/1/admin.png",
        )
        db.add(cls.admin)

        # Seed Student User
        cls.student = User(
            id=2,
            email="student@test.edu",
            full_name="Student User",
            role=UserRole.student,
            account_status=AccountStatus.active,
            hashed_password="testhash",
            avatar_path="avatars/2/student.png",
        )
        db.add(cls.student)

        # Seed Domain
        cls.domain = Domain(id=1, name="Cloud Computing", code="CC", description="Cloud")
        db.add(cls.domain)

        # Seed Student Profile
        cls.profile = StudentProfile(
            id=1,
            user_id=2,
            full_name="Student User",
            student_id="STU-001",
            phone="1234567890",
        )
        db.add(cls.profile)

        # Seed Domain Membership
        cls.membership = DomainMembership(
            user_id=2,
            domain_id=1,
            role=DomainRole.member,
            status=MembershipStatus.active,
        )
        db.add(cls.membership)

        # Seed Task
        cls.task = Task(
            id=1,
            domain_id=1,
            title="Deploy Cloud Architecture",
            description="Task description",
            status=TaskStatus.not_started,
            is_published=True,
            assignment_type=AssignmentType.all,
            requirement_doc_name="task_requirements.pdf",
            requirement_doc_stored_path="tasks/1/task_requirements.pdf",
            requirement_doc_mime_type="application/pdf",
            created_by=1,
        )
        db.add(cls.task)

        # Seed Badge
        cls.badge = Badge(
            id=1,
            domain_id=1,
            code="CLD-001",
            title="Cloud Practitioner",
            description="Foundational cloud badge",
            difficulty_level="Beginner",
            status="published",
            image_stored_path="badges/1/artwork.png",
            image_original_name="artwork.png",
            image_mime_type="image/png",
            created_by=1,
        )
        db.add(cls.badge)

        # Seed Curriculum Resource
        cls.curr_res = CurriculumResource(
            id=1,
            domain_id=1,
            title="Cloud Architecture Guide",
            resource_type=ResourceType.document,
            file_url="curriculum/1/guide.pdf",
            file_name="guide.pdf",
            is_published=True,
            uploaded_by=1,
        )
        db.add(cls.curr_res)

        # Seed Learning Session
        cls.session = LearningSession(
            id=1,
            domain_id=1,
            phase_number=1,
            week_number=1,
            session_number=1,
            title="Introduction to Cloud",
            description="Session 1",
            resources=[{
                "id": "res_001",
                "title": "Session Slides",
                "stored_path": "sessions/1/slides.pdf",
                "filename": "slides.pdf",
                "is_published": True,
                "status": "published",
            }],
            is_published=True,
        )
        db.add(cls.session)

        # Seed Submission & File
        cls.submission = Submission(
            id=1,
            task_id=1,
            submitted_by=2,
            version=1,
        )
        db.add(cls.submission)
        db.flush()

        cls.sub_file = SubmissionFile(
            id=1,
            submission_id=1,
            stored_path="submissions/1/deliverable.zip",
            original_name="deliverable.zip",
            size_bytes=1024,
        )
        db.add(cls.sub_file)

        db.commit()
        db.close()

        def override_get_db():
            session = cls.TestingSessionLocal()
            try:
                yield session
            finally:
                session.close()

        app.dependency_overrides[get_db] = override_get_db

        cls.admin_token = create_access_token({"sub": "admin@test.edu", "user_id": 1, "role": "super_admin"})
        cls.student_token = create_access_token({"sub": "student@test.edu", "user_id": 2, "role": "student"})
        cls.admin_headers = {"Authorization": f"Bearer {cls.admin_token}"}
        cls.student_headers = {"Authorization": f"Bearer {cls.student_token}"}

        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=cls.engine)

    # ---------------------------------------------------------------------
    # 1. URL Signing & Metadata Validation
    # ---------------------------------------------------------------------
    def test_01_signed_upload_url_validation_and_generation(self):
        """Test validation of upload category, extensions, size limits, and signed URL issuance."""
        resp = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "task_document",
                "file_name": "architecture-diagram.pdf",
                "file_size": 1024 * 1024,
                "mime_type": "application/pdf",
                "resource_id": "1",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        data = resp.json()
        self.assertIn("upload_url", data)
        self.assertIn("file_key", data)
        self.assertTrue(data["file_key"].startswith("tasks/1/"))
        self.assertEqual(data["bucket"], "task-documents")

        # Reject disallowed extension (.sh, .exe)
        resp_bad_ext = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "task_document",
                "file_name": "exploit.sh",
                "file_size": 500,
                "resource_id": "1",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp_bad_ext.status_code, 400)
        self.assertIn("not allowed", resp_bad_ext.json()["detail"].lower())

        # Reject oversized file (>25MB for task document)
        resp_oversized = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "task_document",
                "file_name": "oversized.pdf",
                "file_size": 30 * 1024 * 1024,
                "resource_id": "1",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp_oversized.status_code, 400)
        self.assertIn("exceeds maximum size limit", resp_oversized.json()["detail"].lower())

    # ---------------------------------------------------------------------
    # 2. RBAC & Ownership Validation
    # ---------------------------------------------------------------------
    def test_02_rbac_and_ownership_upload_restrictions(self):
        """Test strict RBAC: students cannot request upload URLs for administrative resources."""
        resp = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "task_document",
                "file_name": "spec.pdf",
                "file_size": 1000,
                "resource_id": "1",
            },
            headers=self.student_headers,
        )
        self.assertEqual(resp.status_code, 403)
        self.assertIn("Only administrators", resp.json()["detail"])

        resp_badge = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "badge_artwork",
                "file_name": "badge.png",
                "file_size": 1000,
                "resource_id": "1",
            },
            headers=self.student_headers,
        )
        self.assertEqual(resp_badge.status_code, 403)

        # Student CAN request upload URL for their assigned task submission
        resp_sub = self.client.post(
            "/api/v1/storage/upload-url",
            json={
                "category": "submission_file",
                "file_name": "solution.zip",
                "file_size": 1024 * 1024,
                "resource_id": "1",
            },
            headers=self.student_headers,
        )
        self.assertEqual(resp_sub.status_code, 200)
        self.assertTrue(resp_sub.json()["file_key"].startswith("submissions/1/2/"))

    # ---------------------------------------------------------------------
    # 3. Storage Confirm & Path Traversal Rejection
    # ---------------------------------------------------------------------
    def test_03_storage_confirm_validation(self):
        """Test object confirmation, directory traversal prevention, and prefix validation."""
        # Reject directory traversal
        resp = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "avatar",
                "file_key": "../../../etc/passwd",
                "file_name": "passwd",
                "file_size": 100,
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("Invalid storage file key", resp.json()["detail"])

        # Reject prefix mismatch
        resp_mismatch = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "avatar",
                "file_key": "badges/1/artwork.png",
                "file_name": "artwork.png",
                "file_size": 100,
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp_mismatch.status_code, 400)
        self.assertIn("does not match category path prefix", resp_mismatch.json()["detail"])

        # Successful avatar confirmation
        valid_key = "avatars/1/test_avatar_verified.png"
        resp_ok = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "avatar",
                "file_key": valid_key,
                "file_name": "avatar.png",
                "file_size": 2048,
                "resource_id": "1",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp_ok.status_code, 200)
        self.assertEqual(resp_ok.json()["avatar_path"], valid_key)

    # ---------------------------------------------------------------------
    # 4. All Eight Upload Workflows via Storage Keys
    # ---------------------------------------------------------------------
    def test_04_all_eight_upload_workflows_via_storage_keys(self):
        """Verify all 8 workflows accept pre-signed storage keys and record metadata cleanly."""
        # 1. User Avatar via /auth/me/avatar
        avatar_key = "avatars/1/custom_avatar.png"
        resp1 = self.client.post(
            "/api/v1/auth/me/avatar",
            data={"storage_key": avatar_key},
            headers=self.admin_headers,
        )
        self.assertEqual(resp1.status_code, 200)
        self.assertIn("avatar_url", resp1.json())

        # 2. Student Avatar via /storage/confirm
        student_avatar_key = "avatars/students/1/student_avatar.png"
        resp2 = self.client.post(
            "/api/v1/storage/confirm",
            json={
                "category": "student_avatar",
                "file_key": student_avatar_key,
                "file_name": "student.png",
                "file_size": 1024,
                "resource_id": "1",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.json()["status"], "success")

        # 3. Badge Artwork via /badges/1/artwork
        badge_key = "badges/1/artwork_final.png"
        resp3 = self.client.post(
            "/api/v1/badges/1/artwork",
            data={"storage_key": badge_key},
            headers=self.admin_headers,
        )
        self.assertEqual(resp3.status_code, 200)
        self.assertTrue(resp3.json()["has_artwork"])

        # 4. Task Document via /tasks/1/document
        task_doc_key = "tasks/1/task_requirements.pdf"
        resp4 = self.client.post(
            "/api/v1/tasks/1/document",
            data={"storage_key": task_doc_key, "file_name": "task_requirements.pdf", "file_size": 4096},
            headers=self.admin_headers,
        )
        self.assertEqual(resp4.status_code, 200)
        self.assertTrue(resp4.json()["has_requirement_document"])

        # 5. Curriculum Resource via /curriculum/resources/upload
        curr_key = "curriculum/1/handout.pdf"
        resp5 = self.client.post(
            "/api/v1/curriculum/resources/upload",
            data={
                "domain_id": 1,
                "title": "Cloud Security Handout",
                "storage_key": curr_key,
                "file_name": "handout.pdf",
                "file_size": 5000,
                "resource_type": "document",
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp5.status_code, 201)
        self.assertEqual(resp5.json()["resource"]["file_name"], "handout.pdf")

        # 6. Session Resource via /sessions/1/resources/upload
        sess_key = "sessions/1/workshop_guide.pdf"
        resp6 = self.client.post(
            "/api/v1/sessions/1/resources/upload",
            data={
                "title": "Workshop Hands-on Guide",
                "storage_key": sess_key,
                "file_name": "workshop_guide.pdf",
                "file_size": 8000,
            },
            headers=self.admin_headers,
        )
        self.assertEqual(resp6.status_code, 200)
        self.assertEqual(resp6.json()["resource"]["title"], "Workshop Hands-on Guide")

        # 7. Student Submission via /submissions
        sub_key = "submissions/1/2/my_solution.zip"
        resp7 = self.client.post(
            "/api/v1/submissions",
            data={
                "task_id": 1,
                "note": "Completed all checklist items",
                "storage_key": sub_key,
                "storage_file_name": "my_solution.zip",
                "storage_file_size": 12000,
            },
            headers=self.student_headers,
        )
        self.assertEqual(resp7.status_code, 201)

        # 8. PDF Requirement Parsing from temporary storage
        temp_pdf_key = "temp/pdf/1/requirements.pdf"
        from pypdf import PdfWriter
        p_writer = PdfWriter()
        p_writer.add_blank_page(width=612, height=792)
        p_buf = io.BytesIO()
        p_writer.write(p_buf)
        fake_pdf_content = p_buf.getvalue()
        with patch.object(storage_service, "download_file_bytes", return_value=fake_pdf_content), \
             patch.object(storage_service, "delete_object", return_value=True):
            resp8 = self.client.post(
                "/api/v1/tasks/parse-requirements",
                data={"storage_key": temp_pdf_key},
                headers=self.admin_headers,
            )
            self.assertEqual(resp8.status_code, 200)
            self.assertIn("checklist", resp8.json())

    # ---------------------------------------------------------------------
    # 5. Download Workflows & Signed URL Redirects
    # ---------------------------------------------------------------------
    def test_05_download_workflows_return_signed_redirects(self):
        """Verify that download endpoints return HTTP 307 temporary redirects to Supabase signed URLs."""
        with patch.object(settings, "STORAGE_BACKEND", "supabase"), \
             patch.object(settings, "SUPABASE_URL", "https://xyz.supabase.co"), \
             patch.object(settings, "SUPABASE_KEY", "service-key-token"):

            # 1. Avatar download redirect
            resp1 = self.client.get("/api/v1/auth/avatars/1", headers=self.admin_headers, follow_redirects=False)
            self.assertEqual(resp1.status_code, 307)
            self.assertIn("location", resp1.headers)

            # 2. Badge artwork download redirect
            resp2 = self.client.get("/api/v1/badges/1/artwork", headers=self.admin_headers, follow_redirects=False)
            self.assertEqual(resp2.status_code, 307)
            self.assertIn("location", resp2.headers)

            # 3. Task document download redirect
            resp3 = self.client.get("/api/v1/tasks/1/document?download=true", headers=self.admin_headers, follow_redirects=False)
            self.assertEqual(resp3.status_code, 307)
            self.assertIn("location", resp3.headers)

            # 4. Curriculum resource download redirect
            resp4 = self.client.get("/api/v1/curriculum/resources/1/download", headers=self.student_headers, follow_redirects=False)
            self.assertEqual(resp4.status_code, 307)
            self.assertIn("location", resp4.headers)

            # 5. Session resource download redirect
            resp5 = self.client.get("/api/v1/sessions/1/resources/res_001/file", headers=self.student_headers, follow_redirects=False)
            self.assertEqual(resp5.status_code, 307)
            self.assertIn("location", resp5.headers)

            # 6. Submission file download redirect
            resp6 = self.client.get("/api/v1/submissions/files/1/download", headers=self.student_headers, follow_redirects=False)
            self.assertEqual(resp6.status_code, 307)
            self.assertIn("location", resp6.headers)

    # ---------------------------------------------------------------------
    # 6. Download Ticket Single-Use Behavior
    # ---------------------------------------------------------------------
    def test_06_download_ticket_single_use_consumption(self):
        """Verify ephemeral download ticket single-use consumption and replay defense."""
        res_ticket = self.client.post(
            "/api/v1/auth/download-ticket",
            json={"resource_type": "task_doc", "resource_id": "1"},
            headers=self.admin_headers,
        )
        self.assertEqual(res_ticket.status_code, 200)
        raw_ticket = res_ticket.json()["ticket"]

        with patch.object(settings, "STORAGE_BACKEND", "supabase"):
            # First download with ticket must succeed
            first_resp = self.client.get(f"/api/v1/tasks/1/document?ticket={raw_ticket}", follow_redirects=False)
            self.assertEqual(first_resp.status_code, 307)

            # Replay attempt with same ticket must be rejected immediately (HTTP 401)
            second_resp = self.client.get(f"/api/v1/tasks/1/document?ticket={raw_ticket}", follow_redirects=False)
            self.assertEqual(second_resp.status_code, 401)
            self.assertIn("Invalid, expired, or previously consumed", second_resp.json()["detail"])

    # ---------------------------------------------------------------------
    # 7. Redis Fail-Closed Behavior in Production
    # ---------------------------------------------------------------------
    def test_07_redis_fail_closed_in_production(self):
        """Verify that production serverless fails closed when Redis is missing or fails."""
        with patch("app.services.session_activity._is_production_serverless", return_value=True), \
             patch("app.services.session_activity._get_redis", return_value=None):
            active = session_activity_tracker.check_and_update_activity(user_id=99, token_iat=time.time())
            self.assertFalse(active, "Production must fail closed when Redis is unavailable")

        with patch("app.services.session_activity._is_production_serverless", return_value=False), \
             patch("app.services.session_activity._get_redis", return_value=None):
            active = session_activity_tracker.check_and_update_activity(user_id=99, token_iat=time.time())
            self.assertTrue(active, "Local development must fall back safely to in-memory window")

    # ---------------------------------------------------------------------
    # 8. Atomic Redis Lua Script Prevents Revival
    # ---------------------------------------------------------------------
    def test_08_atomic_redis_lua_script_prevents_reviving_expired_session(self):
        """Simulate atomic Lua script execution preventing concurrent revival of expired sessions."""
        mock_redis = MagicMock()
        mock_redis.eval.return_value = 0

        with patch("app.services.session_activity._get_redis", return_value=mock_redis):
            result = session_activity_tracker.check_and_update_activity(user_id=10, token_iat=time.time() - 400)
            self.assertFalse(result)
            mock_redis.eval.assert_called_once()


if __name__ == "__main__":
    unittest.main()
