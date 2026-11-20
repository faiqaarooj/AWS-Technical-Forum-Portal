"""Requirement document parser — extracts to-do / checklist items from MD, TXT, or PDF files.

Note on PDF memory allocation:
Calling `page.extract_text()` triggers internal decompression (commonly FlateDecode via C/zlib)
inside pypdf. While stream bounds in pypdf (ZLIB_MAX_OUTPUT_LENGTH) and our cumulative
character threshold (MAX_CHARS) prevent multi-page memory bloat and quadratic regex execution,
in-flight decompression of a single malicious page stream can still allocate memory before
returning to Python. True hard caps against single-page decompression bombs are governed
by deployment-level container memory limits and worker process timeouts.
"""

from enum import Enum
from dataclasses import dataclass
from pathlib import Path
from typing import List, Dict, Any, Optional
import io
import logging
import re
import zlib
import pypdf
import pypdf.errors
from pypdf import PdfReader

logger = logging.getLogger(__name__)

# Resource bounding thresholds
MAX_PAGES = 50
MAX_CHARS = 500_000
ALLOWED_PARSE_EXTENSIONS = {".pdf", ".md", ".markdown", ".txt"}


class ParseStatus(str, Enum):
    SUCCESS = "SUCCESS"
    SCANNED_NO_TEXT = "SCANNED_NO_TEXT"
    PARTIAL_PAGE_LIMIT = "PARTIAL_PAGE_LIMIT"
    PARTIAL_TEXT_LIMIT = "PARTIAL_TEXT_LIMIT"
    PARTIAL_BOTH_LIMITS = "PARTIAL_BOTH_LIMITS"
    PASSWORD_PROTECTED = "PASSWORD_PROTECTED"
    CORRUPTED = "CORRUPTED"
    SIGNATURE_MISMATCH = "SIGNATURE_MISMATCH"
    UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT"


@dataclass
class ParseResult:
    status: ParseStatus
    items: List[Dict[str, Any]]
    text_length: int
    pages_scanned: int
    total_pages: Optional[int]
    warning: Optional[str]
    error_detail: Optional[str]


def extract_checklist_from_text(text: str) -> List[Dict[str, Any]]:
    """
    Extract actionable checklist items from plain text or markdown.
    Identifies task list syntax, bullet points, numbered items, and requirement lines.
    Preserves exact parsing heuristics, formatting stripping, deduplication, and fallback.
    """
    items = []
    lines = text.splitlines()
    item_id = 1
    seen_texts = set()

    for line in lines:
        cleaned = line.strip()
        if not cleaned or len(cleaned) < 4:
            continue

        # Skip major top-level document headers like "# SEC-01: Authentication..."
        if cleaned.startswith("# ") or cleaned.startswith("==") or cleaned.startswith("--"):
            continue

        matched_text = None

        # 1. Markdown checklist: - [ ] item or - [x] item
        cb_match = re.match(r"^[-*+]\s*\[[ xX]?\]\s*(.+)$", cleaned)
        if cb_match:
            matched_text = cb_match.group(1).strip()

        # 2. Numbered list: 1. item, 1) item, Step 1: item
        elif re.match(r"^(?:\d+[\.\)]|Step\s*\d+:?)\s+(.+)$", cleaned, re.IGNORECASE):
            num_match = re.match(r"^(?:\d+[\.\)]|Step\s*\d+:?)\s+(.+)$", cleaned, re.IGNORECASE)
            matched_text = num_match.group(1).strip()

        # 3. Standard bullet: - item or * item
        elif cleaned.startswith("- ") or cleaned.startswith("* ") or cleaned.startswith("+ "):
            matched_text = cleaned[2:].strip()

        # 4. Heading 3/4 tasks: ### Implement User Login
        elif cleaned.startswith("### ") or cleaned.startswith("#### "):
            matched_text = cleaned.lstrip("#").strip()

        if matched_text and len(matched_text) >= 4 and len(matched_text) <= 250:
            # Strip markdown formatting like bold/italics
            cleaned_item = re.sub(r"[*_`]", "", matched_text).strip()
            # Ignore headers that end with a colon or section labels like "Included:"
            if cleaned_item.endswith(":") and len(cleaned_item.split()) <= 3:
                continue

            normalized_key = cleaned_item.lower()
            if normalized_key not in seen_texts:
                seen_texts.add(normalized_key)
                items.append({
                    "id": item_id,
                    "text": cleaned_item,
                    "completed": False,
                })
                item_id += 1

    # Fallback if no bullets were found: take non-empty descriptive sentences
    if not items:
        for line in lines:
            cleaned = line.strip()
            if cleaned and not cleaned.startswith("#") and len(cleaned) > 15 and len(cleaned) < 180:
                cleaned_item = re.sub(r"[*_`]", "", cleaned).strip()
                normalized_key = cleaned_item.lower()
                if normalized_key not in seen_texts:
                    seen_texts.add(normalized_key)
                    items.append({
                        "id": item_id,
                        "text": cleaned_item,
                        "completed": False,
                    })
                    item_id += 1
                    if len(items) >= 20:
                        break

    return items


