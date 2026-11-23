"""SEC-05 Migration Regression Test Suite.

Tests four scenarios using DISPOSABLE DATABASES ONLY.
Never touches the active database (backend/aws_community_hub.db).

Scenarios:
  1. Fresh DB (base → head) passes alembic check.
  2. Cloned existing DB (stamped at 0001 → upgraded to head) passes alembic check.
  3. Removing announcements.created_by → users.id FK causes alembic check to fail.
  4. Restoring that FK causes alembic check to pass again.

Run:
    cd /path/to/aws-community-hub
    backend/venv/bin/python3 backend/test_sec05_migration.py
"""

import os
import sys
import shutil
import sqlite3
import subprocess
import tempfile
import unittest

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(REPO_ROOT, "backend")
ALEMBIC_INI = os.path.join(BACKEND_DIR, "alembic.ini")
ALEMBIC_BIN = os.path.join(BACKEND_DIR, "venv", "bin", "alembic")
PYTHON_BIN = os.path.join(BACKEND_DIR, "venv", "bin", "python3")
ACTIVE_DB = os.path.join(BACKEND_DIR, "aws_community_hub.db")

# ---------------------------------------------------------------------------
# Active Database Checksum Audit Trail & Safety Guard Baseline
# ---------------------------------------------------------------------------
# Historical Baseline 1 (Preflight Snapshot):
#   Timestamp: 2026-11-20 22:08:40+05:00 (re-verified 2026-11-21 10:16:03+05:00)
#   Path: backend/aws_community_hub.db
#   Checksum: 8991c49f204556e3caad274ab025c2d97e73eeeb4cb99d5b3eb8dcb535493745
HISTORICAL_PREFLIGHT_SHA256 = "8991c49f204556e3caad274ab025c2d97e73eeeb4cb99d5b3eb8dcb535493745"

# Historical Baseline 2 (Phase 3-7 Verified Snapshot):
#   Timestamp: 2026-11-21 10:17:09.922996+05:00 (verified 2026-11-21 23:03:08+05:00)
#   Checksum: 45b84b8ec4b2cea823452c832f2dd506f015721ab8a861badcca1eebb05fed31
HISTORICAL_PHASE7_SHA256 = "45b84b8ec4b2cea823452c832f2dd506f015721ab8a861badcca1eebb05fed31"

# Historical Baseline 3 (PostgreSQL Preparation Baseline):
#   Timestamp: 2026-11-21 23:16:59+05:00 (verified 2026-11-22 01:00:00+05:00)
#   Checksum: b5a7299f6cf37de274f57561690c3527649b04a86094cd42c14fb815c1024a5c
HISTORICAL_PREPARATION_SHA256 = "b5a7299f6cf37de274f57561690c3527649b04a86094cd42c14fb815c1024a5c"

# Current Verified Active Baseline (Serverless Compatibility Verified Snapshot):
#   Timestamp: 2026-11-22 13:03:00+05:00
#   Path: /Users/apple/.gemini/antigravity/scratch/aws-community-hub/backend/aws_community_hub.db
#   Table Count: 30 / 30 tables present
#   Total Rows: Exactly 304 rows
#   Integrity: ok, 0 foreign key violations, 0 Alembic stamp (unstamped)
#   Checksum: 8371439ecf742e7b7d3424c142d1e35c31301c510d4df7858a124c80953ca5d3
CURRENT_VERIFIED_ACTIVE_SHA256 = "8371439ecf742e7b7d3424c142d1e35c31301c510d4df7858a124c80953ca5d3"

# Active read-only guard: asserts active DB remains strictly unchanged throughout testing
EXPECTED_ACTIVE_SHA256 = CURRENT_VERIFIED_ACTIVE_SHA256

FIRST_REVISION = "0001_legacy_physical_baseline"
HEAD_REVISION = "head"


# ---------------------------------------------------------------------------
# Helper utilities
# ---------------------------------------------------------------------------

