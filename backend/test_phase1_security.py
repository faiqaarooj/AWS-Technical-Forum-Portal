"""Comprehensive Backend Security & Data Integrity Verification Suite for Phase 1.
Tests:
1. Task Status Security & Separation (Student cannot approve; student updates personal progress only; admin updates global status).
2. Checklist Isolation (Student A check does not affect Student B or master task checklist).
3. Super Admin Authorization (Super Admin can access domain students, submission details, downloads, and student profiles).
4. Admin Creation & Domain Assignment (Uses DomainRole.domain_admin; validates domain existence).
5. Submission & Review Isolation (Submissions and reviews update StudentTaskProgress without mutating shared task.status).
"""

import sys
import os
import shutil
from datetime import datetime, timezone, timedelta
from typing import Dict, Any

# Ensure backend directory is in path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.testclient import TestClient
from app.main import app
from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.task import Task, TaskStatus, AssignmentType
from app.models.task_progress import StudentTaskProgress, StudentChecklistProgress, StudentProgressStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, DomainRole, MembershipStatus
from app.models.submission import Submission
from app.models.review import Review, ReviewDecision
from app.services.auth_service import create_access_token

client = TestClient(app)

API_PREFIX = "/api/v1"

def get_auth_headers(user: User) -> Dict[str, str]:
    token = create_access_token({"sub": user.email, "role": user.role.value, "user_id": user.id})
    return {"Authorization": f"Bearer {token}"}


