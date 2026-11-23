"""Migration script for transitioning local filesystem file references to Supabase Storage.

Enforces:
- Dry-run mode by default (does not modify database or local files unless --execute is specified).
- Complete inventory of local file references across all 6 relevant models:
  1. users (avatar_path)
  2. badges (image_stored_path)
  3. tasks (requirement_doc_stored_path)
  4. curriculum_resources (file_url)
  5. learning_sessions (resources JSON stored_path)
  6. submission_files (stored_path)
- Missing file detection and reporting.
- Canonical Supabase storage key generation preserving original extensions and relationships.
- Idempotent execution (skips already migrated Supabase keys).
- Local files are preserved and never deleted during migration.
"""

import os
import sys
import json
import logging
import argparse
from pathlib import Path
from typing import Dict, List, Any, Optional

# Add backend directory to sys.path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.config import settings
from app.database import SessionLocal
from app.models.user import User
from app.models.badge import Badge
from app.models.task import Task
from app.models.curriculum import CurriculumResource
from app.models.learning_session import LearningSession
from app.models.submission_file import SubmissionFile
from app.services.file_service import is_storage_key
from app.services.storage_service import storage_service

logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
logger = logging.getLogger("file_migrator")


def build_file_inventory(db) -> Dict[str, List[Dict[str, Any]]]:
    """Inspect all database records referencing local files and classify their status."""
    inventory = {
        "users": [],
        "badges": [],
        "tasks": [],
        "curriculum_resources": [],
        "learning_sessions": [],
        "submission_files": [],
    }

    # 1. Users (avatar_path)
    for u in db.query(User).filter(User.avatar_path.isnot(None)).all():
        path = u.avatar_path
        migrated = is_storage_key(path)
        exists = os.path.exists(path) if not migrated else False
        new_key = f"avatars/{u.id}/{Path(path).name}" if not migrated else path
        inventory["users"].append({
            "id": u.id,
            "label": u.email,
            "current_path": path,
            "is_migrated": migrated,
            "file_exists_locally": exists,
            "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_AVATARS", "avatars"),
            "target_key": new_key,
        })

    # 2. Badges (image_stored_path)
    for b in db.query(Badge).filter(Badge.image_stored_path.isnot(None)).all():
        path = b.image_stored_path
        migrated = is_storage_key(path)
        exists = os.path.exists(path) if not migrated else False
        new_key = f"badges/{b.id}/{Path(path).name}" if not migrated else path
        inventory["badges"].append({
            "id": b.id,
            "label": b.title,
            "current_path": path,
            "is_migrated": migrated,
            "file_exists_locally": exists,
            "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_BADGES", "badges"),
            "target_key": new_key,
        })

    # 3. Tasks (requirement_doc_stored_path)
    for t in db.query(Task).filter(Task.requirement_doc_stored_path.isnot(None)).all():
        path = t.requirement_doc_stored_path
        migrated = is_storage_key(path)
        exists = os.path.exists(path) if not migrated else False
        new_key = f"tasks/{t.id}/{Path(path).name}" if not migrated else path
        inventory["tasks"].append({
            "id": t.id,
            "label": t.title,
            "current_path": path,
            "is_migrated": migrated,
            "file_exists_locally": exists,
            "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_TASKS", "task-documents"),
            "target_key": new_key,
        })

    # 4. Curriculum Resources (file_url)
    for cr in db.query(CurriculumResource).filter(CurriculumResource.file_url.isnot(None)).all():
        path = cr.file_url
        migrated = is_storage_key(path)
        exists = os.path.exists(path) if not migrated else False
        new_key = f"curriculum/{cr.id}/{Path(path).name}" if not migrated else path
        inventory["curriculum_resources"].append({
            "id": cr.id,
            "label": cr.title,
            "current_path": path,
            "is_migrated": migrated,
            "file_exists_locally": exists,
            "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_CURRICULUM", "curriculum-resources"),
            "target_key": new_key,
        })

    # 5. Learning Sessions (resources JSON)
    for s in db.query(LearningSession).filter(LearningSession.resources.isnot(None)).all():
        resources = s.resources
        if isinstance(resources, str):
            try:
                resources = json.loads(resources)
            except Exception:
                resources = []
        if isinstance(resources, list):
            for idx, r in enumerate(resources):
                if isinstance(r, dict) and r.get("stored_path"):
                    path = r["stored_path"]
                    migrated = is_storage_key(path)
                    exists = os.path.exists(path) if not migrated else False
                    res_id = r.get("id") or f"res_{idx}"
                    new_key = f"sessions/{s.id}/{Path(path).name}" if not migrated else path
                    inventory["learning_sessions"].append({
                        "id": s.id,
                        "resource_id": res_id,
                        "label": f"Session {s.id} - {r.get('title', 'resource')}",
                        "current_path": path,
                        "is_migrated": migrated,
                        "file_exists_locally": exists,
                        "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_SESSIONS", "session-resources"),
                        "target_key": new_key,
                    })

    # 6. Submission Files (stored_path)
    for sf in db.query(SubmissionFile).filter(SubmissionFile.stored_path.isnot(None)).all():
        path = sf.stored_path
        migrated = is_storage_key(path)
        exists = os.path.exists(path) if not migrated else False
        new_key = f"submissions/{sf.submission_id}/{Path(path).name}" if not migrated else path
        inventory["submission_files"].append({
            "id": sf.id,
            "label": sf.original_name or f"File {sf.id}",
            "current_path": path,
            "is_migrated": migrated,
            "file_exists_locally": exists,
            "target_bucket": getattr(settings, "SUPABASE_STORAGE_BUCKET_SUBMISSIONS", "submissions"),
            "target_key": new_key,
        })

    return inventory


