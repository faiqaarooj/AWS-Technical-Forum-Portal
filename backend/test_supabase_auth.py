"""Test suite for Supabase Auth integration and route protection."""

import unittest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.services.auth_service import hash_password, create_access_token
from app.services.session_activity import session_activity_tracker
from app.main import app

TEST_DB_URL = "sqlite:///:memory:"

class TestSupabaseAuth(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            TEST_DB_URL,
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)
        Base.metadata.create_all(bind=cls.engine)

        # Seed test data
        db = cls.TestingSessionLocal()
        cls.domain = Domain(name="Cloud Computing", code="cloud", description="Cloud dev")
        db.add(cls.domain)
        db.flush()

        cls.super_admin = User(
            email="admin@awssbgl.lgu.edu.pk",
            full_name="Faiqa Arooj",
            role=UserRole.super_admin,
            account_status=AccountStatus.active,
            hashed_password=hash_password("SuperSecret123!"),
            auth_uid="5e272a4e-2140-4fa4-8c50-0b5f5bd2843d",
        )
        cls.student = User(
            email="faiqahere@gmail.com",
            full_name="Faiqa Arooj",
            role=UserRole.student,
            account_status=AccountStatus.active,
            hashed_password=hash_password("StudentSecret123!"),
            auth_uid="88a0eb47-861d-4f8d-a38b-4cd94f332dec",
        )
        cls.disabled_user = User(
            email="disabled.student@test.com",
            full_name="Disabled User",
            role=UserRole.student,
            account_status=AccountStatus.disabled,
            hashed_password=hash_password("Disabled123!"),
            auth_uid="disabled-uuid-1234",
        )
        db.add_all([cls.super_admin, cls.student, cls.disabled_user])
        db.commit()

        db.add(DomainMembership(
            user_id=cls.student.id,
            domain_id=cls.domain.id,
            status=MembershipStatus.active,
            role=DomainRole.member,
        ))
        db.commit()

        cls.student_id = cls.student.id
        cls.super_admin_id = cls.super_admin.id
        cls.disabled_id = cls.disabled_user.id
        db.close()

        def override_get_db():
            db_session = cls.TestingSessionLocal()
            try:
                yield db_session
            finally:
                db_session.close()

        app.dependency_overrides[get_db] = override_get_db
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=cls.engine)

    def setUp(self):
        # Reset session activity for clean runs
        if hasattr(self, 'student_id'):
            session_activity_tracker.clear_activity(self.student_id)
        if hasattr(self, 'super_admin_id'):
            session_activity_tracker.clear_activity(self.super_admin_id)

    @patch("app.services.auth_service.verify_supabase_token")
    def test_supabase_token_authenticates_me_endpoint(self, mock_verify):
        mock_verify.return_value = {
            "sub": "88a0eb47-861d-4f8d-a38b-4cd94f332dec",
            "email": "faiqahere@gmail.com",
        }

        headers = {"Authorization": "Bearer fake-supabase-jwt-token"}
        resp = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["email"], "faiqahere@gmail.com")
        self.assertEqual(data["role"], "student")
        self.assertEqual(data["full_name"], "Faiqa Arooj")

    @patch("app.services.auth_service.verify_supabase_token")
    def test_supabase_token_links_unlinked_auth_uid(self, mock_verify):
        db = self.TestingSessionLocal()
        new_user = User(
            email="unlinked.student@test.com",
            full_name="Unlinked Student",
            role=UserRole.student,
            account_status=AccountStatus.active,
            hashed_password=hash_password("Pass123!"),
            auth_uid=None,
        )
        db.add(new_user)
        db.commit()
        db.close()

        mock_verify.return_value = {
            "sub": "newly-created-supabase-uuid-9999",
            "email": "unlinked.student@test.com",
        }

        headers = {"Authorization": "Bearer fake-supabase-jwt-token"}
        resp = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(resp.status_code, 200)

        # Verify auth_uid was updated in database
        db = self.TestingSessionLocal()
        refreshed = db.query(User).filter(User.email == "unlinked.student@test.com").first()
        self.assertEqual(refreshed.auth_uid, "newly-created-supabase-uuid-9999")
        db.close()

    @patch("app.services.auth_service.verify_supabase_token")
    def test_disabled_account_with_valid_supabase_token_is_forbidden(self, mock_verify):
        mock_verify.return_value = {
            "sub": "disabled-uuid-1234",
            "email": "disabled.student@test.com",
        }

        headers = {"Authorization": "Bearer fake-supabase-jwt-token"}
        resp = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(resp.status_code, 403)
        self.assertIn("disabled", resp.json()["detail"].lower())

    def test_missing_token_returns_unauthorized(self):
        resp = self.client.get("/api/v1/auth/me")
        self.assertEqual(resp.status_code, 401)

    @patch("app.services.auth_service.verify_supabase_token")
    def test_protected_admin_routes_reject_student_supabase_token(self, mock_verify):
        mock_verify.return_value = {
            "sub": "88a0eb47-861d-4f8d-a38b-4cd94f332dec",
            "email": "faiqahere@gmail.com",
        }

        headers = {"Authorization": "Bearer student-supabase-jwt"}
        # Attempt to access an admin-only endpoint: GET /audit-logs
        resp = self.client.get("/api/v1/audit-logs", headers=headers)
        self.assertEqual(resp.status_code, 403)

    @patch("app.services.auth_service.verify_supabase_token")
    def test_super_admin_supabase_token_allows_admin_route(self, mock_verify):
        mock_verify.return_value = {
            "sub": "5e272a4e-2140-4fa4-8c50-0b5f5bd2843d",
            "email": "admin@awssbgl.lgu.edu.pk",
        }

        headers = {"Authorization": "Bearer super-admin-supabase-jwt"}
        resp = self.client.get("/api/v1/audit-logs", headers=headers)
        self.assertIn(resp.status_code, (200, 204))

    def test_legacy_jwt_fallback_still_works(self):
        token = create_access_token(
            data={"sub": "faiqahere@gmail.com", "role": "student", "id": self.student_id}
        )
        headers = {"Authorization": f"Bearer {token}"}
        resp = self.client.get("/api/v1/auth/me", headers=headers)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["email"], "faiqahere@gmail.com")


if __name__ == "__main__":
    unittest.main()
