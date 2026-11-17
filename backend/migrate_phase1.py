"""Phase 1 Database Migration — creates student_task_progress & student_checklist_progress tables,
and backfills existing progress from existing submissions & reviews without data loss.
"""

import sqlite3
import os

DB_PATHS = [
    os.path.join(os.path.dirname(__file__), "aws_community_hub.db"),
    os.path.join(os.path.dirname(os.path.dirname(__file__)), "aws_community_hub.db"),
]

def migrate():
    for db_path in DB_PATHS:
        if not os.path.exists(db_path):
            continue

        print(f"[MIGRATION] Checking database at: {db_path}")
        con = sqlite3.connect(db_path)
        cur = con.cursor()

        # 1. Create student_task_progress
        cur.execute("""
        CREATE TABLE IF NOT EXISTS student_task_progress (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            status VARCHAR(30) NOT NULL DEFAULT 'not_started',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            CONSTRAINT uq_student_task_progress UNIQUE (user_id, task_id)
        );
        """)
        cur.execute("CREATE INDEX IF NOT EXISTS ix_student_task_progress_user_id ON student_task_progress (user_id);")
        cur.execute("CREATE INDEX IF NOT EXISTS ix_student_task_progress_task_id ON student_task_progress (task_id);")

        # 2. Create student_checklist_progress
        cur.execute("""
        CREATE TABLE IF NOT EXISTS student_checklist_progress (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            item_id INTEGER NOT NULL,
            completed BOOLEAN NOT NULL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL,
            CONSTRAINT uq_student_task_checklist_item UNIQUE (user_id, task_id, item_id)
        );
        """)
        cur.execute("CREATE INDEX IF NOT EXISTS ix_student_checklist_progress_user_id ON student_checklist_progress (user_id);")
        cur.execute("CREATE INDEX IF NOT EXISTS ix_student_checklist_progress_task_id ON student_checklist_progress (task_id);")
        cur.execute("CREATE INDEX IF NOT EXISTS ix_student_checklist_progress_item_id ON student_checklist_progress (item_id);")

        con.commit()

        # 3. Backfill student_task_progress from existing submissions
        submissions = cur.execute("""
            SELECT s.task_id, s.submitted_by, s.id, s.submitted_at
            FROM submissions s
            ORDER BY s.submitted_at ASC
        """).fetchall()

        migrated_progress = 0
        for task_id, student_id, sub_id, sub_at in submissions:
            # Check latest review for this submission
            review = cur.execute("""
                SELECT decision FROM reviews
                WHERE submission_id = ?
                ORDER BY reviewed_at DESC LIMIT 1
            """, (sub_id,)).fetchone()

            derived_status = "submitted"
            if review:
                dec = review[0]
                if dec == "approved":
                    derived_status = "approved"
                elif dec == "revision_required":
                    derived_status = "changes_requested"
                elif dec == "rejected":
                    derived_status = "rejected"

            # Upsert into student_task_progress
            existing = cur.execute("""
                SELECT id FROM student_task_progress WHERE user_id = ? AND task_id = ?
            """, (student_id, task_id)).fetchone()

            if existing:
                cur.execute("""
                    UPDATE student_task_progress SET status = ?, updated_at = ?
                    WHERE id = ?
                """, (derived_status, sub_at, existing[0]))
            else:
                cur.execute("""
                    INSERT INTO student_task_progress (user_id, task_id, status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                """, (student_id, task_id, derived_status, sub_at, sub_at))
                migrated_progress += 1

        con.commit()
        con.close()
        print(f"[MIGRATION] Complete for {db_path}. Initialized {migrated_progress} progress records.")

if __name__ == "__main__":
    migrate()

