"""File service — safe file storage and retrieval."""

import os
import re
import uuid
from pathlib import Path
from urllib.parse import urlparse
from fastapi import UploadFile
from typing import Optional
from starlette.responses import Response
from app.config import settings

# Disallowed dangerous/active extensions that must never be stored or served
DANGEROUS_EXTENSIONS = {
    ".exe", ".bat", ".cmd", ".sh", ".bash", ".bin", ".com", ".vbs",
    ".js", ".jsx", ".ts", ".tsx", ".py", ".pyc", ".rb", ".php", ".phtml",
    ".cgi", ".pl", ".jar", ".war", ".msi", ".dll", ".so", ".dylib",
    ".asp", ".aspx", ".jsp", ".htaccess", ".env", ".config",
    ".html", ".htm", ".xhtml", ".svg", ".svgz", ".swf", ".ps1",
}

# Approved allowlist for technical learning resources
ALLOWED_RESOURCE_EXTENSIONS = {
    ".pdf", ".docx", ".doc", ".pptx", ".ppt",
    ".xlsx", ".xls", ".txt", ".md", ".csv",
    ".json", ".yaml", ".yml", ".zip",
    ".png", ".jpg", ".jpeg", ".webp",
}


def validate_external_url(url: str) -> str:
    """Ensure external URLs strictly use HTTP or HTTPS with a valid host."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise ValueError("External URL is required.")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError("External URL must begin with http:// or https:// and include a valid domain.")
    return cleaned


def _ensure_upload_dir() -> Path:
    """Ensure upload directory exists and return its resolved absolute path."""
    raw = Path(settings.UPLOAD_DIR)
    if not raw.is_absolute():
        backend_dir = Path(__file__).resolve().parent.parent.parent
        upload_dir = (backend_dir / raw).resolve()
    else:
        upload_dir = raw.resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


def sanitize_filename(filename: str) -> str:
    """Sanitize original filename removing directory traversal characters, null bytes, and control characters."""
    if not filename:
        return "document"
    # Remove path delimiters and null characters
    clean = re.sub(r'[\x00/\\:*?"<>|]', '_', filename).strip()
    # Remove leading dots to prevent hidden files
    clean = clean.lstrip('.')
    return clean or "document"


def generate_safe_filename(original_name: str) -> str:
    """Generate a unique, safe filename preserving the original extension."""
    clean_name = sanitize_filename(original_name)
    ext = Path(clean_name).suffix.lower()
    if ext in DANGEROUS_EXTENSIONS:
        raise ValueError(f"File extension '{ext}' is prohibited for security reasons.")
    return f"{uuid.uuid4().hex}{ext}"


def validate_file_content(content: bytes, filename: str) -> None:
    """Validate file content integrity against magic numbers and ensure non-empty file."""
    if not content or len(content) == 0:
        raise ValueError("Uploaded file is empty (0 bytes).")

    ext = Path(filename).suffix.lower()

    # Magic byte verification for supported document & image types
    if ext == ".pdf":
        if not content.startswith(b"%PDF"):
            raise ValueError("Invalid PDF format: File content does not match PDF signature.")
    elif ext in (".docx", ".pptx", ".xlsx"):
        if not content.startswith(b"PK\x03\x04"):
            raise ValueError(f"Invalid {ext.upper()[1:]} format: File content does not match OpenXML archive signature.")
    elif ext == ".png":
        if not content.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("Invalid PNG image format.")
    elif ext in (".jpg", ".jpeg"):
        if not content.startswith(b"\xff\xd8\xff"):
            raise ValueError("Invalid JPEG image format.")
    elif ext == ".webp":
        if len(content) < 12 or content[:4] != b"RIFF" or content[8:12] != b"WEBP":
            raise ValueError("Invalid WebP image format.")
    elif ext in (".txt", ".md", ".csv", ".json", ".yaml", ".yml"):
        # Plain text & structured text formats must not contain binary null bytes
        if b"\x00" in content[:4096]:
            raise ValueError("Invalid text file: Binary data detected.")
    elif ext == ".zip":
        if not (content.startswith(b"PK\x03\x04") or content.startswith(b"PK\x05\x06")):
            raise ValueError("Invalid ZIP format: File content does not match ZIP archive signature.")


def is_storage_key(stored_path: Optional[str]) -> bool:
    """Return True if stored_path is a Supabase storage object key rather than a local filesystem path."""
    if not stored_path:
        return False
    path_str = str(stored_path).strip()
    if path_str.startswith("/") or path_str.startswith("./") or ":\\" in path_str:
        return False
    prefixes = ("avatars", "badges", "tasks", "curriculum", "sessions", "submissions", "temp")
    return any(path_str.startswith(p) for p in prefixes)


async def save_upload(
    file: UploadFile,
    subfolder: str = "",
    max_bytes: int = None,
    category: Optional[str] = None,
    resource_id: Optional[str] = None,
) -> dict:
    """Save an uploaded file with strict validation.
    Supports Supabase Storage for production serverless, and local disk for local development.
    Returns dict with stored_path, original_name, mime_type, size_bytes.
    """
    safe_original = sanitize_filename(file.filename or "upload")
    safe_name = generate_safe_filename(safe_original)

    content = await file.read()
    if max_bytes is not None and len(content) > max_bytes:
        limit_mb = max_bytes / (1024 * 1024)
        raise ValueError(f"File exceeds maximum allowed size of {limit_mb:.0f} MB.")
    validate_file_content(content, safe_original)

    # 1. Supabase Storage Mode (Production Serverless Mode)
    if settings.STORAGE_BACKEND == "supabase":
        from app.services.storage_service import storage_service
        cat = category
        if not cat:
            sub = (subfolder or "").lower()
            if "avatar" in sub:
                cat = "avatar"
            elif "badge" in sub:
                cat = "badge_artwork"
            elif "task_doc" in sub or "task" in sub:
                cat = "task_document"
            elif "curriculum" in sub:
                cat = "curriculum_resource"
            elif "session" in sub:
                cat = "session_resource"
            elif "submission" in sub:
                cat = "submission_file"
            else:
                cat = "task_document"

        storage_path = storage_service.generate_storage_path(
            category=cat,
            resource_id=resource_id,
            file_name=safe_original,
            user_id=1,
        )
        bucket = storage_service.get_bucket_for_key(storage_path)
        content_type = file.content_type or "application/octet-stream"
        uploaded = storage_service.upload_bytes(bucket, storage_path, content, content_type)
        if not uploaded:
            raise RuntimeError(f"Failed to upload object to Supabase storage bucket: {bucket}")

        return {
            "stored_path": storage_path,
            "original_name": safe_original,
            "mime_type": content_type,
            "size_bytes": len(content),
        }

    # 2. Local Filesystem Mode (Local Development / Offline Test Harness)
    upload_dir = _ensure_upload_dir()
    if subfolder:
        clean_subfolder = sanitize_filename(subfolder).replace(".", "_")
        upload_dir = upload_dir / clean_subfolder
        upload_dir.mkdir(parents=True, exist_ok=True)

    file_path = (upload_dir / safe_name).resolve()
    with open(file_path, "wb") as f:
        f.write(content)

    return {
        "stored_path": str(file_path),
        "original_name": safe_original,
        "mime_type": file.content_type,
        "size_bytes": len(content),
    }


def get_file_response(
    stored_path: str,
    filename: Optional[str] = None,
    download: bool = False,
    media_type: Optional[str] = None,
    headers: Optional[dict] = None,
) -> Response:
    """Return appropriate FastAPI Response:
    - In Supabase mode (or when stored_path is a Supabase object key): 307 RedirectResponse to short-lived signed URL.
    - In local dev mode: FileResponse with security headers.
    """
    from fastapi.responses import FileResponse, RedirectResponse
    from app.services.storage_service import storage_service

    is_key = is_storage_key(stored_path)
    if settings.STORAGE_BACKEND == "supabase" or is_key:
        bucket = storage_service.get_bucket_for_key(stored_path)
        signed_url = storage_service.get_signed_download_url(
            bucket=bucket,
            file_key=stored_path,
            expires_in=60,
            download_filename=filename if download else None,
        )
        if bucket in ("avatars", "badges"):
            resp_headers = {"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"}
        else:
            resp_headers = {"Cache-Control": "private, no-cache, no-store, must-revalidate"}
        if headers:
            resp_headers.update(headers)
        return RedirectResponse(
            url=signed_url,
            status_code=307,
            headers=resp_headers,
        )

    # Local development filesystem mode
    file_path = get_file_path(stored_path)
    disposition = "attachment" if download else "inline"
    default_headers = {
        "Cache-Control": "private, max-age=3600, must-revalidate",
        "X-Content-Type-Options": "nosniff",
    }
    if headers:
        default_headers.update(headers)

    return FileResponse(
        path=file_path,
        media_type=media_type,
        filename=filename,
        content_disposition_type=disposition,
        headers=default_headers,
    )


def read_file_bytes(stored_path: str) -> bytes:
    """Read binary content of stored file from Supabase or local disk."""
    if not stored_path:
        raise ValueError("stored_path cannot be empty.")
    from app.services.storage_service import storage_service
    if is_storage_key(stored_path) or settings.STORAGE_BACKEND == "supabase":
        bucket = storage_service.get_bucket_for_key(stored_path)
        return storage_service.download_file_bytes(bucket, stored_path)
    return get_file_path(stored_path).read_bytes()


def get_file_path(stored_path: str) -> Path:
    """Get absolute path of a stored file with strict path traversal containment check.
    Raises FileNotFoundError or PermissionError.
    """
    if is_storage_key(stored_path) and settings.STORAGE_BACKEND == "supabase":
        raise PermissionError(f"Local file paths are not available for Supabase storage key: {stored_path}")

    upload_root = _ensure_upload_dir()
    raw = Path(stored_path)
    if not raw.is_absolute():
        target_path = (upload_root / raw).resolve() if (upload_root / raw).exists() else (upload_root.parent / raw).resolve()
    else:
        target_path = raw.resolve()

    # Verify containment within upload directory to prevent path traversal
    try:
        target_path.relative_to(upload_root)
    except ValueError:
        raise PermissionError(f"Access Denied: Requested path escapes secure upload storage: {stored_path}")

    if not target_path.exists() or not target_path.is_file():
        raise FileNotFoundError(f"File not found: {stored_path}")

    return target_path


def delete_file(stored_path: str, category: Optional[str] = None) -> bool:
    """Delete a stored file safely (Supabase object or local disk). Returns True if deleted, False if not found."""
    if not stored_path:
        return False
    from app.services.storage_service import storage_service
    if is_storage_key(stored_path) or settings.STORAGE_BACKEND == "supabase":
        bucket = storage_service.get_bucket_for_key(stored_path)
        return storage_service.delete_object(bucket, stored_path)

    try:
        path = get_file_path(stored_path)
        os.remove(path)
        return True
    except (FileNotFoundError, PermissionError):
        return False
