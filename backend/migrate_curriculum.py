"""Safe database migration script for dynamic Learning Journey system."""

import sqlite3
import os
from app.database import engine, Base
import app.models  # registers all models


def run_migration():
    db_path = "backend/aws_community_hub.db"
    if not os.path.exists(db_path):
        db_path = "aws_community_hub.db"

    print(f"Connecting to database at {db_path}...")
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    # 1. Add new columns to learning_sessions if not existing
    cursor.execute("PRAGMA table_info(learning_sessions);")
    existing_cols = [row[1] for row in cursor.fetchall()]

    new_session_cols = [
        ("agenda", "TEXT"),
        ("instructor_name", "VARCHAR(255)"),
        ("practical_activities", "TEXT"),
        ("completion_criteria", "TEXT"),
    ]

    for col_name, col_type in new_session_cols:
        if col_name not in existing_cols:
            print(f"Adding column '{col_name}' to learning_sessions...")
            cursor.execute(f"ALTER TABLE learning_sessions ADD COLUMN {col_name} {col_type};")

    conn.commit()
    conn.close()

    # 2. Create newly registered tables via SQLAlchemy
    print("Creating newly registered tables...")
    Base.metadata.create_all(bind=engine)

    # 3. Re-open connection to initialize Phase 1 records for existing domains
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()

    # Get existing domains
    cursor.execute("SELECT id, name, code FROM domains;")
    domains = cursor.fetchall()
    print(f"Found domains: {domains}")

    for domain_id, domain_name, domain_code in domains:
        # Check if Phase 1 exists in curriculum_phases
        cursor.execute("SELECT id FROM curriculum_phases WHERE domain_id = ? AND phase_number = 1;", (domain_id,))
        phase_row = cursor.fetchone()
        if not phase_row:
            print(f"Creating Phase 1 foundation record for {domain_name} (domain_id={domain_id})...")
            cursor.execute("""
                INSERT INTO curriculum_phases (
                    domain_id, phase_number, title, description, learning_objectives,
                    duration_weeks, is_published, is_archived, order_index
                ) VALUES (?, 1, ?, ?, ?, 1, 1, 0, 1);
            """, (
                domain_id,
                f"Phase 1: {domain_name} Foundations",
                f"Foundation architecture and fundamental practices for {domain_name}.",
                f"Master core concepts and complete Week 1 practical sessions and deliverables.",
            ))
            phase_id = cursor.lastrowid
        else:
            phase_id = phase_row[0]

        # Check if Week 1 exists in curriculum_weeks
        cursor.execute("SELECT id FROM curriculum_weeks WHERE domain_id = ? AND phase_number = 1 AND week_number = 1;", (domain_id,))
        week_row = cursor.fetchone()
        if not week_row:
            print(f"Creating Week 1 foundation record for {domain_name} (domain_id={domain_id})...")
            cursor.execute("""
                INSERT INTO curriculum_weeks (
                    phase_id, domain_id, phase_number, week_number, title, description,
                    learning_objectives, expected_outcomes, is_published, is_archived, order_index
                ) VALUES (?, ?, 1, 1, ?, ?, ?, ?, 1, 0, 1);
            """, (
                phase_id,
                domain_id,
                "Week 1: Core Setup & Architecture",
                f"Initial week covering setup, core tooling, and practical sessions for {domain_name}.",
                "Attend sessions, review presentation slides, and complete assigned deliverables.",
                "Successful submission of Week 1 practical challenge evidence.",
            ))

    conn.commit()
    conn.close()
    print("Migration completed successfully!")


if __name__ == "__main__":
    run_migration()

