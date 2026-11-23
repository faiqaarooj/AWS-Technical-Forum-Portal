"""Storage service for Supabase Storage integration with secure direct-upload architecture.

Enforces:
- Strict JWT authentication and role-based access control (RBAC).
- File size, MIME type, extension, and resource ownership validation.
- Server-side generated storage paths using cryptographically secure random identifiers (never trust client path).
- Private buckets for protected documents/submissions and public/private buckets for media.
- Ephemeral temporary storage for serverless PDF requirements parsing.
- Seamless local fallback for offline tests and local development.
"""

import os
import re
import uuid
import secrets
import mimetypes
from pathlib import Path
from typing import Optional, Dict, Any, Tuple
import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.config import settings
from app.models.user import User, UserRole, ADMIN_ROLES
from app.models.student_profile import StudentProfile
from app.models.task import Task
from app.models.learning_session import LearningSession
from app.models.curriculum import CurriculumResource, CurriculumWeek
from app.models.badge import Badge
from app.services.task_progress_service import verify_student_task_access


MAX_TOTAL_STORAGE_BYTES = 850 * 1024 * 1024  # 850 MB headroom ceiling (Free Tier limit: 1 GB)


class StorageCategoryConfig:
    def __init__(
        self,
        bucket_name: str,
        max_bytes: int,
        allowed_extensions: set,
        allowed_mimes: set,
        path_prefix: str,
        is_private: bool = True,
    ):
        self.bucket_name = bucket_name
        self.max_bytes = max_bytes
        self.allowed_extensions = {ext.lower() for ext in allowed_extensions}
        self.allowed_mimes = {m.lower() for m in allowed_mimes}
        self.path_prefix = path_prefix
        self.is_private = is_private


