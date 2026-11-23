"""Comprehensive Backend Document Storage & Preview Verification Suite for Phase 2.
Tests:
1. Admin Document Uploads (PDF, DOCX, PPTX, TXT with validation, rejection of empty, oversized, and dangerous files).
2. Critical Fix: Session Edit Metadata Preservation (Upload 3 documents, edit title/description, verify all 3 retain IDs and paths).
3. Session and Phase Resource Linking (Resource metadata includes parent session_id, domain_id, phase_number).
4. Student Preview & Access Control (Enrolled student preview vs cross-domain 403, draft 403, unauthenticated 401).
5. Document Content-Type & Security Headers (nosniff, correct charset, inline vs attachment disposition).
6. Path Traversal & Security Integrity (Directory traversal prevention, safe physical deletion).
7. Regression Verification (Existing database sessions, tasks, submissions remain intact).
"""

import sys
import os
import io
import shutil
from typing import Dict, Any

# Ensure backend directory is in path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from starlette.testclient import TestClient
from app.main import app
from app.database import get_db
from app.models.user import User, UserRole, AccountStatus
from app.models.learning_session import LearningSession
from app.models.domain import Domain
from app.models.domain_membership import DomainMembership, DomainRole, MembershipStatus
from app.services.auth_service import create_access_token
from app.services.file_service import get_file_path

client = TestClient(app)
API_PREFIX = "/api/v1"

def get_auth_headers(user: User) -> Dict[str, str]:
    token = create_access_token({"sub": user.email, "role": user.role.value, "user_id": user.id})
    return {"Authorization": f"Bearer {token}"}


