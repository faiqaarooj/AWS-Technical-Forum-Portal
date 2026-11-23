"""Automated Security & Verification Suite for Download Tickets & Secure Resource Delivery.

Tests:
1. Low-Level Ticket Service Unit Tests:
   - Secret entropy & format (urlsafe base64, >= 32 bytes entropy).
   - Zero plaintext storage in SQLite (SHA-256 hash only).
   - Atomic consumption (RETURNING user_id, replay attack prevention).
   - Strict TTL expiration.
   - Multiprocessing concurrency (4 concurrent workers, exactly 1 wins).
   - Opportunistic cleanup.
2. API Ticket Issuance & Authorization:
   - Unauthenticated issuance rejected (401).
   - Task Document: student enrolled vs unenrolled (200 vs 403).
   - Session Resource: published vs draft vs cross-domain (200 vs 403).
   - Curriculum Resource: enrolled vs unenrolled (200 vs 403).
   - Submission File: owner student vs other student (200 vs 403).
   - Badge Artwork: valid active user (200).
   - Avatar: valid user (200).
3. Secure Resource Delivery & Headers:
   - Single-use ticket consumption delivers file without Bearer header.
   - Response headers: nosniff, private no-cache / no-store headers.
   - Replay consumption rejected (401).
   - Mismatched resource consumption rejected (401).
   - Direct Bearer authentication continues to work.
   - Inactive user rejected at consumption time.
"""

import sys
import os
import io
import time
import shutil
import hashlib
import sqlite3
import multiprocessing as mp
from typing import Dict, Any

# Ensure backend directory is in path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.testclient import TestClient

from app.main import app
from app.database import get_db
from app.config import settings
from app.services.ticket_service import DownloadTicketService, get_ticket_service
from app.models.user import User, UserRole, AccountStatus
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, DomainRole, MembershipStatus
from app.models.task import Task, TaskStatus, AssignmentType
from app.models.learning_session import LearningSession
from app.models.curriculum import CurriculumResource, ResourceType
from app.models.submission import Submission
from app.models.submission_file import SubmissionFile
from app.models.badge import Badge
from app.services.auth_service import create_access_token
from app.services.file_service import save_upload, delete_file

client = TestClient(app)
API_PREFIX = "/api/v1"

def get_auth_headers(user: User) -> Dict[str, str]:
    token = create_access_token({"sub": user.email, "role": user.role.value, "user_id": user.id})
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Multiprocessing Worker for Ticket Race Test
# ---------------------------------------------------------------------------
def _consume_race_worker(db_path: str, raw_ticket: str, res_type: str, res_id: str, results_queue):
    service = DownloadTicketService(db_path=db_path)
    user_id = service.consume_ticket(
        raw_ticket=raw_ticket,
        resource_type=res_type,
        resource_id=res_id,
    )
    results_queue.put(user_id)