def _alembic(db_path: str, *args) -> subprocess.CompletedProcess:
    """Run an alembic command against a disposable database."""
    db_url = f"sqlite:///{db_path}"
    cmd = [ALEMBIC_BIN, "-c", ALEMBIC_INI, "-x", f"db_url={db_url}"] + list(args)
    return subprocess.run(cmd, capture_output=True, text=True, cwd=REPO_ROOT)


def _fresh_db(tmp_dir: str, name: str) -> str:
    """Create a fresh disposable database path."""
    return os.path.join(tmp_dir, name)


def _clone_active_db(dest_path: str):
    """Clone the active database using SQLite Online Backup API (read-only)."""
    src_conn = sqlite3.connect(ACTIVE_DB)
    dst_conn = sqlite3.connect(dest_path)
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()


def _count_foreign_keys(db_path: str) -> int:
    """Count total foreign key entries across all tables."""
    conn = sqlite3.connect(db_path)
    try:
        tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
        total = 0
        for tbl in tables:
            rows = conn.execute(f"PRAGMA foreign_key_list({tbl})").fetchall()
            total += len(rows)
        return total
    finally:
        conn.close()


def _count_tables(db_path: str) -> int:
    """Count user tables, excluding alembic_version and sqlite internal tables."""
    conn = sqlite3.connect(db_path)
    try:
        return conn.execute(
            "SELECT COUNT(*) FROM sqlite_master "
            "WHERE type='table' "
            "AND name NOT LIKE 'alembic_%' "
            "AND name NOT LIKE 'sqlite_%'"
        ).fetchone()[0]
    finally:
        conn.close()


def _integrity_ok(db_path: str) -> bool:
    conn = sqlite3.connect(db_path)
    try:
        result = conn.execute("PRAGMA integrity_check").fetchone()[0]
        return result == "ok"
    finally:
        conn.close()


def _fk_violations(db_path: str) -> int:
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        rows = conn.execute("PRAGMA foreign_key_check").fetchall()
        return len(rows)
    finally:
        conn.close()


def _get_table_indexes(conn: sqlite3.Connection, table: str) -> list:
    """Return list of (name, sql) for all non-auto indexes on a table."""
    rows = conn.execute(
        "SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL",
        (table,)
    ).fetchall()
    return rows


def _drop_fk_via_rebuild(db_path: str, table: str, col: str):
    """
    Remove a specific FK from a table by rebuilding it without that constraint.
    Uses SQLite's copy-rename pattern. Preserves all existing indexes.
    Narrowly targets the specified column's FK to users(id).
    """
    import re
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA foreign_keys = OFF")
        # Capture existing DDL and indexes BEFORE rename
        ddl = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)
        ).fetchone()[0]
        existing_indexes = _get_table_indexes(conn, table)

        # Remove the FK constraint line for the target column → users(id)
        pattern = (
            r",?\s*FOREIGN KEY\s*\(\s*[\"'`]?" + re.escape(col) +
            r"[\"'`]?\s*\)\s*REFERENCES\s*users\s*\(\s*id\s*\)[^\n,)]*"
        )
        new_ddl = re.sub(pattern, "", ddl, flags=re.IGNORECASE)

        # Rename, rebuild, copy
        conn.execute(f"ALTER TABLE {table} RENAME TO {table}__rebuild_tmp")
        conn.execute(new_ddl)
        cols = [r[1] for r in conn.execute(f"PRAGMA table_info({table}__rebuild_tmp)").fetchall()]
        cols_sql = ", ".join(cols)
        conn.execute(f"INSERT INTO {table} ({cols_sql}) SELECT {cols_sql} FROM {table}__rebuild_tmp")
        conn.execute(f"DROP TABLE {table}__rebuild_tmp")

        # Re-create all indexes that existed before the rebuild
        for idx_name, idx_sql in existing_indexes:
            conn.execute(idx_sql)

        conn.commit()
    finally:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.close()