def run_migration(execute: bool = False) -> Dict[str, Any]:
    """Execute dry-run or live file migration to Supabase Storage."""
    db = SessionLocal()
    try:
        inventory = build_file_inventory(db)
        total_references = sum(len(items) for items in inventory.values())
        already_migrated = sum(1 for items in inventory.values() for item in items if item["is_migrated"])
        local_present = sum(1 for items in inventory.values() for item in items if not item["is_migrated"] and item["file_exists_locally"])
        local_missing = sum(1 for items in inventory.values() for item in items if not item["is_migrated"] and not item["file_exists_locally"])

        summary = {
            "mode": "EXECUTE" if execute else "DRY-RUN",
            "total_references": total_references,
            "already_migrated": already_migrated,
            "local_present": local_present,
            "local_missing": local_missing,
            "inventory": inventory,
            "actions_taken": [],
        }

        print("\n" + "=" * 65)
        print(f"FILE STORAGE MIGRATION AUDIT [{summary['mode']}]")
        print("=" * 65)
        print(f"Total database file references: {total_references}")
        print(f"Already migrated Supabase keys:  {already_migrated}")
        print(f"Local files present on disk:    {local_present}")
        print(f"Local files missing from disk:  {local_missing}")
        print("-" * 65)

        for cat, items in inventory.items():
            if not items:
                continue
            print(f"\n[{cat.upper()}] ({len(items)} items):")
            for it in items:
                status_str = "ALREADY_MIGRATED" if it["is_migrated"] else ("PRESENT" if it["file_exists_locally"] else "MISSING")
                print(f"  - ID {it['id']} ({it['label']})")
                print(f"    Current: {it['current_path']} [{status_str}]")
                print(f"    Target:  {it['target_bucket']}/{it['target_key']}")

        if not execute:
            print("\n" + "=" * 65)
            print("DRY-RUN COMPLETE: Zero database records or local files modified.")
            print("To execute live migration to Supabase, run with --execute.")
            print("=" * 65 + "\n")
            return summary

        # Execution logic (when staging Supabase is configured and authorized)
        if settings.STORAGE_BACKEND != "supabase" or not settings.SUPABASE_URL or not settings.SUPABASE_KEY:
            raise RuntimeError("Live migration requires STORAGE_BACKEND='supabase', SUPABASE_URL, and SUPABASE_KEY to be configured.")

        # Process each category
        for u in inventory["users"]:
            if not u["is_migrated"] and u["file_exists_locally"]:
                content = Path(u["current_path"]).read_bytes()
                storage_service.upload_bytes(u["target_bucket"], u["target_key"], content, "image/png")
                db_user = db.query(User).filter(User.id == u["id"]).first()
                if db_user:
                    db_user.avatar_path = u["target_key"]
                    summary["actions_taken"].append(f"Migrated User {u['id']} avatar -> {u['target_key']}")

        for t in inventory["tasks"]:
            if not t["is_migrated"] and t["file_exists_locally"]:
                content = Path(t["current_path"]).read_bytes()
                storage_service.upload_bytes(t["target_bucket"], t["target_key"], content, "application/octet-stream")
                db_task = db.query(Task).filter(Task.id == t["id"]).first()
                if db_task:
                    db_task.requirement_doc_stored_path = t["target_key"]
                    summary["actions_taken"].append(f"Migrated Task {t['id']} doc -> {t['target_key']}")

        db.commit()
        print(f"\nLIVE MIGRATION COMPLETE: {len(summary['actions_taken'])} files uploaded and updated.")
        return summary

    finally:
        db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Supabase Storage File Migration Tool")
    parser.add_argument("--execute", action="store_true", help="Execute live migration (default is dry-run)")
    args = parser.parse_args()

    run_migration(execute=args.execute)

