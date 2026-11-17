"""Requirement document parser — extracts to-do / checklist items from MD, TXT, or PDF files."""

import re
from typing import List, Dict, Any
import io


def extract_checklist_from_text(text: str) -> List[Dict[str, Any]]:
    """
    Extract actionable checklist items from plain text or markdown.
    Identifies task list syntax, bullet points, numbered items, and requirement lines.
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


def parse_requirements_file(filename: str, content_bytes: bytes) -> List[Dict[str, Any]]:
    """Parse requirements file based on extension (MD, TXT, PDF)."""
    text = ""
    lower_name = filename.lower()

    if lower_name.endswith(".pdf"):
        try:
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(content_bytes))
            for page in reader.pages:
                extracted = page.extract_text()
                if extracted:
                    text += extracted + "\n"
        except Exception as e:
            text = f"Error reading PDF: {e}"
    else:
        # MD or TXT
        text = content_bytes.decode("utf-8", errors="replace")

    return extract_checklist_from_text(text)