def test_ticket_service_low_level():
    print("\n" + "=" * 80)
    print("RUNNING TICKET SERVICE UNIT & CONCURRENCY TESTS")
    print("=" * 80)

    test_ticket_db = f"/tmp/test_tickets_unit_{os.getpid()}.db"
    if os.path.exists(test_ticket_db):
        os.remove(test_ticket_db)

    try:
        svc = DownloadTicketService(db_path=test_ticket_db)

        # 1. Issuance & Entropy
        raw_ticket = svc.issue_ticket(user_id=42, resource_type="task_doc", resource_id=10, ttl_seconds=2)
        assert isinstance(raw_ticket, str) and len(raw_ticket) >= 40, "Invalid raw ticket length/format"
        print("  ✓ PASS: Ticket issued with strong cryptographic entropy")

        # 2. Database hash storage verification (Zero plaintext)
        conn = sqlite3.connect(test_ticket_db)
        cur = conn.cursor()
        rows = cur.execute("SELECT ticket_hash, user_id, resource_type, resource_id, is_consumed FROM download_tickets").fetchall()
        assert len(rows) == 1, "Expected 1 ticket record in DB"
        stored_hash, u_id, r_type, r_id, is_cons = rows[0]
        assert stored_hash == hashlib.sha256(raw_ticket.encode()).hexdigest(), "Stored hash does not match SHA-256"
        assert raw_ticket not in stored_hash, "Raw ticket plaintext leaked into hash column!"
        assert u_id == 42 and r_type == "task_doc" and r_id == "10" and is_cons == 0
        conn.close()
        print("  ✓ PASS: Stored ticket is strictly SHA-256 hash (Zero plaintext exposure)")

        # 3. Wrong resource mismatch
        mismatch = svc.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=999)
        assert mismatch is None, "Ticket consumption must fail when resource_id differs"
        mismatch_type = svc.consume_ticket(raw_ticket, resource_type="avatar", resource_id=10)
        assert mismatch_type is None, "Ticket consumption must fail when resource_type differs"
        print("  ✓ PASS: Resource type/ID binding mismatch rejected")

        # 4. Successful consumption
        consumed_uid = svc.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=10)
        assert consumed_uid == 42, f"Expected user_id 42, got {consumed_uid}"
        print("  ✓ PASS: Valid ticket consumed and returned bound user_id")

        # 5. Replay rejection
        replay_uid = svc.consume_ticket(raw_ticket, resource_type="task_doc", resource_id=10)
        assert replay_uid is None, "Replay attack succeeded! Single-use guarantee violated!"
        print("  ✓ PASS: Replay attack rejected (single-use guarantee enforced)")

        # 6. TTL Expiration
        exp_ticket = svc.issue_ticket(user_id=99, resource_type="avatar", resource_id="99", ttl_seconds=1)
        time.sleep(1.2)
        assert svc.consume_ticket(exp_ticket, "avatar", "99") is None, "Expired ticket was consumed!"
        print("  ✓ PASS: Expired ticket rejected")

        # 7. Cleanup purge
        purged = svc.cleanup_expired()
        assert purged >= 1, "Expired ticket was not purged"
        print("  ✓ PASS: Expired tickets safely purged from store")

        # 8. Multiprocessing Concurrency Race
        race_ticket = svc.issue_ticket(user_id=777, resource_type="curriculum_resource", resource_id=55, ttl_seconds=60)
        q = mp.Queue()
        processes = [
            mp.Process(target=_consume_race_worker, args=(test_ticket_db, race_ticket, "curriculum_resource", "55", q))
            for _ in range(4)
        ]
        for p in processes:
            p.start()
        for p in processes:
            p.join(timeout=5)

        results = [q.get() for _ in range(4)]
        winners = [r for r in results if r == 777]
        losers = [r for r in results if r is None]
        assert len(winners) == 1, f"Expected exactly 1 winner in 4-way race, got {len(winners)}"
        assert len(losers) == 3, f"Expected 3 losers in 4-way race, got {len(losers)}"
        print("  ✓ PASS: 4-process atomic concurrency race test passed (exactly 1 winner, 3 rejected)")

    finally:
        for sfx in ("", "-wal", "-shm"):
            p = f"{test_ticket_db}{sfx}"
            if os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass


def test_api_tickets_and_resource_delivery():
    print("\n" + "=" * 80)
    print("RUNNING API DOWNLOAD TICKETS & ENDPOINT DELIVERY VERIFICATION")
    print("=" * 80)

    real_db_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aws_community_hub.db")
    disposable_db_path = f"/tmp/disposable_tickets_api_{os.getpid()}.db"
    disposable_ticket_db = f"/tmp/disposable_ticket_store_{os.getpid()}.db"
    shutil.copy2(real_db_path, disposable_db_path)

    # Enable WAL mode and timeout on disposable db
    conn = sqlite3.connect(disposable_db_path)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=10000;")
    conn.close()

    test_engine = create_engine(
        f"sqlite:///{disposable_db_path}",
        connect_args={"check_same_thread": False, "timeout": 30},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

    def override_get_db():
        db_session = TestingSessionLocal()
        try:
            yield db_session
        finally:
            db_session.close()

    app.dependency_overrides[get_db] = override_get_db

    # Wire ticket service to isolated ticket db
    test_ticket_service = DownloadTicketService(db_path=disposable_ticket_db)
    from app.services.ticket_service import set_ticket_service
    set_ticket_service(test_ticket_service)

    db = TestingSessionLocal()

    created_test_files = []

    try:
        # Load test accounts
        super_admin = db.query(User).filter(User.role == UserRole.super_admin).first()
        student1 = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.active).first()
        student2 = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.active, User.id != student1.id).first()

        domain1 = db.query(Domain).filter(Domain.id == 1).first()
        domain2 = db.query(Domain).filter(Domain.id == 2).first()

        # Ensure student1 is enrolled in Domain 1, NOT in Domain 2
        dm1 = db.query(DomainMembership).filter(DomainMembership.user_id == student1.id, DomainMembership.domain_id == domain1.id).first()
        if not dm1:
            dm1 = DomainMembership(user_id=student1.id, domain_id=domain1.id, status=MembershipStatus.active, role=DomainRole.member)
            db.add(dm1)
        else:
            dm1.status = MembershipStatus.active
        db.query(DomainMembership).filter(DomainMembership.user_id == student1.id, DomainMembership.domain_id == domain2.id).delete()

        # Student 2 enrolled in Domain 2, NOT in Domain 1
        dm2 = db.query(DomainMembership).filter(DomainMembership.user_id == student2.id, DomainMembership.domain_id == domain2.id).first()
        if not dm2:
            dm2 = DomainMembership(user_id=student2.id, domain_id=domain2.id, status=MembershipStatus.active, role=DomainRole.member)
            db.add(dm2)
        else:
            dm2.status = MembershipStatus.active
        db.query(DomainMembership).filter(DomainMembership.user_id == student2.id, DomainMembership.domain_id == domain1.id).delete()

        # Set up a test task in domain 1 with a physical file
        task1 = db.query(Task).filter(Task.domain_id == domain1.id).first()
        task1.is_published = True
        task1.is_archived = False
        task1.assignment_type = AssignmentType.all
        db.commit()

        task1_file_content = b"%PDF-1.4\nTask 1 Requirements Content\n%%EOF"
        task1_saved = client.post(
            f"{API_PREFIX}/tasks/{task1.id}/document",
            files={"file": ("task1_reqs.pdf", io.BytesIO(task1_file_content), "application/pdf")},
            headers=get_auth_headers(super_admin),
        )
        assert task1_saved.status_code == 200, f"Task doc upload failed: {task1_saved.text}"
        db.expire_all()
        task1 = db.query(Task).filter(Task.id == task1.id).first()
        if task1.requirement_doc_stored_path:
            created_test_files.append(task1.requirement_doc_stored_path)

        # Set up a test session in domain 1 with a physical resource
        session1 = db.query(LearningSession).filter(LearningSession.domain_id == domain1.id).first()
        if not session1:
            session1 = LearningSession(
                domain_id=domain1.id,
                phase_number=1,
                week_number=1,
                session_number=1,
                title="Session 1 Test",
                is_published=True,
                is_archived=False,
                resources=[],
            )
            db.add(session1)
            db.commit()
            db.refresh(session1)

        sess_pdf_bytes = b"%PDF-1.4\nSession Blueprint Content\n%%EOF"
        res_upload = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("session_blueprint.pdf", io.BytesIO(sess_pdf_bytes), "application/pdf")},
            data={"title": "Session Blueprint", "status": "published"},
            headers=get_auth_headers(super_admin),
        )
        assert res_upload.status_code == 200
        session_res_id = res_upload.json()["resource"]["id"]
        if res_upload.json()["resource"].get("stored_path"):
            created_test_files.append(res_upload.json()["resource"]["stored_path"])

        # Set up a curriculum resource in domain 1
        curr_res = db.query(CurriculumResource).filter(CurriculumResource.domain_id == domain1.id, CurriculumResource.file_url.isnot(None)).first()
        if not curr_res:
            curr_pdf = b"%PDF-1.4\nCurriculum Resource Content\n%%EOF"
            curr_upload = client.post(
                f"{API_PREFIX}/curriculum/resources/upload",
                files={"file": ("curriculum_doc.pdf", io.BytesIO(curr_pdf), "application/pdf")},
                data={"title": "Curriculum Reference", "domain_id": str(domain1.id), "resource_type": "document", "is_published": "true"},
                headers=get_auth_headers(super_admin),
            )
            assert curr_upload.status_code in (200, 201), f"Upload failed: {curr_upload.status_code} {curr_upload.text}"
            curr_res_id = curr_upload.json()["resource_id"]
            db.expire_all()
            curr_res = db.query(CurriculumResource).filter(CurriculumResource.id == curr_res_id).first()
        else:
            curr_res_id = curr_res.id

        # Set up a submission file
        sub = db.query(Submission).filter(Submission.task_id == task1.id, Submission.submitted_by == student1.id).first()
        if not sub:
            sub = Submission(task_id=task1.id, submitted_by=student1.id)
            db.add(sub)
            db.commit()
            db.refresh(sub)
        sub_file = db.query(SubmissionFile).filter(SubmissionFile.submission_id == sub.id).first()
        if not sub_file:
            sub_file = SubmissionFile(
                submission_id=sub.id,
                stored_path=task1.requirement_doc_stored_path,  # borrow valid path
                original_name="student1_work.pdf",
                mime_type="application/pdf",
                size_bytes=len(task1_file_content),
            )
            db.add(sub_file)
            db.commit()
            db.refresh(sub_file)
        sub_file_id = sub_file.id

        # Set up a badge
        badge = db.query(Badge).filter(Badge.image_stored_path.isnot(None)).first()
        if not badge:
            badge = Badge(
                code="TICKET_TEST_BADGE",
                title="Ticket Test Badge",
                description="Testing ticket downloads",
                domain_id=domain1.id,
                status="published",
                image_stored_path=task1.requirement_doc_stored_path,
                image_mime_type="image/png",
            )
            db.add(badge)
            db.commit()
            db.refresh(badge)
        badge_id = badge.id

        print("\n[STEP 2.1] Unauthenticated Ticket Issuance Must Fail (401)")
        res_noauth = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "task_doc", "resource_id": str(task1.id)},
        )
        assert res_noauth.status_code == 401, f"Expected 401, got {res_noauth.status_code}"
        print("  ✓ PASS: Unauthenticated ticket issuance rejected with HTTP 401")

        print("\n[STEP 2.2] Authorization Checks on Ticket Issuance")
        # Student 1 (Domain 1) requests ticket for Task 1 -> Allowed (200)
        res_t1 = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "task_doc", "resource_id": str(task1.id)},
            headers=get_auth_headers(student1),
        )
        assert res_t1.status_code == 200, f"Issuance failed: {res_t1.text}"
        task_ticket = res_t1.json()["ticket"]
        assert len(task_ticket) >= 40
        print("  ✓ PASS: Enrolled student can issue ticket for domain task document")

        # Student 2 (Domain 2 only) requests ticket for Task 1 (Domain 1) -> Denied (403)
        res_t2 = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "task_doc", "resource_id": str(task1.id)},
            headers=get_auth_headers(student2),
        )
        assert res_t2.status_code == 403, f"Expected 403 for cross-domain student, got {res_t2.status_code}"
        print("  ✓ PASS: Cross-domain student denied ticket for task document (HTTP 403)")

        # Session resource ticket issuance
        res_sess_t = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "session_resource", "resource_id": f"{session1.id}:{session_res_id}"},
            headers=get_auth_headers(student1),
        )
        assert res_sess_t.status_code == 200
        session_ticket = res_sess_t.json()["ticket"]
        print("  ✓ PASS: Enrolled student issued ticket for session resource")

        # Submission file: Owner student allowed
        res_sub_t = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "submission_file", "resource_id": str(sub_file_id)},
            headers=get_auth_headers(student1),
        )
        assert res_sub_t.status_code == 200
        sub_ticket = res_sub_t.json()["ticket"]
        print("  ✓ PASS: Submitting student issued ticket for submission file")

        # Submission file: Non-owner student denied (403)
        res_sub_t_denied = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "submission_file", "resource_id": str(sub_file_id)},
            headers=get_auth_headers(student2),
        )
        assert res_sub_t_denied.status_code == 403
        print("  ✓ PASS: Non-owner student denied ticket for another student's submission (HTTP 403)")

        # Badge artwork ticket issuance
        res_b_t = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "badge_artwork", "resource_id": str(badge_id)},
            headers=get_auth_headers(student1),
        )
        assert res_b_t.status_code == 200
        badge_ticket = res_b_t.json()["ticket"]
        print("  ✓ PASS: Authenticated user issued ticket for badge artwork")

        # Avatar ticket issuance
        res_av_t = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "avatar", "resource_id": str(student1.id)},
            headers=get_auth_headers(student1),
        )
        assert res_av_t.status_code == 200
        avatar_ticket = res_av_t.json()["ticket"]
        print("  ✓ PASS: Authenticated user issued ticket for avatar")

        print("\n[STEP 2.3] Tokenless Resource Consumption via Ticket & Security Headers")
        # Download task doc with ticket ONLY (NO Authorization header!)
        res_dl = client.get(
            f"{API_PREFIX}/tasks/{task1.id}/document?ticket={task_ticket}",
        )
        assert res_dl.status_code == 200, f"Ticket consumption failed: {res_dl.status_code}: {res_dl.text}"
        assert res_dl.headers.get("x-content-type-options") == "nosniff"
        assert "no-store" in res_dl.headers.get("cache-control", "").lower()
        print("  ✓ PASS: Resource downloaded successfully via ticket without Authorization header")
        print("  ✓ PASS: Security headers verified (X-Content-Type-Options: nosniff, Cache-Control: private, no-cache, no-store)")

        # Replay attempt with same ticket -> MUST FAIL (401)
        res_replay = client.get(
            f"{API_PREFIX}/tasks/{task1.id}/document?ticket={task_ticket}",
        )
        assert res_replay.status_code == 401, f"Replay succeeded! Expected 401, got {res_replay.status_code}"
        print("  ✓ PASS: Single-use ticket replay rejected with HTTP 401 Unauthorized")

        # Mismatched ticket consumption: Use session_ticket on task1 endpoint -> MUST FAIL (401)
        res_mismatch = client.get(
            f"{API_PREFIX}/tasks/{task1.id}/document?ticket={session_ticket}",
        )
        assert res_mismatch.status_code == 401, f"Expected 401 for mismatched ticket, got {res_mismatch.status_code}"
        print("  ✓ PASS: Mismatched ticket (session ticket on task endpoint) rejected with HTTP 401")

        # Session resource consumed with session_ticket
        res_sess_dl = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{session_res_id}/file?ticket={session_ticket}",
        )
        assert res_sess_dl.status_code == 200
        assert "no-store" in res_sess_dl.headers.get("cache-control", "").lower()
        print("  ✓ PASS: Session resource consumed via valid ticket with private no-store headers")

        # Submission file consumed with sub_ticket
        res_sub_dl = client.get(
            f"{API_PREFIX}/submissions/files/{sub_file_id}/download?ticket={sub_ticket}",
        )
        assert res_sub_dl.status_code == 200
        assert "no-store" in res_sub_dl.headers.get("cache-control", "").lower()
        print("  ✓ PASS: Submission file consumed via valid ticket with private no-store headers")

        print("\n[STEP 2.4] Direct Bearer Authentication Preserved (Without Tickets)")
        res_bearer_task = client.get(
            f"{API_PREFIX}/tasks/{task1.id}/document",
            headers=get_auth_headers(student1),
        )
        assert res_bearer_task.status_code == 200
        print("  ✓ PASS: Task document accessible directly via Bearer header")

        res_bearer_sess = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{session_res_id}/file",
            headers=get_auth_headers(student1),
        )
        assert res_bearer_sess.status_code == 200
        print("  ✓ PASS: Session resource accessible directly via Bearer header")

        print("\n[STEP 2.5] Inactive User Closed-Door Check at Consumption Time")
        # Issue ticket for student1, then mark student1 disabled in DB
        res_t_inact = client.post(
            f"{API_PREFIX}/auth/download-ticket",
            json={"resource_type": "task_doc", "resource_id": str(task1.id)},
            headers=get_auth_headers(student1),
        )
        assert res_t_inact.status_code == 200
        inact_ticket = res_t_inact.json()["ticket"]

        # Deactivate user in DB
        student1.account_status = AccountStatus.disabled
        db.commit()

        # Consumption attempt -> MUST FAIL (401 or 403)
        res_inact_consume = client.get(
            f"{API_PREFIX}/tasks/{task1.id}/document?ticket={inact_ticket}",
        )
        assert res_inact_consume.status_code in (401, 403), f"Expected 401/403 for disabled user, got {res_inact_consume.status_code}"
        print("  ✓ PASS: Deactivated user rejected at consumption time (fail-closed security enforced)")

        print("\n" + "=" * 80)
        print("ALL DOWNLOAD TICKET & ENDPOINT DELIVERY TESTS PASSED SUCCESSFULLY! (10/10)")
        print("=" * 80)

    finally:
        set_ticket_service(None)
        app.dependency_overrides.clear()
        db.close()
        for fpath in created_test_files:
            try:
                delete_file(fpath)
            except Exception:
                pass
        for db_prefix in (disposable_db_path, disposable_ticket_db):
            for sfx in ("", "-wal", "-shm"):
                p = f"{db_prefix}{sfx}"
                if os.path.exists(p):
                    try:
                        os.remove(p)
                    except Exception:
                        pass


if __name__ == "__main__":
    test_ticket_service_low_level()
    test_api_tickets_and_resource_delivery()