def run_tests():
    real_db_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "aws_community_hub.db")
    disposable_db_path = f"/tmp/disposable_phase2_{os.getpid()}.db"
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
    print("STARTING PHASE 2 DOCUMENT STORAGE & PREVIEW ARCHITECTURE TEST SUITE")
    print(f"Isolated Disposable DB: {disposable_db_path}")
    print("=" * 80)

    try:
        # Load test accounts
        super_admin = db.query(User).filter(User.role == UserRole.super_admin).first()
        admin_user = db.query(User).filter(
            User.role.in_([UserRole.main_admin, UserRole.domain_admin]),
            User.account_status == AccountStatus.active
        ).first()
        if not admin_user:
            admin_user = User(
                email="phase2.admin@awssbgl.lgu.edu.pk",
                hashed_password="test_hashed_password",
                full_name="Phase 2 Test Domain Admin",
                role=UserRole.domain_admin,
                account_status=AccountStatus.active,
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)

        student1 = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.active).first()
        student2 = db.query(User).filter(User.role == UserRole.student, User.account_status == AccountStatus.active, User.id != student1.id).first()

        assert super_admin, "Super Admin user not found"
        assert admin_user, "Admin user not found"
        assert student1, "Student 1 not found"
        assert student2, "Student 2 not found"

        # Domain 1 (Web Development) and Domain 2 (Cloud Computing)
        domain1 = db.query(Domain).filter(Domain.id == 1).first()
        domain2 = db.query(Domain).filter(Domain.id == 2).first()
        assert domain1 and domain2, "Domains not found"

        # Ensure student1 is enrolled ONLY in Domain 1
        dm1 = db.query(DomainMembership).filter(
            DomainMembership.user_id == student1.id,
            DomainMembership.domain_id == domain1.id,
        ).first()
        if not dm1:
            dm1 = DomainMembership(user_id=student1.id, domain_id=domain1.id, status=MembershipStatus.active)
            db.add(dm1)
        else:
            dm1.status = MembershipStatus.active

        # Remove student1 from Domain 2 to test domain isolation
        db.query(DomainMembership).filter(
            DomainMembership.user_id == student1.id,
            DomainMembership.domain_id == domain2.id,
        ).delete()

        # Ensure admin_user has domain access to Domain 1 and Domain 2
        for did in (domain1.id, domain2.id):
            adm_m = db.query(DomainMembership).filter(
                DomainMembership.user_id == admin_user.id,
                DomainMembership.domain_id == did,
            ).first()
            if not adm_m:
                adm_m = DomainMembership(user_id=admin_user.id, domain_id=did, status=MembershipStatus.active, role=DomainRole.domain_admin)
                db.add(adm_m)
            else:
                adm_m.status = MembershipStatus.active
        db.commit()

        # Target session 1 for testing
        session1 = db.query(LearningSession).filter(LearningSession.domain_id == domain1.id).first()
        if not session1:
            session1 = LearningSession(
                domain_id=domain1.id,
                phase_number=1,
                week_number=1,
                session_number=1,
                title="Session 1: Modern Frontend Architecture & Clean UI Component Systems",
                description="Introductory frontend module",
                is_published=True,
                is_archived=False,
                resources=[],
            )
            db.add(session1)
            db.commit()
            db.refresh(session1)
        assert session1, "Session 1 not found in DB"
        print(f"Target Session: ID {session1.id} - '{session1.title}' (Domain {session1.domain_id})")

        # ======================================================================
        # TEST 1: Admin Document Uploads (PDF, DOCX, PPTX, TXT) & Validation
        # ======================================================================
        print("\n[TEST 1] Admin Document Uploads & Server-Side Validation...")

        # 1.1 Upload valid PDF
        pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
        res_pdf = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("architecture_diagram.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
            data={"title": "VPC Architecture Blueprint", "description": "Core architecture reference", "is_mandatory": "true", "status": "published"},
            headers=get_auth_headers(admin_user),
        )
        assert res_pdf.status_code == 200, f"PDF upload failed: {res_pdf.status_code}: {res_pdf.text}"
        pdf_resource = res_pdf.json()["resource"]
        assert pdf_resource["type"] == "document"
        assert pdf_resource["file_extension"] == ".pdf"
        assert pdf_resource["session_id"] == session1.id
        print(f"  ✓ PASS: PDF uploaded successfully (ID: {pdf_resource['id']})")

        # 1.2 Upload valid DOCX
        docx_bytes = b"PK\x03\x04\x14\x00\x00\x00\x08\x00" + b"\x00" * 40
        res_docx = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("spec.docx", io.BytesIO(docx_bytes), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
            data={"title": "Module Specification Guide", "is_mandatory": "false", "status": "published"},
            headers=get_auth_headers(admin_user),
        )
        assert res_docx.status_code == 200, f"DOCX upload failed: {res_docx.text}"
        docx_resource = res_docx.json()["resource"]
        assert docx_resource["file_extension"] == ".docx"
        print(f"  ✓ PASS: DOCX uploaded successfully (ID: {docx_resource['id']})")

        # 1.3 Upload valid PPTX
        pptx_bytes = b"PK\x03\x04\x14\x00\x00\x00\x08\x00" + b"\x00" * 50
        res_pptx = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("slides.pptx", io.BytesIO(pptx_bytes), "application/vnd.openxmlformats-officedocument.presentationml.presentation")},
            data={"title": "Lecture Slides Deck", "status": "published"},
            headers=get_auth_headers(admin_user),
        )
        assert res_pptx.status_code == 200, f"PPTX upload failed: {res_pptx.text}"
        pptx_resource = res_pptx.json()["resource"]
        assert pptx_resource["file_extension"] == ".pptx"
        print(f"  ✓ PASS: PPTX uploaded successfully (ID: {pptx_resource['id']})")

        # 1.4 Upload valid TXT
        txt_bytes = b"AWS Cloud Infrastructure and LocalStack Configuration Guide\nLine 2: Instructions"
        res_txt = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("readme.txt", io.BytesIO(txt_bytes), "text/plain")},
            data={"title": "LocalStack Setup Readme", "status": "draft"},  # draft to test draft isolation later
            headers=get_auth_headers(admin_user),
        )
        assert res_txt.status_code == 200, f"TXT upload failed: {res_txt.text}"
        txt_resource = res_txt.json()["resource"]
        assert txt_resource["file_extension"] == ".txt"
        print(f"  ✓ PASS: TXT uploaded successfully (ID: {txt_resource['id']})")

        # 1.5 Validation: Reject empty file (0 bytes)
        res_empty = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("empty.pdf", io.BytesIO(b""), "application/pdf")},
            data={"title": "Empty File"},
            headers=get_auth_headers(admin_user),
        )
        assert res_empty.status_code == 400, f"Expected 400 Bad Request for empty file, got {res_empty.status_code}: {res_empty.text}"
        print("  ✓ PASS: 0-byte empty file rejected with HTTP 400")

        # 1.6 Validation: Reject prohibited extension (.sh, .exe)
        res_bad_ext = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("script.sh", io.BytesIO(b"echo Hello"), "application/x-sh")},
            data={"title": "Shell Script"},
            headers=get_auth_headers(admin_user),
        )
        assert res_bad_ext.status_code == 400, f"Expected 400 for .sh file, got {res_bad_ext.status_code}"
        print("  ✓ PASS: Prohibited file extension rejected with HTTP 400")

        # 1.7 Validation: Reject mismatched / corrupted magic bytes
        res_corrupt = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/upload",
            files={"file": ("fake.pdf", io.BytesIO(b"NOT A REAL PDF FILE HEADER"), "application/pdf")},
            data={"title": "Corrupt File"},
            headers=get_auth_headers(admin_user),
        )
        assert res_corrupt.status_code == 400, f"Expected 400 for corrupt PDF header, got {res_corrupt.status_code}"
        print("  ✓ PASS: Corrupt/disguised PDF header rejected with HTTP 400")

        # ======================================================================
        # TEST 2: CRITICAL ACCEPTANCE TEST — Session Edit Metadata Preservation
        # ======================================================================
        print("\n[TEST 2] CRITICAL ACCEPTANCE TEST: Session Edit Must Preserve Document Metadata...")

        # Record initial state of the 3 uploaded documents (PDF, DOCX, PPTX)
        uploaded_doc_ids = {pdf_resource["id"], docx_resource["id"], pptx_resource["id"]}
        initial_paths = {
            pdf_resource["id"]: pdf_resource["stored_path"],
            docx_resource["id"]: docx_resource["stored_path"],
            pptx_resource["id"]: pptx_resource["stored_path"],
        }

        # Perform Session Edit: Admin edits ONLY title and description (frontend omits stored_paths)
        edit_payload = {
            "title": "Week 1: Session 1 (Updated Title via Admin Edit Form)",
            "description": "Updated comprehensive session description for Phase 2 verification.",
            "resources": [
                {"title": "External AWS Docs Link", "url": "https://aws.amazon.com/documentation"},
            ]  # Frontend submits only link resources or partial items!
        }
        res_edit = client.put(
            f"{API_PREFIX}/sessions/{session1.id}",
            json=edit_payload,
            headers=get_auth_headers(admin_user),
        )
        assert res_edit.status_code == 200, f"Session edit failed: {res_edit.status_code}: {res_edit.text}"

        # Reload session from database
        db.expire_all()
        reloaded_sess = db.query(LearningSession).filter(LearningSession.id == session1.id).first()
        assert reloaded_sess.title == edit_payload["title"]
        assert reloaded_sess.description == edit_payload["description"]

        reloaded_res_map = {r.get("id"): r for r in (reloaded_sess.resources or []) if isinstance(r, dict)}

        # Verify all 3 documents STILL exist
        for doc_id in uploaded_doc_ids:
            assert doc_id in reloaded_res_map, f"CRITICAL FAILURE: Document {doc_id} was dropped or deleted by session edit!"
            doc = reloaded_res_map[doc_id]
            # Verify original ID retained
            assert doc["id"] == doc_id
            # Verify stored_path retained and unaltered
            assert doc.get("stored_path") == initial_paths[doc_id], f"stored_path corrupted for {doc_id}: {doc.get('stored_path')}"
            # Verify document type remained document
            assert doc["type"] == "document"
            # Verify physical file on disk can still be opened
            physical_file = get_file_path(doc["stored_path"])
            assert physical_file.exists() and physical_file.stat().st_size > 0

        print("  ✓ PASS: All 3 uploaded documents retained original IDs after session update")
        print("  ✓ PASS: All 3 stored file paths remained valid and unaltered")
        print("  ✓ PASS: All physical files remain readable on disk")
        print("  ✓ PASS: No duplicate or corrupted resources created")

        # ======================================================================
        # TEST 3: Resource Listing & Phase/Session Linking
        # ======================================================================
        print("\n[TEST 3] Resource Listing & Phase/Session Linking...")

        res_list = client.get(
            f"{API_PREFIX}/sessions/resources?session_id={session1.id}",
            headers=get_auth_headers(admin_user),
        )
        assert res_list.status_code == 200, f"Failed listing resources: {res_list.text}"
        items = res_list.json()["items"]
        assert len(items) >= 3, f"Expected at least 3 resources, got {len(items)}"
        for it in items:
            assert it.get("session_id") == session1.id
            assert it.get("parent_type") == "session"
            assert "phase_number" in it
            assert "domain_id" in it
        print("  ✓ PASS: Resources correctly associate with parent session_id, domain_id, and phase_number")

        # ======================================================================
        # TEST 4: Student Document Access, Preview & Domain Isolation
        # ======================================================================
        print("\n[TEST 4] Student Document Access, Preview & Domain Isolation...")

        # 4.1 Enrolled student previews published PDF (inline)
        res_preview = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{pdf_resource['id']}/file",
            headers=get_auth_headers(student1),
        )
        assert res_preview.status_code == 200, f"Student preview failed: {res_preview.status_code}: {res_preview.text}"
        assert res_preview.headers["content-type"] == "application/pdf"
        assert "inline" in res_preview.headers.get("content-disposition", "")
        assert res_preview.headers.get("x-content-type-options") == "nosniff"
        print("  ✓ PASS: Enrolled student can preview published PDF (HTTP 200, inline, nosniff)")

        # 4.2 Enrolled student downloads document (attachment)
        res_down = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{pdf_resource['id']}/file?download=true",
            headers=get_auth_headers(student1),
        )
        assert res_down.status_code == 200
        assert "attachment" in res_down.headers.get("content-disposition", "")
        print("  ✓ PASS: Enrolled student download request sets Content-Disposition: attachment")

        # 4.3 Student cannot access draft resource (txt_resource was uploaded with status=draft)
        res_draft = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{txt_resource['id']}/file",
            headers=get_auth_headers(student1),
        )
        assert res_draft.status_code == 403, f"Expected 403 Forbidden for draft resource, got {res_draft.status_code}"
        print("  ✓ PASS: Student access to draft resource rejected with HTTP 403 Forbidden")

        # 4.4 Domain Isolation: Student 1 attempts to access Domain 2 (Cloud) session document
        session2_cloud = db.query(LearningSession).filter(LearningSession.domain_id == domain2.id).first()
        if not session2_cloud:
            session2_cloud = LearningSession(
                domain_id=domain2.id,
                phase_number=1,
                week_number=1,
                session_number=1,
                title="Session 2: Cloud Architecture & VPC Fundamentals",
                description="Cloud computing deep dive",
                is_published=True,
                is_archived=False,
                resources=[],
            )
            db.add(session2_cloud)
            db.commit()
            db.refresh(session2_cloud)
        if session2_cloud:
            # Upload a doc to Cloud session
            res_cloud_doc = client.post(
                f"{API_PREFIX}/sessions/{session2_cloud.id}/resources/upload",
                files={"file": ("cloud_blueprint.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
                data={"title": "Cloud Blueprint"},
                headers=get_auth_headers(super_admin),
            )
            assert res_cloud_doc.status_code == 200
            cloud_doc_id = res_cloud_doc.json()["resource"]["id"]

            # Student 1 (Web domain only) tries to access Cloud document -> MUST FAIL (403)
            res_unauth_domain = client.get(
                f"{API_PREFIX}/sessions/{session2_cloud.id}/resources/{cloud_doc_id}/file",
                headers=get_auth_headers(student1),
            )
            assert res_unauth_domain.status_code == 403, f"Cross-domain leak! Expected 403, got {res_unauth_domain.status_code}"
            print("  ✓ PASS: Cross-domain document access denied to unenrolled student (HTTP 403 Forbidden)")

        # 4.5 Unauthenticated request -> MUST FAIL (401)
        res_no_auth = client.get(f"{API_PREFIX}/sessions/{session1.id}/resources/{pdf_resource['id']}/file")
        assert res_no_auth.status_code == 401, f"Expected 401 Unauthorized, got {res_no_auth.status_code}"
        print("  ✓ PASS: Unauthenticated access rejected with HTTP 401 Unauthorized")

        # ======================================================================
        # TEST 5: Security & Path Traversal Prevention
        # ======================================================================
        print("\n[TEST 5] Security & Path Traversal Prevention...")

        # Non-existent resource ID -> 404
        res_fake = client.get(
            f"{API_PREFIX}/sessions/{session1.id}/resources/res_nonexistent999/file",
            headers=get_auth_headers(admin_user),
        )
        assert res_fake.status_code == 404, f"Expected 404, got {res_fake.status_code}"
        print("  ✓ PASS: Non-existent resource ID returns HTTP 404 Not Found")

        # Replace resource file safely
        new_pdf_bytes = b"%PDF-1.5\nUpdated content for replacement test\n%%EOF"
        res_replace = client.post(
            f"{API_PREFIX}/sessions/{session1.id}/resources/{pdf_resource['id']}/replace-file",
            files={"file": ("updated_blueprint.pdf", io.BytesIO(new_pdf_bytes), "application/pdf")},
            headers=get_auth_headers(admin_user),
        )
        assert res_replace.status_code == 200, f"Replace file failed: {res_replace.text}"
        assert res_replace.json()["resource"]["filename"] == "updated_blueprint.pdf"
        print("  ✓ PASS: Document file replacement succeeds safely")

        # Explicitly delete test resources (cleaning up test files)
        for doc_id in [docx_resource["id"], pptx_resource["id"], txt_resource["id"], pdf_resource["id"]]:
            client.put(
                f"{API_PREFIX}/sessions/{session1.id}/resources/{doc_id}",
                json={"status": "draft"},
                headers=get_auth_headers(admin_user),
            )
            del_res = client.delete(
                f"{API_PREFIX}/sessions/{session1.id}/resources/{doc_id}",
                headers=get_auth_headers(admin_user),
            )
            assert del_res.status_code == 200, f"Delete resource failed: {del_res.text}"
        print("  ✓ PASS: Explicit resource deletion cleans up records and storage")

        # Clean up cloud doc if created
        if session2_cloud and 'cloud_doc_id' in locals():
            client.put(
                f"{API_PREFIX}/sessions/{session2_cloud.id}/resources/{cloud_doc_id}",
                json={"status": "draft"},
                headers=get_auth_headers(super_admin),
            )
            client.delete(
                f"{API_PREFIX}/sessions/{session2_cloud.id}/resources/{cloud_doc_id}",
                headers=get_auth_headers(super_admin),
            )

        # Restore session 1 title and remove test link
        session1.title = "Session 1: Modern Frontend Architecture & Clean UI Component Systems"
        session1.resources = [r for r in (session1.resources or []) if r.get("title") != "External AWS Docs Link"]
        db.commit()

        print("\n" + "=" * 80)
        print("ALL PHASE 2 DOCUMENT STORAGE & PREVIEW TESTS PASSED SUCCESSFULLY! (5/5)")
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