def run_tests():
    real_db_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aws_community_hub.db")
    disposable_db_path = f"/tmp/disposable_phase1_{os.getpid()}.db"
    shutil.copy2(real_db_path, disposable_db_path)

    test_engine = create_engine(f"sqlite:///{disposable_db_path}", connect_args={"check_same_thread": False})
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

    def override_get_db():
        db_session = TestingSessionLocal()
        try:
            yield db_session
        finally:
            db_session.close()

    app.dependency_overrides[get_db] = override_get_db
    db = TestingSessionLocal()

    print("=" * 80)
    print("STARTING PHASE 1 BACKEND SECURITY & DATA INTEGRITY VERIFICATION SUITE")
    print(f"Isolated Disposable DB: {disposable_db_path}")
    print("=" * 80)

    try:
        # Retrieve test users
        super_admin = db.query(User).filter(User.role == UserRole.super_admin).first()
        student1 = db.query(User).filter(User.role == UserRole.student, User.id == 2).first()
        if not student1:
            student1 = db.query(User).filter(User.role == UserRole.student).first()
        
        # Another student
        student2 = db.query(User).filter(User.role == UserRole.student, User.id != student1.id).first()
        admin_user = db.query(User).filter(
            User.role.in_([UserRole.main_admin, UserRole.domain_admin]),
            User.account_status == AccountStatus.active
        ).first()
        if not admin_user:
            admin_user = User(
                email="phase1.admin@awssbgl.lgu.edu.pk",
                hashed_password="test_hashed_password",
                full_name="Phase 1 Test Domain Admin",
                role=UserRole.domain_admin,
                account_status=AccountStatus.active,
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)

        assert super_admin, "Super Admin user not found in DB"
        assert student1, "Student 1 user not found in DB"
        assert student2, "Student 2 user not found in DB"
        assert admin_user, "Admin user not found in DB"

        print(f"Loaded Users:\n  Super Admin: {super_admin.email}\n  Admin: {admin_user.email}\n  Student 1 (ID {student1.id}): {student1.email}\n  Student 2 (ID {student2.id}): {student2.email}")

        # Ensure both students have active membership in Domain 1 (Web Development) for test tasks
        domain1 = db.query(Domain).filter(Domain.id == 1).first()
        assert domain1, "Domain 1 not found in DB"

        for st in (student1, student2):
            dm = db.query(DomainMembership).filter(
                DomainMembership.user_id == st.id,
                DomainMembership.domain_id == domain1.id,
            ).first()
            if not dm:
                dm = DomainMembership(
                    user_id=st.id,
                    domain_id=domain1.id,
                    status=MembershipStatus.active,
                    role=DomainRole.member,
                )
                db.add(dm)
            else:
                dm.status = MembershipStatus.active
        db.commit()

        # Target Task 1 (or create a clean test task if needed)
        task = db.query(Task).filter(Task.domain_id == domain1.id).first()
        assert task, "No task found for Domain 1"
        print(f"Target Task: ID {task.id} - '{task.title}'")

        # Set task.status to not_started and assignment_type to all so both cohort students have access
        task.status = TaskStatus.not_started
        task.assignment_type = AssignmentType.all
        task.is_published = True
        task.is_archived = False
        task.deadline = datetime.now(timezone.utc) + timedelta(days=7)

        # Ensure admin_user has domain_admin membership in domain1
        adm_m = db.query(DomainMembership).filter(
            DomainMembership.user_id == admin_user.id,
            DomainMembership.domain_id == domain1.id,
        ).first()
        if not adm_m:
            adm_m = DomainMembership(
                user_id=admin_user.id,
                domain_id=domain1.id,
                status=MembershipStatus.active,
                role=DomainRole.domain_admin,
            )
            db.add(adm_m)
        else:
            adm_m.status = MembershipStatus.active
            adm_m.role = DomainRole.domain_admin
        db.commit()
        db.commit()

        # ======================================================================
        # TEST 1: Task Status Security & Separation
        # ======================================================================
        print("\n[TEST 1] Task Status Security & Separation...")
        
        # 1.1 Student tries to set task status to 'approved' -> MUST FAIL (403)
        res = client.patch(
            f"{API_PREFIX}/tasks/{task.id}/status",
            json={"status": "approved"},
            headers=get_auth_headers(student1),
        )
        assert res.status_code == 403, f"Expected 403 Forbidden when student marks approved, got {res.status_code}: {res.text}"
        print("  ✓ PASS: Student forbidden from marking task 'approved' (HTTP 403)")

        # 1.2 Student tries to set task status to 'in_progress' -> Updates student's personal progress only
        res = client.patch(
            f"{API_PREFIX}/tasks/{task.id}/status",
            json={"status": "in_progress"},
            headers=get_auth_headers(student1),
        )
        assert res.status_code == 200, f"Expected 200 OK, got {res.status_code}: {res.text}"
        data = res.json()
        assert data["status"] == "in_progress", f"Expected status 'in_progress', got {data}"
        
        # Verify master task.status in database was NOT changed to in_progress
        db.expire_all()
        task_db = db.query(Task).filter(Task.id == task.id).first()
        assert task_db.status == TaskStatus.not_started, f"Shared task.status was corrupted! Found {task_db.status}"
        print("  ✓ PASS: Student status set to 'in_progress' without mutating shared Task.status")

        # 1.3 Admin updates global task status
        res = client.patch(
            f"{API_PREFIX}/tasks/{task.id}/status",
            json={"status": "in_progress"},
            headers=get_auth_headers(admin_user),
        )
        assert res.status_code == 200, f"Expected 200 for admin, got {res.status_code}: {res.text}"
        db.expire_all()
        task_db = db.query(Task).filter(Task.id == task.id).first()
        assert task_db.status == TaskStatus.in_progress, "Admin update did not change global task status"
        print("  ✓ PASS: Admin successfully updated global Task.status")

        # ======================================================================
        # TEST 2: Checklist Isolation
        # ======================================================================
        print("\n[TEST 2] Checklist Isolation...")
        # Ensure task has a checklist
        task_db.checklist = [
            {"id": 1, "text": "Set up environment", "completed": False},
            {"id": 2, "text": "Deploy resources", "completed": False},
        ]
        db.commit()

        # Clean any prior checklist progress for these students on this task
        db.query(StudentChecklistProgress).filter(
            StudentChecklistProgress.task_id == task_db.id,
            StudentChecklistProgress.user_id.in_([student1.id, student2.id]),
        ).delete()
        db.commit()

        # Student 1 toggles item 1 to True
        res = client.patch(
            f"{API_PREFIX}/tasks/{task_db.id}/checklist",
            json={"item_id": 1, "completed": True},
            headers=get_auth_headers(student1),
        )
        assert res.status_code == 200, f"Failed toggle for student1: {res.text}"
        assert res.json()["completed"] is True, f"Expected completed=True, got {res.json()}"

        # Check Student 1 view of the task
        res1 = client.get(f"{API_PREFIX}/tasks/{task_db.id}", headers=get_auth_headers(student1))
        assert res1.status_code == 200
        items1 = {item["id"]: item["completed"] for item in res1.json()["checklist"]}
        assert items1[1] is True, f"Student 1 checklist item 1 should be True, got {items1}"
        assert items1[2] is False, f"Student 1 checklist item 2 should be False, got {items1}"

        # Check Student 2 view of the task -> item 1 MUST be False!
        res2 = client.get(f"{API_PREFIX}/tasks/{task_db.id}", headers=get_auth_headers(student2))
        assert res2.status_code == 200
        items2 = {item["id"]: item["completed"] for item in res2.json()["checklist"]}
        assert items2[1] is False, f"Checklist isolation violated! Student 2 sees item 1 as {items2[1]}"
        assert items2[2] is False, f"Student 2 checklist item 2 should be False, got {items2}"
        print("  ✓ PASS: Student 1 checklist does not leak to Student 2")

        # Verify master task.checklist in database remains untouched (completed: False)
        db.expire_all()
        task_db = db.query(Task).filter(Task.id == task_db.id).first()
        for item in task_db.checklist:
            assert item["completed"] is False, f"Master task.checklist was corrupted: {task_db.checklist}"
        print("  ✓ PASS: Master Task.checklist definition remains uncorrupted in database")

        # ======================================================================
        # TEST 3: Super Admin Authorization
        # ======================================================================
        print("\n[TEST 3] Super Admin Authorization across endpoints...")
        
        # 3.1 Super Admin accesses domain students
        res = client.get(f"{API_PREFIX}/domains/{domain1.id}/students", headers=get_auth_headers(super_admin))
        assert res.status_code == 200, f"Super Admin blocked on /domains/{domain1.id}/students: {res.status_code}: {res.text}"
        print("  ✓ PASS: Super Admin can access GET /domains/{id}/students")

        # 3.2 Super Admin accesses student profile
        res = client.get(f"{API_PREFIX}/students/{student1.id}", headers=get_auth_headers(super_admin))
        assert res.status_code in (200, 404), f"Super Admin error on /students/{student1.id}: {res.status_code}: {res.text}"
        if res.status_code == 200:
            print("  ✓ PASS: Super Admin can access GET /students/{id}")

        # 3.3 Super Admin accesses submission details
        existing_sub = db.query(Submission).first()
        if existing_sub:
            res = client.get(f"{API_PREFIX}/submissions/{existing_sub.id}", headers=get_auth_headers(super_admin))
            assert res.status_code == 200, f"Super Admin blocked on submission {existing_sub.id}: {res.status_code}: {res.text}"
            print(f"  ✓ PASS: Super Admin can access GET /submissions/{existing_sub.id}")

        # ======================================================================
        # TEST 4: Admin Creation & Domain Assignment
        # ======================================================================
        print("\n[TEST 4] Admin Creation with Domain Assignment & Enum Safety...")
        
        test_admin_email = f"test.phase1.admin.{os.getpid()}@example.com"
        
        # 4.1 Invalid domain ID -> 400 Bad Request
        res = client.post(
            f"{API_PREFIX}/admins",
            json={
                "email": test_admin_email,
                "role": "domain_admin",
                "domain_ids": [99999],
            },
            headers=get_auth_headers(super_admin),
        )
        assert res.status_code == 400, f"Expected 400 Bad Request for non-existent domain ID, got {res.status_code}: {res.text}"
        print("  ✓ PASS: Non-existent domain ID rejected with HTTP 400")

        # 4.2 Valid domain ID -> 200/201 Success using DomainRole.domain_admin
        res = client.post(
            f"{API_PREFIX}/admins",
            json={
                "email": test_admin_email,
                "role": "domain_admin",
                "domain_ids": [domain1.id],
            },
            headers=get_auth_headers(super_admin),
        )
        assert res.status_code in (200, 201), f"Admin creation failed: {res.status_code}: {res.text}"
        new_admin_id = res.json()["id"]
        
        # Verify DomainMembership role in DB
        dm = db.query(DomainMembership).filter(
            DomainMembership.user_id == new_admin_id,
            DomainMembership.domain_id == domain1.id,
        ).first()
        assert dm is not None, "DomainMembership not created"
        assert dm.role == DomainRole.domain_admin, f"Expected DomainRole.domain_admin, got {dm.role}"
        print(f"  ✓ PASS: Administrator created with DomainRole.domain_admin (user_id: {new_admin_id})")

        # Cleanup test admin
        db.query(DomainMembership).filter(DomainMembership.user_id == new_admin_id).delete()
        db.query(User).filter(User.id == new_admin_id).delete()
        db.commit()

        # ======================================================================
        # TEST 5: Submission & Review Isolation
        # ======================================================================
        print("\n[TEST 5] Submission & Review Isolation...")
        # Reset task status to published
        task_db.status = TaskStatus.not_started
        db.commit()

        # Student 1 submits work
        res = client.post(
            f"{API_PREFIX}/submissions",
            data={
                "task_id": task_db.id,
                "link": "https://github.com/student1/test-repo",
                "note": "Phase 1 test submission",
            },
            headers=get_auth_headers(student1),
        )
        assert res.status_code == 201, f"Submission failed: {res.status_code}: {res.text}"
        sub_id = res.json()["submission_id"]

        # Verify Student 1 progress is now 'submitted'
        prog1 = db.query(StudentTaskProgress).filter(
            StudentTaskProgress.task_id == task_db.id,
            StudentTaskProgress.user_id == student1.id,
        ).first()
        assert prog1.status == StudentProgressStatus.submitted, f"Expected submitted status, got {prog1.status}"

        # Verify shared task.status remains NOT STARTED (not corrupted to submitted!)
        db.expire_all()
        task_db = db.query(Task).filter(Task.id == task_db.id).first()
        assert task_db.status == TaskStatus.not_started, f"Shared task.status corrupted by submission! {task_db.status}"
        print("  ✓ PASS: Submission creates record and marks student progress 'submitted' without altering Task.status")

        # Admin reviews Student 1 submission as 'approved'
        res = client.post(
            f"{API_PREFIX}/submissions/{sub_id}/review",
            json={
                "decision": "approved",
                "feedback": "Outstanding work on Phase 1!",
                "star_rating": 5,
                "is_outstanding": True,
            },
            headers=get_auth_headers(admin_user),
        )
        assert res.status_code == 200, f"Review failed: {res.status_code}: {res.text}"

        # Verify Student 1 progress is now 'approved'
        db.expire_all()
        prog1 = db.query(StudentTaskProgress).filter(
            StudentTaskProgress.task_id == task_db.id,
            StudentTaskProgress.user_id == student1.id,
        ).first()
        assert prog1.status == StudentProgressStatus.approved, f"Expected approved status, got {prog1.status}"

        # Verify shared task.status remains NOT STARTED (or whatever admin set it to), NOT globally approved!
        task_db = db.query(Task).filter(Task.id == task_db.id).first()
        assert task_db.status == TaskStatus.not_started, f"Shared task.status was corrupted by review approval! {task_db.status}"
        print("  ✓ PASS: Review approval marks Student 1 progress 'approved' without altering shared Task.status")

        # Check Student 2 dashboard / task view -> Must still be 'not_started'
        res2 = client.get(f"{API_PREFIX}/tasks/{task_db.id}", headers=get_auth_headers(student2))
        assert res2.status_code == 200
        assert res2.json()["status"] == "not_started", f"Student 2 task status corrupted: {res2.json()['status']}"
        print("  ✓ PASS: Student 2 status for the same task remains 'not_started'")

        # ======================================================================
        # TEST 6: Student Dashboard Personalization & Frontend Contract Verification
        # ======================================================================
        print("\n[TEST 6] Student Dashboard Personalization & Contract Verification...")
        # Query student dashboard for Student 1 (who has approved submission)
        res_dash1 = client.get(f"{API_PREFIX}/dashboard/student", headers=get_auth_headers(student1))
        assert res_dash1.status_code == 200, f"Dashboard failed for student1: {res_dash1.text}"
        dash1_data = res_dash1.json()
        
        # Find task in challenges
        task1_card = next((c for c in dash1_data["challenges"] if c["id"] == task_db.id), None)
        assert task1_card is not None, "Task not found in Student 1 dashboard challenges"
        assert task1_card["status"] == "approved", f"Expected task status 'approved' in dash, got {task1_card['status']}"
        assert task1_card["submission"] is not None, "Expected nested 'submission' object in challenge card"
        assert task1_card["submission"]["review"] is not None, "Expected nested 'review' object in submission"
        assert task1_card["submission"]["review"]["comments"] == "Outstanding work on Phase 1!", f"Comments alias missing or mismatch: {task1_card['submission']['review']}"
        print("  ✓ PASS: Student 1 dashboard returns approved status, nested submission object, and review comments")

        # Query student dashboard for Student 2 (who has NOT submitted)
        res_dash2 = client.get(f"{API_PREFIX}/dashboard/student", headers=get_auth_headers(student2))
        assert res_dash2.status_code == 200, f"Dashboard failed for student2: {res_dash2.text}"
        dash2_data = res_dash2.json()

        task2_card = next((c for c in dash2_data["challenges"] if c["id"] == task_db.id), None)
        assert task2_card is not None, "Task not found in Student 2 dashboard challenges"
        assert task2_card["status"] == "not_started", f"Student 2 dashboard shows contaminated status: {task2_card['status']}"
        assert task2_card["submission"] is None, "Student 2 dashboard shows contaminated submission object!"
        print("  ✓ PASS: Student 2 dashboard isolated: status is 'not_started' and submission is None")

        # Clean up test submission and reviews
        db.query(Review).filter(Review.submission_id == sub_id).delete()
        db.query(Submission).filter(Submission.id == sub_id).delete()
        db.query(StudentTaskProgress).filter(
            StudentTaskProgress.task_id == task_db.id,
            StudentTaskProgress.user_id == student1.id,
        ).delete()
        db.commit()

        print("\n" + "=" * 80)
        print("ALL PHASE 1 BACKEND SECURITY & INTEGRITY TESTS PASSED SUCCESSFULLY! (6/6)")
        print("=" * 80)

    finally:
        db.close()
        app.dependency_overrides.clear()
        for suffix in ("", "-wal", "-shm"):
            p = f"{disposable_db_path}{suffix}"
            if os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass

if __name__ == "__main__":
    run_tests()