def _restore_fk_via_rebuild(db_path: str, table: str, col: str, ref_table: str, ref_col: str, on_delete: str):
    """Re-add a specific FK to a table by rebuilding it with the constraint.
    Preserves all existing indexes.
    """
    import re
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA foreign_keys = OFF")
        ddl = conn.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)
        ).fetchone()[0]
        existing_indexes = _get_table_indexes(conn, table)

        # Append FK clause before the closing paren
        fk_clause = f',\n   FOREIGN KEY ("{col}") REFERENCES {ref_table} ({ref_col}) ON DELETE {on_delete}'
        last_paren = ddl.rfind(")")
        new_ddl = ddl[:last_paren] + fk_clause + "\n)"

        conn.execute(f"ALTER TABLE {table} RENAME TO {table}__restore_tmp")
        conn.execute(new_ddl)
        cols = [r[1] for r in conn.execute(f"PRAGMA table_info({table}__restore_tmp)").fetchall()]
        cols_sql = ", ".join(cols)
        conn.execute(f"INSERT INTO {table} ({cols_sql}) SELECT {cols_sql} FROM {table}__restore_tmp")
        conn.execute(f"DROP TABLE {table}__restore_tmp")

        # Re-create all indexes
        for idx_name, idx_sql in existing_indexes:
            conn.execute(idx_sql)

        conn.commit()
    finally:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.close()


