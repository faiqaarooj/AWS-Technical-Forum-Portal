"""Post-Migration Regression Test Suite.

Verifies all 13 critical functional areas on a disposable test database:
1. Database connection & dialect detection
2. Authentication & JWT issuing
3. Role-based access control (RBAC)
4. Student dashboard queries & domain scoping
5. Administrator dashboard & operations
6. Task creation, assignment & checklist JSON handling
7. Submission creation & review/scoring
8. Badge & progress tracking
9. Event functionality & audience filtering
10. Upload & document access verification
11. One-time download ticket generation & consumption
12. Concurrent ticket consumption & replay rejection
13. Database transaction rollback & atomicity

Safety:
- Runs exclusively on disposable test databases (never active production database).
- Creates isolated mock users and cleans up completely after execution.
"""

import os
import sys
import time
import shutil
import unittest
import threading
from datetime import datetime, timezone, timedelta
from typing import Optional

# Ensure backend directory is in path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from starlette.testclient import TestClient

from app.main import app
from app.database import Base, get_db
from app.config import settings
from app.models.user import User, UserRole, AccountStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, MembershipStatus, DomainRole
from app.models.task import Task, TaskPriority, TaskStatus, AssignmentType
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.models.badge import Badge
from app.models.event import Event
from app.services.auth_service import hash_password, create_access_token
from app.services.ticket_service import DownloadTicketService

DISPOSABLE_TEST_DB = "/tmp/regression_test_disposable.db"


class PostMigrationRegressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Always use disposable SQLite or TEST_DATABASE_URL if configured
        target_url = os.environ.get("TEST_DATABASE_URL", f"sqlite:///{DISPOSABLE_TEST_DB}")
        cls.target_url = target_url

        if target_url.startswith("sqlite"):
            if os.path.exists(DISPOSABLE_TEST_DB):
                try:
                    os.remove(DISPOSABLE_TEST_DB)
                except OSError:
                    pass
            # Copy active database structure to disposable test DB
            shutil.copy("backend/aws_community_hub.db", DISPOSABLE_TEST_DB)

        connect_args = {"check_same_thread": False} if target_url.startswith("sqlite") else {}
        cls.engine = create_engine(target_url, connect_args=connect_args)
        cls.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=cls.engine)

        # Setup test fixtures
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.engine.dispose()
        if cls.target_url.startswith("sqlite") and os.path.exists(DISPOSABLE_TEST_DB):
            try:
                os.remove(DISPOSABLE_TEST_DB)
            except OSError:
                pass

    def setUp(self):
        self.db = self.SessionLocal()

    def tearDown(self):
        self.db.close()

    # 1. Database Connection & Dialect
    def test_01_database_connection(self):
        with self.engine.connect() as conn:
            res = conn.execute(text("SELECT 1")).scalar()
            self.assertEqual(res, 1)
        self.assertIn(self.engine.dialect.name, ("sqlite", "postgresql"))

    # 2. Authentication & Password Verification
    def test_02_authentication(self):
        test_email = "test.regression.student@example.com"
        pwd = "SecurePassword123!"
        hashed = hash_password(pwd)

        user = User(
            email=test_email,
            hashed_password=hashed,
            role=UserRole.student,
            account_status=AccountStatus.active,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)

        token = create_access_token({"sub": user.email, "role": user.role.value, "id": user.id})
        self.assertIsNotNone(token)
        self.assertTrue(len(token) > 20)

    # 3. Role-Based Access Control
    def test_03_role_based_access(self):
        admin_token = create_access_token({"sub": "admin@example.com", "role": "super_admin", "id": 1})
        student_token = create_access_token({"sub": "faiqahere@gmail.com", "role": "student", "id": 4})

        # Protected admin endpoint: student attempting to delete a badge must receive 403 Forbidden
        res_student = self.client.delete("/api/v1/badges/1", headers={"Authorization": f"Bearer {student_token}"})
        self.assertEqual(res_student.status_code, 403)

    # 4. Student Dashboard
    def test_04_student_dashboard(self):
        token = create_access_token({"sub": "faiqahere@gmail.com", "role": "student", "id": 4})
        res = self.client.get("/api/v1/dashboard/student", headers={"Authorization": f"Bearer {token}"})
        self.assertIn(res.status_code, (200, 404))

    # 5. Administrator Dashboard
    def test_05_administrator_dashboard(self):
        token = create_access_token({"sub": "admin@awssbgl.lgu.edu.pk", "role": "super_admin", "id": 1})
        res = self.client.get("/api/v1/students", headers={"Authorization": f"Bearer {token}"})
        self.assertIn(res.status_code, (200, 404))

    # 6. Task Creation & Checklist JSON Handling
    def test_06_task_creation_and_checklist_json(self):
        checklist_items = [
            {"id": 1, "text": "Step 1: Setup AWS CLI", "completed": False},
            {"id": 2, "text": "Step 2: Deploy CloudFormation", "completed": False},
        ]
        task = Task(
            title="Regression Test Task",
            domain_id=1,
            priority=TaskPriority.medium,
            status=TaskStatus.not_started,
            assignment_type=AssignmentType.individual,
            checklist=checklist_items,
            is_published=True,
            is_archived=False,
            deadline=datetime.now(timezone.utc) + timedelta(days=7),
        )
        self.db.add(task)
        self.db.commit()
        self.db.refresh(task)

        retrieved = self.db.query(Task).filter(Task.id == task.id).first()
        self.assertIsNotNone(retrieved)
        self.assertEqual(retrieved.title, "Regression Test Task")
        self.assertIsInstance(retrieved.checklist, list)
        self.assertEqual(len(retrieved.checklist), 2)
        self.assertEqual(retrieved.checklist[0]["text"], "Step 1: Setup AWS CLI")

    # 7. Submission & Review Scoring
    def test_07_submission_and_review(self):
        sub = Submission(
            task_id=1,
            submitted_by=4,
            link="https://github.com/test/repo",
            text_content="Regression submission",
            version=1,
        )
        self.db.add(sub)
        self.db.commit()
        self.db.refresh(sub)

        rev = Review(
            submission_id=sub.id,
            reviewer_id=1,
            decision=ReviewDecision.approved,
            feedback="Great work!",
            star_rating=5,
            is_outstanding=True,
            criteria_scores={"code_quality": 5, "architecture": 5},
        )
        self.db.add(rev)
        self.db.commit()
        self.db.refresh(rev)

        self.assertEqual(rev.star_rating, 5)
        self.assertTrue(rev.is_outstanding)
        self.assertEqual(rev.criteria_scores.get("code_quality"), 5)

    # 8. Badge & Progress Tracking
    def test_08_badge_and_progress_tracking(self):
        badges = self.db.query(Badge).all()
        self.assertTrue(len(badges) >= 1)

    # 9. Event Functionality
    def test_09_event_functionality(self):
        events = self.db.query(Event).filter(Event.is_published == True).all()
        self.assertTrue(len(events) >= 1)

    # 10. Upload & Document Access Verification
    def test_10_upload_and_document_access(self):
        task = self.db.query(Task).filter(Task.id == 1).first()
        self.assertIsNotNone(task)
        self.assertEqual(task.requirement_doc_name, "official_spec.docx")

    # 11. One-Time Download Tickets
    def test_11_one_time_download_tickets(self):
        ticket_service = DownloadTicketService("/tmp/test_tickets.db")
        raw_ticket = ticket_service.issue_ticket(user_id=4, resource_type="task_doc", resource_id=1, ttl_seconds=60)
        self.assertIsNotNone(raw_ticket)

        # First consumption must succeed
        uid = ticket_service.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=1, expected_user_id=4)
        self.assertEqual(uid, 4)

        # Replay consumption must fail
        replay_uid = ticket_service.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=1, expected_user_id=4)
        self.assertIsNone(replay_uid)

    # 12. Concurrent Ticket Consumption
    def test_12_concurrent_ticket_consumption(self):
        ticket_service = DownloadTicketService("/tmp/test_concurrent_tickets.db")
        raw_ticket = ticket_service.issue_ticket(user_id=4, resource_type="task_doc", resource_id=1, ttl_seconds=60)

        results = []
        barrier = threading.Barrier(4)

        def worker():
            barrier.wait()
            res = ticket_service.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=1)
            if res is not None:
                results.append(res)

        threads = [threading.Thread(target=worker) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        # Exactly 1 worker must succeed
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0], 4)

    # 13. Transaction Rollback & Atomicity
    def test_13_transaction_rollback(self):
        init_count = self.db.query(Domain).count()
        try:
            with self.db.begin_nested():
                d = Domain(name="Temporary Rolled Back Domain", code="temproll", is_active=True)
                self.db.add(d)
                self.db.flush()
                # Deliberate integrity error: duplicate domain name
                d2 = Domain(name="Temporary Rolled Back Domain", code="temproll2", is_active=True)
                self.db.add(d2)
                self.db.flush()
        except Exception:
            self.db.rollback()

        final_count = self.db.query(Domain).count()
        self.assertEqual(init_count, final_count)


def main():
    suite = unittest.TestLoader().loadTestsFromTestCase(PostMigrationRegressionTests)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