class StorageService:
    """Manages pre-signed upload URLs, metadata verification, and download delivery."""

    def __init__(self):
        self._categories: Dict[str, StorageCategoryConfig] = {
            "avatar": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_AVATARS", "avatars"),
                max_bytes=2 * 1024 * 1024,
                allowed_extensions={".jpg", ".jpeg", ".png", ".webp"},
                allowed_mimes={"image/jpeg", "image/png", "image/webp"},
                path_prefix="avatars",
                is_private=False,
            ),
            "student_avatar": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_AVATARS", "avatars"),
                max_bytes=2 * 1024 * 1024,
                allowed_extensions={".jpg", ".jpeg", ".png", ".webp"},
                allowed_mimes={"image/jpeg", "image/png", "image/webp"},
                path_prefix="avatars/students",
                is_private=False,
            ),
            "badge_artwork": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_BADGES", "badges"),
                max_bytes=2 * 1024 * 1024,
                allowed_extensions={".jpg", ".jpeg", ".png", ".webp", ".svg"},
                allowed_mimes={"image/jpeg", "image/png", "image/webp", "image/svg+xml"},
                path_prefix="badges",
                is_private=False,
            ),
            "task_document": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_TASKS", "task-documents"),
                max_bytes=15 * 1024 * 1024,
                allowed_extensions={".pdf", ".docx", ".txt", ".md", ".markdown", ".zip"},
                allowed_mimes={
                    "application/pdf",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "text/plain",
                    "text/markdown",
                    "application/zip",
                    "application/x-zip-compressed",
                    "application/octet-stream",
                },
                path_prefix="tasks",
                is_private=True,
            ),
            "curriculum_resource": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_CURRICULUM", "curriculum-resources"),
                max_bytes=20 * 1024 * 1024,
                allowed_extensions={".pdf", ".docx", ".pptx", ".xlsx", ".zip", ".mp4", ".md", ".txt", ".tar.gz"},
                allowed_mimes={
                    "application/pdf",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "application/zip",
                    "video/mp4",
                    "text/plain",
                    "text/markdown",
                    "application/octet-stream",
                },
                path_prefix="curriculum",
                is_private=True,
            ),
            "session_resource": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_SESSIONS", "session-resources"),
                max_bytes=20 * 1024 * 1024,
                allowed_extensions={".pdf", ".docx", ".pptx", ".xlsx", ".zip", ".mp4", ".md", ".txt"},
                allowed_mimes={
                    "application/pdf",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "application/zip",
                    "video/mp4",
                    "text/plain",
                    "text/markdown",
                    "application/octet-stream",
                },
                path_prefix="sessions",
                is_private=True,
            ),
            "submission_file": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_SUBMISSIONS", "submissions"),
                max_bytes=15 * 1024 * 1024,
                allowed_extensions={".zip", ".pdf", ".tar.gz", ".txt", ".md", ".docx"},
                allowed_mimes={
                    "application/zip",
                    "application/x-zip-compressed",
                    "application/pdf",
                    "text/plain",
                    "text/markdown",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    "application/octet-stream",
                },
                path_prefix="submissions",
                is_private=True,
            ),
            "temp_pdf": StorageCategoryConfig(
                bucket_name=getattr(settings, "SUPABASE_STORAGE_BUCKET_TEMP", "temp-uploads"),
                max_bytes=15 * 1024 * 1024,
                allowed_extensions={".pdf", ".md", ".markdown", ".txt"},
                allowed_mimes={"application/pdf", "text/plain", "text/markdown", "application/octet-stream"},
                path_prefix="temp/pdf",
                is_private=True,
            ),
        }

    def get_category_config(self, category: str) -> StorageCategoryConfig:
        cfg = self._categories.get(category)
        if not cfg:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown upload category: '{category}'. Allowed: {list(self._categories.keys())}",
            )
        return cfg

    def validate_file_metadata(
        self,
        category: str,
        file_name: str,
        file_size: int,
        mime_type: Optional[str] = None,
    ) -> StorageCategoryConfig:
        cfg = self.get_category_config(category)

        # File size check
        if file_size <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File size must be greater than 0.")
        if file_size > cfg.max_bytes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File exceeds maximum size limit of {cfg.max_bytes // (1024 * 1024)}MB for {category}.",
            )

        # Extension check
        ext = Path(file_name).suffix.lower()
        if not ext or ext not in cfg.allowed_extensions:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File extension '{ext}' not allowed for {category}. Allowed: {sorted(list(cfg.allowed_extensions))}",
            )

        # MIME type check if supplied
        if mime_type:
            cleaned_mime = mime_type.split(";")[0].strip().lower()
            if cleaned_mime not in cfg.allowed_mimes and cleaned_mime != "application/octet-stream":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"MIME type '{cleaned_mime}' not allowed for {category}.",
                )

        return cfg

    def authorize_upload_request(
        self,
        category: str,
        resource_id: Optional[str],
        current_user: User,
        db: Session,
    ) -> None:
        """Validate RBAC and ownership permissions before issuing upload URL."""
        if category in ("task_document", "curriculum_resource", "session_resource", "badge_artwork", "temp_pdf"):
            if not current_user.is_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Only administrators can upload {category}.",
                )

        elif category == "avatar":
            # Users can upload their own avatar; admins can upload for anyone
            target_user_id = int(resource_id) if resource_id else current_user.id
            if target_user_id != current_user.id and not current_user.is_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot upload avatar for another user.",
                )

        elif category == "student_avatar":
            if not current_user.is_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only administrators can upload student avatars.",
                )

        elif category == "submission_file":
            # Requires valid enrolled student assigned to the task
            if not resource_id:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing task resource ID.")
            try:
                task_id = int(resource_id)
            except ValueError:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid task ID.")

            task = db.query(Task).filter(Task.id == task_id).first()
            if not task:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")

            if current_user.role == UserRole.student:
                if not verify_student_task_access(db, current_user, task):
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this task.")

    def enforce_storage_headroom(self, db: Session, additional_bytes: int = 0) -> None:
        """Enforces that total project storage remains safely below Supabase Free Tier 1 GB limit."""
        try:
            from sqlalchemy import text
            result = db.execute(text("SELECT COALESCE(SUM((metadata->>'size')::bigint), 0) FROM storage.objects")).scalar()
            current_total = int(result or 0)
            if (current_total + additional_bytes) > MAX_TOTAL_STORAGE_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail="Free Tier Storage Quota Protection: Total storage headroom threshold reached (850 MB of 1 GB). Please delete unused files before uploading.",
                )
        except HTTPException:
            raise
        except Exception:
            pass

    def generate_storage_path(
        self,
        category: str,
        resource_id: Optional[str],
        file_name: str,
        user_id: int,
    ) -> str:
        """Server-side generation of unpredictable UUID storage path."""
        cfg = self.get_category_config(category)
        ext = Path(file_name).suffix.lower()
        unique_token = secrets.token_hex(16)

        if category == "avatar":
            target_id = resource_id or str(user_id)
            return f"avatars/{target_id}/{unique_token}{ext}"
        elif category == "student_avatar":
            target_id = resource_id or str(user_id)
            return f"avatars/students/{target_id}/{unique_token}{ext}"
        elif category == "badge_artwork":
            badge_id = resource_id or "new"
            return f"badges/{badge_id}/{unique_token}{ext}"
        elif category == "task_document":
            task_id = resource_id or "new"
            return f"tasks/{task_id}/{unique_token}{ext}"
        elif category == "curriculum_resource":
            res_id = resource_id or "general"
            return f"curriculum/{res_id}/{unique_token}{ext}"
        elif category == "session_resource":
            sess_id = resource_id or "general"
            return f"sessions/{sess_id}/{unique_token}{ext}"
        elif category == "submission_file":
            task_id = resource_id or "general"
            return f"submissions/{task_id}/{user_id}/{unique_token}{ext}"
        elif category == "temp_pdf":
            return f"temp/pdf/{user_id}/{unique_token}{ext}"
        else:
            return f"misc/{user_id}/{unique_token}{ext}"

    def create_signed_upload_url(
        self,
        category: str,
        resource_id: Optional[str],
        file_name: str,
        file_size: int,
        mime_type: Optional[str],
        current_user: User,
        db: Session,
    ) -> Dict[str, Any]:
        """Validate request and generate authenticated direct signed upload URL."""
        cfg = self.validate_file_metadata(category, file_name, file_size, mime_type)
        self.authorize_upload_request(category, resource_id, current_user, db)
        self.enforce_storage_headroom(db, file_size)

        storage_path = self.generate_storage_path(category, resource_id, file_name, current_user.id)
        ttl = int(getattr(settings, "STORAGE_SIGNED_URL_TTL_SECONDS", 300))

        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            # Call Supabase Storage REST API
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            url_endpoint = f"{supabase_url}/storage/v1/object/upload/sign/{cfg.bucket_name}/{storage_path}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
                "Content-Type": "application/json",
            }
            try:
                resp = httpx.post(url_endpoint, json={"expiresIn": ttl}, headers=headers, timeout=5.0)
                if resp.status_code != 200:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail=f"Supabase storage signing failed: {resp.text}",
                    )
                data = resp.json()
                relative_url = data.get("url") or data.get("signedURL")
                full_upload_url = f"{supabase_url}{relative_url}" if relative_url.startswith("/") else relative_url

                return {
                    "upload_url": full_upload_url,
                    "file_key": storage_path,
                    "bucket": cfg.bucket_name,
                    "category": category,
                    "expires_in": ttl,
                    "storage_backend": "supabase",
                }
            except Exception as e:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Error connecting to Supabase storage: {str(e)}",
                )

        # Local development / mock fallback mode
        return {
            "upload_url": f"/api/v1/storage/mock-upload?key={storage_path}",
            "file_key": storage_path,
            "bucket": cfg.bucket_name,
            "category": category,
            "expires_in": ttl,
            "storage_backend": "local",
        }

    def verify_object_exists(self, bucket: str, file_key: str) -> bool:
        """Verify that uploaded object exists in storage before recording metadata."""
        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            info_url = f"{supabase_url}/storage/v1/object/info/public/{bucket}/{file_key}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
            }
            try:
                resp = httpx.get(info_url, headers=headers, timeout=5.0)
                return resp.status_code == 200
            except Exception:
                return False

        # Local fallback: verify key syntax and safe boundaries
        return bool(file_key and ".." not in file_key and not file_key.startswith("/"))

    def get_bucket_for_key(self, file_key: str) -> str:
        """Resolve target bucket from key prefix or category default."""
        clean_key = str(file_key).lstrip("/")
        if clean_key.startswith("avatars"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_AVATARS", "avatars")
        elif clean_key.startswith("badges"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_BADGES", "badges")
        elif clean_key.startswith("tasks"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_TASKS", "task-documents")
        elif clean_key.startswith("curriculum"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_CURRICULUM", "curriculum-resources")
        elif clean_key.startswith("sessions"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_SESSIONS", "session-resources")
        elif clean_key.startswith("submissions"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_SUBMISSIONS", "submissions")
        elif clean_key.startswith("temp/pdf") or clean_key.startswith("temp"):
            return getattr(settings, "SUPABASE_STORAGE_BUCKET_TEMP", "temp-uploads")
        return getattr(settings, "SUPABASE_STORAGE_BUCKET_TASKS", "task-documents")

    def get_signed_download_url(
        self,
        bucket: str,
        file_key: str,
        expires_in: int = 60,
        download_filename: Optional[str] = None,
    ) -> str:
        """Create a signed download URL for private bucket objects."""
        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            sign_url = f"{supabase_url}/storage/v1/object/sign/{bucket}/{file_key}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
                "Content-Type": "application/json",
            }
            try:
                resp = httpx.post(sign_url, json={"expiresIn": expires_in}, headers=headers, timeout=5.0)
                if resp.status_code == 200:
                    data = resp.json()
                    rel = data.get("signedURL")
                    base_url = f"{supabase_url}{rel}" if rel.startswith("/") else rel
                    if download_filename:
                        from urllib.parse import quote
                        delimiter = "&" if "?" in base_url else "?"
                        base_url = f"{base_url}{delimiter}download={quote(download_filename)}"
                    return base_url
            except Exception:
                pass

        dl_param = f"&download={download_filename}" if download_filename else ""
        return f"/api/v1/storage/download?bucket={bucket}&key={file_key}{dl_param}"

    def upload_bytes(
        self,
        bucket: str,
        file_key: str,
        content: bytes,
        content_type: str = "application/octet-stream",
    ) -> bool:
        """Directly upload bytes to Supabase Storage via REST API (used by serverless fallback / legacy adapter)."""
        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            post_url = f"{supabase_url}/storage/v1/object/{bucket}/{file_key}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
                "Content-Type": content_type,
                "x-upsert": "true",
            }
            resp = httpx.post(post_url, content=content, headers=headers, timeout=15.0)
            return resp.status_code in (200, 201)

        # Local fallback if in local development mode
        local_path = Path(settings.UPLOAD_DIR) / file_key
        local_path.parent.mkdir(parents=True, exist_ok=True)
        local_path.write_bytes(content)
        return True

    def download_file_bytes(self, bucket: str, file_key: str) -> bytes:
        """Fetch bytes for server-side processing (e.g. PDF parsing)."""
        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            get_url = f"{supabase_url}/storage/v1/object/{bucket}/{file_key}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
            }
            resp = httpx.get(get_url, headers=headers, timeout=15.0)
            if resp.status_code == 200:
                return resp.content
            raise RuntimeError(f"Failed to fetch object from storage: {resp.status_code}")

        # Local fallback if stored in upload dir
        local_path = Path(settings.UPLOAD_DIR) / file_key
        if local_path.is_file():
            return local_path.read_bytes()
        raise FileNotFoundError(f"Object not found: {file_key}")

    def delete_object(self, bucket: str, file_key: str) -> bool:
        """Delete object from storage."""
        if settings.STORAGE_BACKEND == "supabase" and settings.SUPABASE_URL and settings.SUPABASE_KEY:
            supabase_url = settings.SUPABASE_URL.rstrip("/")
            del_url = f"{supabase_url}/storage/v1/object/{bucket}/{file_key}"
            headers = {
                "Authorization": f"Bearer {settings.SUPABASE_KEY}",
                "apikey": settings.SUPABASE_KEY,
            }
            try:
                resp = httpx.delete(del_url, headers=headers, timeout=5.0)
                return resp.status_code == 200
            except Exception:
                return False
        return True


storage_service = StorageService()