def _active_db_sha256() -> str:
    import hashlib
    h = hashlib.sha256()
    with open(ACTIVE_DB, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Test cases
# ---------------------------------------------------------------------------

class TestSec05MigrationRegressions(unittest.TestCase):

    def setUp(self):
        """Guard: confirm active DB is untouched before each test."""
        actual = _active_db_sha256()
        self.assertEqual(
            actual, EXPECTED_ACTIVE_SHA256,
            f"SAFETY VIOLATION: active database checksum changed before test!\n"
            f"  Expected: {EXPECTED_ACTIVE_SHA256}\n"
            f"  Actual:   {actual}"
        )
        self.tmp_dir = tempfile.mkdtemp(prefix="sec05_regression_")

    def tearDown(self):
        """Clean up disposable databases."""
        shutil.rmtree(self.tmp_dir, ignore_errors=True)
        # Double-check active DB still untouched after test
        actual = _active_db_sha256()
        self.assertEqual(
            actual, EXPECTED_ACTIVE_SHA256,
            f"SAFETY VIOLATION: active database checksum changed AFTER test!\n"
            f"  Expected: {EXPECTED_ACTIVE_SHA256}\n"
            f"  Actual:   {actual}"
        )

    # ------------------------------------------------------------------
    # Scenario 1: Fresh DB (base → head) passes alembic check
    # ------------------------------------------------------------------
    def test_01_fresh_db_passes_alembic_check(self):
        """Fresh database migrated from base to head must pass alembic check."""
        db = _fresh_db(self.tmp_dir, "fresh.db")

        # Upgrade from base to head
        result = _alembic(db, "upgrade", HEAD_REVISION)
        self.assertEqual(result.returncode, 0,
            f"alembic upgrade failed on fresh DB:\n{result.stdout}\n{result.stderr}")

        # Verify structural expectations
        tables = _count_tables(db)
        self.assertEqual(tables, 31, f"Expected 31 tables, got {tables}")

        fks = _count_foreign_keys(db)
        self.assertEqual(fks, 61, f"Expected 61 FKs, got {fks}")

        self.assertTrue(_integrity_ok(db), "integrity_check failed on fresh DB")
        self.assertEqual(_fk_violations(db), 0, "FK violations found in fresh DB")

        # alembic check must pass (no drift)
        check = _alembic(db, "check")
        self.assertEqual(check.returncode, 0,
            f"alembic check FAILED on fresh DB (expected PASS):\n{check.stdout}\n{check.stderr}")

        print(f"\n[PASS] Scenario 1 — Fresh DB: {fks} FKs, {tables} tables, alembic check OK")

    # ------------------------------------------------------------------
    # Scenario 2: Cloned existing DB (stamped at 0001 → upgraded) passes check
    # ------------------------------------------------------------------
    def test_02_cloned_existing_db_passes_alembic_check(self):
        """Existing active-DB clone stamped at 0001 and upgraded to head must pass alembic check."""
        db = _fresh_db(self.tmp_dir, "clone.db")

        # Clone using SQLite Online Backup API
        _clone_active_db(db)

        # Stamp at first revision (baseline — represents current active state)
        stamp = _alembic(db, "stamp", FIRST_REVISION)
        self.assertEqual(stamp.returncode, 0,
            f"alembic stamp failed:\n{stamp.stdout}\n{stamp.stderr}")

        # Upgrade to head
        upgrade = _alembic(db, "upgrade", HEAD_REVISION)
        self.assertEqual(upgrade.returncode, 0,
            f"alembic upgrade failed on clone:\n{upgrade.stdout}\n{upgrade.stderr}")

        # Structural expectations
        tables = _count_tables(db)
        self.assertEqual(tables, 31, f"Expected 31 tables, got {tables}")

        fks = _count_foreign_keys(db)
        self.assertEqual(fks, 61, f"Expected 61 FKs, got {fks}")

        self.assertTrue(_integrity_ok(db), "integrity_check failed on clone DB")
        self.assertEqual(_fk_violations(db), 0, "FK violations in migrated clone")

        # alembic check must pass
        check = _alembic(db, "check")
        self.assertEqual(check.returncode, 0,
            f"alembic check FAILED on clone DB (expected PASS):\n{check.stdout}\n{check.stderr}")

        print(f"\n[PASS] Scenario 2 — Clone DB: {fks} FKs, {tables} tables, alembic check OK")

    # ------------------------------------------------------------------
    # Scenario 3: Missing FK causes alembic check to FAIL
    # ------------------------------------------------------------------
    def test_03_missing_fk_detected_by_alembic_check(self):
        """Removing announcements.created_by FK must cause alembic check to detect drift."""
        db = _fresh_db(self.tmp_dir, "drift.db")

        # Build a correct fresh DB first
        result = _alembic(db, "upgrade", HEAD_REVISION)
        self.assertEqual(result.returncode, 0,
            f"alembic upgrade failed:\n{result.stdout}\n{result.stderr}")

        # Confirm it passes before sabotage
        pre_check = _alembic(db, "check")
        self.assertEqual(pre_check.returncode, 0,
            f"Pre-sabotage alembic check failed unexpectedly:\n{pre_check.stdout}\n{pre_check.stderr}")

        # Sabotage: drop announcements.created_by → users.id FK
        _drop_fk_via_rebuild(db, "announcements", "created_by")

        # Confirm FK count dropped by 1
        fks_after = _count_foreign_keys(db)
        self.assertEqual(fks_after, 60, f"Expected 60 FKs after sabotage, got {fks_after}")

        # alembic check MUST now fail (non-zero exit)
        drift_check = _alembic(db, "check")
        self.assertNotEqual(drift_check.returncode, 0,
            f"alembic check PASSED on drifted DB — drift detection is BROKEN!\n"
            f"{drift_check.stdout}\n{drift_check.stderr}")

        print(f"\n[PASS] Scenario 3 — Drift detected: alembic check exit={drift_check.returncode} (non-zero ✓)")
        print(f"       Output snippet: {(drift_check.stdout + drift_check.stderr)[:300]}")

    # ------------------------------------------------------------------
    # Scenario 4: Restoring FK causes alembic check to PASS again
    # ------------------------------------------------------------------
    def test_04_restored_fk_passes_alembic_check(self):
        """After restoring the removed FK, alembic check must pass again."""
        db = _fresh_db(self.tmp_dir, "restore.db")

        # Build correct DB
        result = _alembic(db, "upgrade", HEAD_REVISION)
        self.assertEqual(result.returncode, 0,
            f"alembic upgrade failed:\n{result.stdout}\n{result.stderr}")

        # Sabotage
        _drop_fk_via_rebuild(db, "announcements", "created_by")
        self.assertEqual(_count_foreign_keys(db), 60)

        # Confirm drift detected
        drift_check = _alembic(db, "check")
        self.assertNotEqual(drift_check.returncode, 0,
            "alembic check should have failed after sabotage — drift detection broken!")

        # Restore FK
        _restore_fk_via_rebuild(
            db, "announcements", "created_by",
            ref_table="users", ref_col="id", on_delete="SET NULL"
        )

        # Confirm FK count is back to 61
        fks_restored = _count_foreign_keys(db)
        self.assertEqual(fks_restored, 61, f"Expected 61 FKs after restore, got {fks_restored}")

        # alembic check must now pass
        restore_check = _alembic(db, "check")
        self.assertEqual(restore_check.returncode, 0,
            f"alembic check FAILED after FK restore (expected PASS):\n"
            f"{restore_check.stdout}\n{restore_check.stderr}")

        print(f"\n[PASS] Scenario 4 — FK restored: alembic check passes again ✓")

    # ------------------------------------------------------------------
    # Scenario 5: FK parity — fresh DB and clone have identical FK signatures
    # ------------------------------------------------------------------
    def test_05_fresh_and_clone_fk_parity(self):
        """Fresh DB and migrated clone must have exactly the same 60 FK signatures."""
        fresh = _fresh_db(self.tmp_dir, "fresh_parity.db")
        clone = _fresh_db(self.tmp_dir, "clone_parity.db")

        # Build fresh
        _alembic(fresh, "upgrade", HEAD_REVISION)

        # Clone and migrate
        _clone_active_db(clone)
        _alembic(clone, "stamp", FIRST_REVISION)
        _alembic(clone, "upgrade", HEAD_REVISION)

        def get_fk_sigs(db_path):
            conn = sqlite3.connect(db_path)
            sigs = set()
            try:
                tables = [r[0] for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()]
                for tbl in tables:
                    for row in conn.execute(f"PRAGMA foreign_key_list({tbl})").fetchall():
                        # row: id, seq, table, from, to, on_update, on_delete, match
                        sigs.add((tbl, row[3], row[2], row[4]))  # (src_tbl, src_col, ref_tbl, ref_col)
            finally:
                conn.close()
            return sigs

        fresh_sigs = get_fk_sigs(fresh)
        clone_sigs = get_fk_sigs(clone)

        only_fresh = fresh_sigs - clone_sigs
        only_clone = clone_sigs - fresh_sigs

        self.assertEqual(only_fresh, set(),
            f"FKs in fresh but NOT in clone:\n" + "\n".join(str(s) for s in sorted(only_fresh)))
        self.assertEqual(only_clone, set(),
            f"FKs in clone but NOT in fresh:\n" + "\n".join(str(s) for s in sorted(only_clone)))
        self.assertEqual(len(fresh_sigs), 61,
            f"Expected 61 FK signatures, got {len(fresh_sigs)}")

        print(f"\n[PASS] Scenario 5 — FK parity: {len(fresh_sigs)} FKs match exactly between fresh and clone ✓")


if __name__ == "__main__":
    print("=" * 70)
    print("SEC-05 Migration Regression Tests")
    print(f"Active DB (READ-ONLY guard): {ACTIVE_DB}")
    print(f"Expected checksum: {EXPECTED_ACTIVE_SHA256[:16]}...")
    print("=" * 70)

    loader = unittest.TestLoader()
    suite = loader.loadTestsFromTestCase(TestSec05MigrationRegressions)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
