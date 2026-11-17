"""CSV parser for student bulk import with validation against existing database records."""

import csv
import io
import re
from typing import List, Tuple, Set, Dict


REQUIRED_COLUMNS = {"full_name", "student_id", "email"}
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def parse_students_csv(
    file_content: str,
    existing_emails: Set[str],
    existing_student_ids: Set[str],
    teams_dict: Dict[str, int],
    roles_dict: Dict[str, int],
) -> Tuple[List[dict], List[dict]]:
    """
    Parse CSV content into validated rows and list of error rows.
    """
    valid_rows: List[dict] = []
    invalid_rows: List[dict] = []

    reader = csv.DictReader(io.StringIO(file_content))

    if reader.fieldnames is None:
        invalid_rows.append({"row": 0, "reason": "CSV file is empty or missing headers"})
        return valid_rows, invalid_rows

    normalized_cols = {col.strip().lower().replace(" ", "_"): col for col in reader.fieldnames}
    missing = REQUIRED_COLUMNS - set(normalized_cols.keys())
    if missing:
        invalid_rows.append({"row": 0, "reason": f"Missing required columns: {', '.join(sorted(missing))}"})
        return valid_rows, invalid_rows

    seen_emails = set(existing_emails)
    seen_student_ids = set(existing_student_ids)

    for idx, row in enumerate(reader, start=2):
        normalized = {k.strip().lower().replace(" ", "_"): v.strip() if v else "" for k, v in row.items()}
        full_name = normalized.get("full_name", "")
        student_id = normalized.get("student_id", "")
        email = normalized.get("email", "").lower()
        team_name = normalized.get("team", "") or normalized.get("team_name", "")
        role_name = normalized.get("role", "") or normalized.get("role_name", "")
        phone = normalized.get("phone", "")

        errors = []
        if not full_name:
            errors.append("Full name is required")
        if not student_id:
            errors.append("Student ID is required")
        elif student_id in seen_student_ids:
            errors.append(f"Student ID '{student_id}' already exists or appears multiple times in file")

        if not email:
            errors.append("Email is required")
        elif not EMAIL_REGEX.match(email):
            errors.append(f"Invalid email format: '{email}'")
        elif email in seen_emails:
            errors.append(f"Email '{email}' already registered or duplicated in file")

        team_id = None
        if team_name:
            team_id = teams_dict.get(team_name.lower())
            if not team_id:
                errors.append(f"Unknown team: '{team_name}'")

        role_id = None
        if role_name:
            role_id = roles_dict.get(role_name.lower())
            if not role_id:
                errors.append(f"Unknown role: '{role_name}'")

        if errors:
            invalid_rows.append({
                "row": idx,
                "data": row,
                "reasons": errors,
            })
        else:
            seen_emails.add(email)
            seen_student_ids.add(student_id)
            valid_rows.append({
                "full_name": full_name,
                "student_id": student_id,
                "email": email,
                "phone": phone,
                "team_id": team_id,
                "team_name": team_name,
                "role_id": role_id,
                "role_name": role_name,
            })

    return valid_rows, invalid_rows