def parse_requirements_document(filename: str, content_bytes: bytes) -> ParseResult:
    """Parse requirement document and return structured ParseResult with unified typing."""
    ext = Path(filename or "").suffix.lower()

    if ext not in ALLOWED_PARSE_EXTENSIONS:
        if ext == ".docx":
            return ParseResult(
                status=ParseStatus.UNSUPPORTED_FORMAT,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="Checklist extraction is only supported for PDF, Markdown, and Text files. Word (.docx) files can be attached directly to the task.",
            )
        return ParseResult(
            status=ParseStatus.UNSUPPORTED_FORMAT,
            items=[],
            text_length=0,
            pages_scanned=0,
            total_pages=None,
            warning=None,
            error_detail=f"Unsupported document format '{ext}' for requirement extraction. Allowed formats: PDF (.pdf), Markdown (.md, .markdown), and Text (.txt).",
        )

    # 1. PDF Parsing
    if ext == ".pdf":
        # Signature pre-check per ISO 32000-1 (header within first 1024 bytes)
        if b"%PDF-" not in content_bytes[:1024]:
            logger.warning("PDF signature missing in header of %s", filename)
            return ParseResult(
                status=ParseStatus.SIGNATURE_MISMATCH,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="File content does not match standard PDF header signature.",
            )

        try:
            reader = PdfReader(io.BytesIO(content_bytes))
            if reader.is_encrypted:
                logger.info("PDF %s is password-protected/encrypted", filename)
                return ParseResult(
                    status=ParseStatus.PASSWORD_PROTECTED,
                    items=[],
                    text_length=0,
                    pages_scanned=0,
                    total_pages=None,
                    warning=None,
                    error_detail="Password-protected or encrypted PDFs cannot be parsed for requirements.",
                )
        except pypdf.errors.FileNotDecryptedError:
            logger.info("PDF %s requires decryption", filename)
            return ParseResult(
                status=ParseStatus.PASSWORD_PROTECTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="Password-protected or encrypted PDFs cannot be parsed for requirements.",
            )
        except (pypdf.errors.PdfReadError, pypdf.errors.EmptyFileError, zlib.error, ValueError) as exc:
            logger.warning("Malformed PDF %s structure rejected: %s", filename, exc)
            return ParseResult(
                status=ParseStatus.CORRUPTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="Corrupted or malformed PDF: Document structure could not be parsed.",
            )
        except RecursionError:
            logger.warning("Recursion depth exceeded opening PDF %s", filename)
            return ParseResult(
                status=ParseStatus.CORRUPTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="PDF structure exceeded maximum nesting depth.",
            )

        # Page-tree traversal
        try:
            total_pages = len(reader.pages)
        except (pypdf.errors.PdfReadError, zlib.error, ValueError) as exc:
            logger.warning("Error traversing page tree for %s: %s", filename, exc)
            return ParseResult(
                status=ParseStatus.CORRUPTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="Corrupted or malformed PDF: Failed to resolve document page tree.",
            )
        except RecursionError:
            logger.warning("Recursion depth exceeded resolving page count for %s", filename)
            return ParseResult(
                status=ParseStatus.CORRUPTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="PDF structure exceeded maximum nesting depth.",
            )

        pages_to_process = min(total_pages, MAX_PAGES)
        accumulated_text = ""
        pages_scanned = 0
        hit_char_limit = False

        for idx in range(pages_to_process):
            try:
                page = reader.pages[idx]
                extracted = page.extract_text() or ""
            except (pypdf.errors.PdfReadError, zlib.error, ValueError) as exc:
                logger.warning("Error extracting text from page %d of %s: %s", idx + 1, filename, exc)
                continue
            except RecursionError:
                logger.warning("RecursionError extracting text from page %d of %s", idx + 1, filename)
                break

            pages_scanned = idx + 1

            # Slice each page's extracted text to remaining capacity before appending
            remaining_capacity = MAX_CHARS - len(accumulated_text)
            if len(extracted) >= remaining_capacity:
                accumulated_text += extracted[:remaining_capacity]
                hit_char_limit = True
                break
            else:
                accumulated_text += extracted + "\n"

        hit_page_limit = (pages_to_process < total_pages)

        if hit_page_limit and hit_char_limit:
            status = ParseStatus.PARTIAL_BOTH_LIMITS
            warning = (
                f"Extracted requirements reached both the maximum page limit ({MAX_PAGES} pages) "
                f"and character threshold ({MAX_CHARS:,} characters). Subsequent content was omitted."
            )
        elif hit_page_limit:
            status = ParseStatus.PARTIAL_PAGE_LIMIT
            warning = (
                f"Extracted requirements from the first {MAX_PAGES} of {total_pages} pages. "
                "Remaining pages were omitted."
            )
        elif hit_char_limit:
            status = ParseStatus.PARTIAL_TEXT_LIMIT
            warning = (
                f"Extracted requirements reached the maximum character threshold ({MAX_CHARS:,} characters). "
                "Subsequent content was omitted."
            )
        elif not accumulated_text.strip():
            status = ParseStatus.SCANNED_NO_TEXT
            warning = (
                "No extractable text found in PDF. This appears to be a scanned document or image. "
                "You can manually enter checklist items below."
            )
        else:
            status = ParseStatus.SUCCESS
            warning = None

        items = extract_checklist_from_text(accumulated_text) if accumulated_text.strip() else []

        return ParseResult(
            status=status,
            items=items,
            text_length=len(accumulated_text),
            pages_scanned=pages_scanned,
            total_pages=total_pages,
            warning=warning,
            error_detail=None,
        )

    # 2. Text / Markdown Parsing (.md, .markdown, .txt)
    else:
        # Sanitization: plain text must not contain binary null bytes
        if b"\x00" in content_bytes[:4096]:
            logger.warning("Binary null bytes detected in text file %s", filename)
            return ParseResult(
                status=ParseStatus.CORRUPTED,
                items=[],
                text_length=0,
                pages_scanned=0,
                total_pages=None,
                warning=None,
                error_detail="Invalid text document: Binary data detected.",
            )

        try:
            decoded_text = content_bytes.decode("utf-8")
        except UnicodeDecodeError:
            decoded_text = content_bytes.decode("utf-8", errors="replace")

        hit_char_limit = False
        if len(decoded_text) > MAX_CHARS:
            accumulated_text = decoded_text[:MAX_CHARS]
            hit_char_limit = True
        else:
            accumulated_text = decoded_text

        if hit_char_limit:
            status = ParseStatus.PARTIAL_TEXT_LIMIT
            warning = (
                f"Extracted requirements reached the maximum character threshold ({MAX_CHARS:,} characters). "
                "Subsequent content was omitted."
            )
        else:
            status = ParseStatus.SUCCESS
            warning = None

        items = extract_checklist_from_text(accumulated_text) if accumulated_text.strip() else []

        return ParseResult(
            status=status,
            items=items,
            text_length=len(accumulated_text),
            pages_scanned=1,
            total_pages=1,
            warning=warning,
            error_detail=None,
        )


def parse_requirements_file(filename: str, content_bytes: bytes) -> List[Dict[str, Any]]:
    """Backward-compatible wrapper returning only checklist items."""
    result = parse_requirements_document(filename, content_bytes)
    return result.items
