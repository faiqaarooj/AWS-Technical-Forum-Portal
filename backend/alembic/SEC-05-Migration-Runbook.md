# SEC-05 — Active Database Migration Runbook (Preflight Specification)

> [!IMPORTANT]
> **STAGE 5 NOT EXECUTED — ACTIVE DATABASE NOT MODIFIED.**  
> This document is an unexecuted, defensive operational specification.  
> **Do not execute any step of this runbook without explicit, separate authorization.**  
> Every procedure is sequenced to prevent unverified changes, uncheckpointed data loss, or silent schema/data corruption.

---

## 1. Migration Execution & Proven Status Summary

All migration components are partitioned between verified disposable test harness proofs and pending active database operations:

| Procedure / Operational Gate | Disposable Test Harness Proof | Active Database Status |
| :--- | :--- | :--- |
| Pre-modification active SHA-256 verification | Proven in preflight tests | **Pending Stage 5 execution** |
| Workspace-scoped process identification & graceful stop | Verified via `lsof`/`ps` inspection | **Pending Stage 5 execution** |
| Comprehensive WAL inspection & TRUNCATE checkpoint | Verified against SQLite WAL semantics | **Pending Stage 5 execution** |
| 30-table exact per-table row count baseline | Verified read-only on active DB | **Pending Stage 5 execution** |
| Alembic target resolution to absolute path | Validated via Python config analysis | **Pending Stage 5 execution** |
| SQLite Online Backup API backup creation | Proven on 5/5 regression test runs | **Pending Stage 5 execution** |
| Multi-vector backup verification (PRAGMAs, tables, rows, indexes) | Proven on disposable clones | **Pending Stage 5 execution** |
| `alembic stamp 0001_legacy_physical_baseline` | Proven on disposable clones | **Pending Stage 5 execution** |
| `alembic upgrade head` (revision 0002) | Proven on disposable clones | **Pending Stage 5 execution** |
| Post-migration 30-table set & row reconciliation | Proven on disposable clones | **Pending Stage 5 execution** |
| Post-migration 60 FK parity verification | Proven on disposable clones | **Pending Stage 5 execution** |
| Post-migration 88 secondary index definition verification | Proven on disposable clones | **Pending Stage 5 execution** |
| Post-migration `alembic check` | Proven on disposable clones | **Pending Stage 5 execution** |
| Collision-proof sidecar quarantine & atomic `os.replace()` rollback | Verified on isolated clones | **Standby recovery procedure** |
| Post-startup schema drift & audit-log row-by-row verification | Logic analyzed in codebase | **Pending local smoke test** |

---

## 2. Preconditions & Fixed Reference Parameters

| Parameter | Required Specification Value |
| :--- | :--- |
| **Active Database Absolute Path** | `/Users/apple/.gemini/antigravity/scratch/aws-community-hub/backend/aws_community_hub.db` |
| **Active Database Pre-Migration SHA-256** | `8991c49f204556e3caad274ab025c2d97e73eeeb4cb99d5b3eb8dcb535493745` |
| **Total Application Tables** | Exactly `30` (excluding `sqlite_%` and `alembic_%`) |
| **Total Pre-Migration Rows** | Exactly `304` |
| **Baseline Foreign Keys** | Exactly `55` |
| **Post-Migration Foreign Keys** | Exactly `60` |
| **Post-Migration Secondary Indexes** | Exactly `88` secondary indexes (plus 2 tasks FK batch indexes = 90 non-internal user indexes) |
| **Python Virtual Environment** | `/Users/apple/.gemini/antigravity/scratch/aws-community-hub/backend/venv/bin/python3` |
| **Alembic Binary** | `/Users/apple/.gemini/antigravity/scratch/aws-community-hub/backend/venv/bin/alembic` |
| **Alembic Config File** | `/Users/apple/.gemini/antigravity/scratch/aws-community-hub/backend/alembic.ini` |
| **Git Working Tree** | Clean diff check on tracked files; HEAD at `871af64` |

---

## Phase 0 — Pre-Modification Checksum, Workspace Process Shutdown, and WAL Handling

### 0.1 Verify Original Active Database SHA-256 (Prior to Any Access)
Before inspecting processes or initiating any database connection or checkpoint, confirm that the physical active database matches the certified pre-migration checksum:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub

ACTUAL_SHA=$(shasum -a 256 backend/aws_community_hub.db | awk '{print $1}')
EXPECTED_SHA="8991c49f204556e3caad274ab025c2d97e73eeeb4cb99d5b3eb8dcb535493745"

echo "Verifying active database pre-migration checksum..."
echo "  Expected: ${EXPECTED_SHA}"
echo "  Actual:   ${ACTUAL_SHA}"

if [ "${ACTUAL_SHA}" != "${EXPECTED_SHA}" ]; then
    echo "ERROR: Original active database checksum mismatch! STOPPING." >&2
    exit 1
fi

echo "${ACTUAL_SHA}" > backend/.original_premigration_sha256
echo "Certified checksum verified and recorded in backend/.original_premigration_sha256"
```

> [!CAUTION]
> **STOP CONDITION:** If the SHA-256 does not match `8991c49f204556e3caad274ab025c2d97e73eeeb4cb99d5b3eb8dcb535493745`, **STOP IMMEDIATELY.** Do not touch, checkpoint, or query the database.

### 0.2 Workspace-Scoped Process Identification & Graceful Shutdown
Inspect every process holding a handle to `backend/aws_community_hub.db*`, verify that its executable, command line, and working directory belong strictly to `/Users/apple/.gemini/antigravity/scratch/aws-community-hub`, and stop only confirmed processes gracefully. If any process cannot be positively identified, halt for manual review:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub

WORKSPACE_DIR=$(pwd)
DB_PATH="${WORKSPACE_DIR}/backend/aws_community_hub.db"

# Discover processes holding open handles to the target database cluster
HOLDING_PIDS=$(lsof -t "${DB_PATH}" "${DB_PATH}-wal" "${DB_PATH}-shm" 2>/dev/null || true)

if [ -n "${HOLDING_PIDS}" ]; then
    echo "Inspecting processes with open database handles:"
    for PID in ${HOLDING_PIDS}; do
        PROC_CMD=$(ps -o command= -p "${PID}" 2>/dev/null || true)
        PROC_CWD=$(lsof -a -p "${PID}" -d cwd -Fn 2>/dev/null | grep '^n' | cut -c2- || true)
        
        echo "PID: ${PID} | Command: ${PROC_CMD} | CWD: ${PROC_CWD}"
        
        # Verify ownership: must reside in or run directly from this workspace
        IS_WORKSPACE_PROC=false
        if [[ "${PROC_CWD}" == "${WORKSPACE_DIR}"* ]] || [[ "${PROC_CMD}" == *"${WORKSPACE_DIR}"* ]]; then
            IS_WORKSPACE_PROC=true
        fi
        
        if [ "${IS_WORKSPACE_PROC}" = true ]; then
            echo "Terminating verified workspace process ${PID} (SIGTERM)..."
            kill -TERM "${PID}" 2>/dev/null || true
        else
            echo "ERROR: Process ${PID} holds the database but does NOT belong to ${WORKSPACE_DIR}!" >&2
            echo "Manual intervention required. STOPPING." >&2
            exit 1
        fi
    done
    
    sleep 3
    
    REMAINING_PIDS=$(lsof -t "${DB_PATH}" "${DB_PATH}-wal" "${DB_PATH}-shm" 2>/dev/null || true)
    if [ -n "${REMAINING_PIDS}" ]; then
        echo "ERROR: Processes still hold database handles after SIGTERM:" >&2
        ps -o pid,user,command -p ${REMAINING_PIDS} >&2
        echo "STOPPING. Manual intervention required." >&2
        exit 1
    fi
fi

echo "Process verification complete: 0 active holding processes."
```

> [!CAUTION]
> **STOP CONDITION:** If any process holding the database cannot be proven to belong to this workspace, or fails to release its file descriptor after `SIGTERM`, **STOP AND REQUEST MANUAL INTERVENTION.** Never force-kill unidentified processes.

### 0.3 Comprehensive WAL Inspection and Validated TRUNCATE Checkpoint
Inspect physical sidecars. With connections confirmed closed, execute `PRAGMA wal_checkpoint(TRUNCATE)` and validate all three return values:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub

# 1. Confirm zero open handles exist prior to checkpointing
OPEN_HANDLES=$(lsof backend/aws_community_hub.db* 2>/dev/null || true)
if [ -n "${OPEN_HANDLES}" ]; then
    echo "ERROR: Database still held open by processes:" >&2
    echo "${OPEN_HANDLES}" >&2
    exit 1
fi

# 2. Inspect physical sidecar files
ls -la backend/aws_community_hub.db*

# 3. Check journal mode and perform verified checkpoint
backend/venv/bin/python3 -c "
import sqlite3, os, hashlib

db_path = 'backend/aws_community_hub.db'
wal_path = 'backend/aws_community_hub.db-wal'

conn = sqlite3.connect(db_path)
journal_mode = conn.execute('PRAGMA journal_mode;').fetchone()[0].lower()
print(f'Active DB journal_mode: {journal_mode}')

if os.path.exists(wal_path) and os.path.getsize(wal_path) > 0:
    wal_bytes = os.path.getsize(wal_path)
    print(f'Committed WAL sidecar detected ({wal_bytes} bytes). Executing TRUNCATE checkpoint...')
    
    # PRAGMA wal_checkpoint(TRUNCATE) returns:
    # res[0]: busy (0 = succeeded, 1 = checkpoint blocked by reader/writer lock)
    # res[1]: log (total number of frames in WAL prior to checkpoint)
    # res[2]: checkpointed (total number of frames successfully moved into DB file)
    res = conn.execute('PRAGMA wal_checkpoint(TRUNCATE);').fetchone()
    busy, log_frames, checkpointed = res[0], res[1], res[2]
    print(f'Checkpoint Result: busy={busy}, log_frames={log_frames}, checkpointed={checkpointed}')
    
    if busy != 0:
        raise RuntimeError(f'WAL checkpoint blocked by concurrent lock (busy={busy})')
    if log_frames > 0 and checkpointed != log_frames:
        raise RuntimeError(f'Incomplete WAL checkpoint: {checkpointed}/{log_frames} frames transferred')
    
    if os.path.exists(wal_path) and os.path.getsize(wal_path) != 0:
        raise RuntimeError(f'WAL file not truncated: size is {os.path.getsize(wal_path)} bytes')
    print('WAL checkpoint successfully transferred all frames and truncated WAL file to 0 bytes.')
else:
    print('No uncheckpointed WAL frames detected.')

# Logical validation post-checkpoint
integrity = conn.execute('PRAGMA integrity_check;').fetchone()[0]
if integrity != 'ok':
    raise RuntimeError(f'Post-checkpoint integrity check failed: {integrity}')

fk_errors = conn.execute('PRAGMA foreign_key_check;').fetchall()
if len(fk_errors) > 0:
    raise RuntimeError(f'Post-checkpoint foreign key violations found: {fk_errors}')

tables = [r[0] for r in conn.execute(
    \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
).fetchall()]
if len(tables) != 30:
    raise RuntimeError(f'Expected 30 tables, found {len(tables)}')

total_rows = sum(conn.execute(f'SELECT COUNT(*) FROM \"{t}\"').fetchone()[0] for t in tables)
if total_rows != 304:
    raise RuntimeError(f'Expected 304 total rows, found {total_rows}')

conn.close()

with open(db_path, 'rb') as f:
    immediate_sha = hashlib.sha256(f.read()).hexdigest()

with open('backend/.immediate_prebackup_sha256', 'w') as f:
    f.write(immediate_sha)

print('Post-checkpoint logical verification PASSED: integrity ok, 0 FK errors, 30 tables, 304 rows.')
print(f'Immediate Pre-Backup File Checksum: {immediate_sha}')
"
```

> [!CAUTION]
> **STOP CONDITION:**
> - Never delete `.db-wal` or `.db-shm` files manually using `rm`.
> - If `busy != 0` or `checkpointed != log_frames`, halt immediately.
> - Do not require the file checksum after WAL checkpointing to equal the pre-checkpoint checksum (page flushing changes physical byte allocation), but all logical tests (30 tables, 304 rows, PRAGMAs) must pass.

### 0.4 Record Complete 30-Table Row Count Baseline
Compare each table's count directly against the certified baseline table. Both the total (304) and every individual table count must match:

```bash
backend/venv/bin/python3 -c "
import sqlite3, json

REFERENCE_BASELINE = {
    'announcements': 3,
    'audit_logs': 201,
    'badges': 2,
    'curriculum_phases': 4,
    'curriculum_projects': 0,
    'curriculum_resources': 1,
    'curriculum_weeks': 4,
    'domain_memberships': 9,
    'domains': 3,
    'email_notifications': 38,
    'events': 2,
    'learning_sessions': 0,
    'notification_logs': 0,
    'project_milestones': 0,
    'project_submissions': 0,
    'reviews': 2,
    'roles': 5,
    'student_badges': 0,
    'student_checklist_progress': 8,
    'student_phase_progress': 0,
    'student_profiles': 1,
    'student_star_awards': 0,
    'student_task_progress': 5,
    'submission_files': 0,
    'submissions': 1,
    'system_settings': 1,
    'task_assignments': 0,
    'tasks': 5,
    'teams': 3,
    'users': 6
}

db_path = 'backend/aws_community_hub.db'
conn = sqlite3.connect(db_path)
tables = sorted([
    r[0] for r in conn.execute(
        \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
    ).fetchall()
])

assert len(tables) == 30, f'Expected 30 application tables, found {len(tables)}'
assert set(tables) == set(REFERENCE_BASELINE.keys()), f'Table set mismatch! Diff: {set(tables) ^ set(REFERENCE_BASELINE.keys())}'

captured_baseline = {}
total_rows = 0
print(f'=== VERIFYING PRE-MIGRATION 30-TABLE BASELINE COUNTS ===')
print(f'{\"Table Name\":<30} | {\"Actual\":<8} | {\"Reference\":<10} | {\"Status\":<6}')
print('-' * 60)

for t in tables:
    actual = conn.execute(f'SELECT COUNT(*) FROM \"{t}\"').fetchone()[0]
    expected = REFERENCE_BASELINE[t]
    status = 'PASS' if actual == expected else 'FAIL'
    print(f'{t:<30} | {actual:<8} | {expected:<10} | {status:<6}')
    if actual != expected:
        raise AssertionError(f'Row count discrepancy on {t}: got {actual}, expected {expected}')
    captured_baseline[t] = actual
    total_rows += actual

print('-' * 60)
print(f'TOTAL APPLICATION ROWS: {total_rows} (Expected: 304)')
assert total_rows == 304, f'Total rows mismatch: {total_rows}'

# Capture max audit_log ID to enable individual row-level auditing post-startup
max_audit_id = conn.execute('SELECT COALESCE(MAX(id), 0) FROM audit_logs').fetchone()[0]
with open('backend/.pre_migration_max_audit_id', 'w') as f:
    f.write(str(max_audit_id))

with open('backend/pre_migration_row_counts.json', 'w') as f:
    json.dump(captured_baseline, f, indent=2)

print(f'Baseline verified and saved (Max Audit Log ID: {max_audit_id}).')
conn.close()
"
```

---

## Phase 1 — Create and Verify Online Backup

### 1.1 Create Isolated Backup via SQLite Online Backup API
```bash
backend/venv/bin/python3 -c "
import sqlite3, datetime, os

src_path = os.path.abspath('backend/aws_community_hub.db')
ts = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
backup_path = os.path.abspath(f'backend/aws_community_hub_backup_{ts}.db')

src = sqlite3.connect(src_path)
dst = sqlite3.connect(backup_path)
src.backup(dst)
dst.close()
src.close()

with open('backend/.active_backup_path', 'w') as f:
    f.write(backup_path)

print(f'Backup created successfully at: {backup_path}')
"
```

### 1.2 Multi-Vector Backup Verification (Including Comprehensive Index Parity)
Verify the backup across PRAGMAs, table set, per-table row counts, schema DDL, foreign keys, and index parity (names, SQL definitions, uniqueness, and column mappings):

```bash
backend/venv/bin/python3 -c "
import sqlite3, json, hashlib, os

with open('backend/.active_backup_path') as f:
    backup_path = f.read().strip()

with open('backend/pre_migration_row_counts.json') as f:
    baseline_counts = json.load(f)

active_path = 'backend/aws_community_hub.db'

with open(backup_path, 'rb') as f:
    backup_sha = hashlib.sha256(f.read()).hexdigest()

with open('backend/.active_backup_sha256', 'w') as f:
    f.write(backup_sha)

conn_bk = sqlite3.connect(backup_path)
conn_act = sqlite3.connect(active_path)

# PRAGMA integrity_check = ok
integrity = conn_bk.execute('PRAGMA integrity_check;').fetchone()[0]
assert integrity == 'ok', f'Backup integrity failed: {integrity}'

# PRAGMA foreign_key_check = 0 violations
fk_violations = conn_bk.execute('PRAGMA foreign_key_check;').fetchall()
assert len(fk_violations) == 0, f'Backup foreign key violations: {fk_violations}'

# Exact 30-table application table set match
bk_tables = sorted([
    r[0] for r in conn_bk.execute(
        \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
    ).fetchall()
])
act_tables = sorted(list(baseline_counts.keys()))
assert bk_tables == act_tables, f'Table set mismatch! Diff: {set(bk_tables) ^ set(act_tables)}'

# Exact 30-table row-count reconciliation
total_rows = 0
for t in bk_tables:
    c = conn_bk.execute(f'SELECT COUNT(*) FROM \"{t}\"').fetchone()[0]
    expected = baseline_counts[t]
    assert c == expected, f'Row count mismatch in backup on {t}: got {c}, expected {expected}'
    total_rows += c
assert total_rows == 304, f'Total rows mismatch in backup: {total_rows}'

# Table DDL and Foreign Key parity (55 baseline FKs)
for t in bk_tables:
    act_ddl = conn_act.execute(f\"SELECT sql FROM sqlite_master WHERE type='table' AND name='{t}'\").fetchone()[0]
    bk_ddl = conn_bk.execute(f\"SELECT sql FROM sqlite_master WHERE type='table' AND name='{t}'\").fetchone()[0]
    assert act_ddl == bk_ddl, f'DDL mismatch on table {t}'

bk_fks = sum(len(conn_bk.execute(f'PRAGMA foreign_key_list(\"{t}\")').fetchall()) for t in bk_tables)
assert bk_fks == 55, f'Expected 55 baseline FKs in backup, got {bk_fks}'

# Comprehensive Secondary Index Parity (73 baseline indexes)
def get_indexes(conn):
    rows = conn.execute(\"\"\"
        SELECT name, tbl_name, sql 
        FROM sqlite_master 
        WHERE type='index' AND name NOT LIKE 'sqlite_%'
        ORDER BY tbl_name, name
    \"\"\").fetchall()
    return {r[0]: {'table': r[1], 'sql': r[2]} for r in rows}

act_indexes = get_indexes(conn_act)
bk_indexes = get_indexes(conn_bk)

assert set(act_indexes.keys()) == set(bk_indexes.keys()), (
    f'Index name mismatch! Diff: {set(act_indexes.keys()) ^ set(bk_indexes.keys())}'
)
assert len(bk_indexes) == 73, f'Expected 73 secondary indexes, found {len(bk_indexes)}'

for idx_name, act_meta in act_indexes.items():
    bk_meta = bk_indexes[idx_name]
    assert act_meta['table'] == bk_meta['table'], f'Table mismatch for index {idx_name}'
    assert act_meta['sql'] == bk_meta['sql'], f'SQL DDL mismatch for index {idx_name}'

conn_bk.close()
conn_act.close()

print('ALL 6 BACKUP VERIFICATION GATES PASSED (Integrity, FKs, Tables, Rows, Schema, 73 Indexes).')
"
```

> [!CAUTION]
> **STOP CONDITION:** If any of the six backup verification gates fail, **HALT IMMEDIATELY.** Do not proceed to Phase 2.

---

## Phase 2 — Prove and Lock the Alembic Database Target

### 2.1 Resolve Absolute Target URL & Prevent CWD Target Drift
```bash
backend/venv/bin/python3 -c "
import os

backend_dir = os.path.abspath('backend')
target_db = os.path.join(backend_dir, 'aws_community_hub.db')

if not os.path.isfile(target_db):
    raise RuntimeError(f'Target database not found at {target_db}')

proven_url = f'sqlite:///{target_db}'
with open('backend/.proven_alembic_db_url', 'w') as f:
    f.write(proven_url)

print(f'PROVEN TARGET DATABASE URL: {proven_url}')
print('Target proof verified successfully.')
"
```

> [!CAUTION]
> **STOP CONDITION:** If `backend/.proven_alembic_db_url` does not point strictly to `backend/aws_community_hub.db`, **STOP. Do not execute stamp or upgrade.**

---

## Phase 3 — Stamp and Upgrade

### 3.1 Stamp Active Database at Legacy Baseline (`0001_legacy_physical_baseline`)
```bash
PROVEN_DB_URL=$(cat backend/.proven_alembic_db_url)

backend/venv/bin/alembic \
  -c backend/alembic.ini \
  -x "db_url=${PROVEN_DB_URL}" \
  stamp 0001_legacy_physical_baseline
```

Verify stamp in database:
```bash
sqlite3 backend/aws_community_hub.db "SELECT version_num FROM alembic_version;"
```
**Expected:** `0001_legacy_physical_baseline`

### 3.2 Upgrade Active Database to Head (`0002_reconcile_schema_architecture`)
```bash
PROVEN_DB_URL=$(cat backend/.proven_alembic_db_url)

backend/venv/bin/alembic \
  -c backend/alembic.ini \
  -x "db_url=${PROVEN_DB_URL}" \
  upgrade head
```

Verify new version in database:
```bash
sqlite3 backend/aws_community_hub.db "SELECT version_num FROM alembic_version;"
```
**Expected:** `0002_reconcile_schema_architecture`

---

## Phase 4 — Post-Migration Comprehensive Verification

### 4.1 SQLite Integrity and Foreign Key Violations
```bash
sqlite3 backend/aws_community_hub.db "PRAGMA integrity_check;"
# Expected: ok

sqlite3 backend/aws_community_hub.db "PRAGMA foreign_key_check;"
# Expected: (empty output - 0 violations)
```

### 4.2 Exact Post-Migration Application Table Set Verification
```bash
backend/venv/bin/python3 -c "
import sqlite3, json

with open('backend/pre_migration_row_counts.json') as f:
    baseline_counts = json.load(f)

expected_tables = set(baseline_counts.keys())
assert len(expected_tables) == 30, f'Baseline table count corrupt: {len(expected_tables)}'

conn = sqlite3.connect('backend/aws_community_hub.db')
actual_tables = set([r[0] for r in conn.execute(
    \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
).fetchall()])

missing_tables = expected_tables - actual_tables
unexpected_tables = actual_tables - expected_tables

if missing_tables:
    raise AssertionError(f'POST-MIGRATION REGRESSION: Missing application tables: {missing_tables}')
if unexpected_tables:
    raise AssertionError(f'POST-MIGRATION REGRESSION: Unexpected application tables detected: {unexpected_tables}')

print(f'Exact 30-table application set confirmed post-migration ({len(actual_tables)} tables).')
conn.close()
"
```

### 4.3 Total Foreign Key Parity (60 Total)
```bash
backend/venv/bin/python3 -c "
import sqlite3

conn = sqlite3.connect('backend/aws_community_hub.db')
tables = [r[0] for r in conn.execute(
    \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
).fetchall()]

total_fks = sum(len(conn.execute(f'PRAGMA foreign_key_list(\"{t}\")').fetchall()) for t in tables)
print(f'Total Post-Migration Foreign Keys: {total_fks}')
assert total_fks == 60, f'Expected 60 FKs, found {total_fks}'
conn.close()
"
```

### 4.4 Complete Exact Index Verification (88 Secondary Indexes + 2 Task FK Batch Indexes)

Verify exact equality between the actual non-internal SQLite index set and the complete 90-index architectural specification (88 secondary indexes + 2 task foreign-key batch indexes). Every single expected index must match on table binding, indexed columns and column order, uniqueness, partial-index status, and normalized SQL definition. Any missing, unexpected, or mismatched index is reported individually and triggers an immediate migration failure.

```bash
backend/venv/bin/python3 -c "
import sqlite3, sys

conn = sqlite3.connect('backend/aws_community_hub.db')

# -------------------------------------------------------------------------
# Complete 90-Index Architectural Catalog:
# - 88 Secondary Indexes (73 baseline + 15 migration 0002 section 5)
# - 2 Task FK Batch Indexes (ix_tasks_domain_id, ix_tasks_session_id)
# -------------------------------------------------------------------------
EXPECTED_INDEX_CATALOG = {
    'ix_announcements_created_by': {'table': 'announcements', 'columns': ['created_by'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_announcements_created_by ON announcements (created_by)'},
    'ix_announcements_domain_id': {'table': 'announcements', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_announcements_domain_id ON announcements (domain_id)'},
    'ix_announcements_id': {'table': 'announcements', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_announcements_id ON announcements (id)'},
    'ix_audit_logs_actor_id': {'table': 'audit_logs', 'columns': ['actor_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_audit_logs_actor_id ON audit_logs (actor_id)'},
    'ix_audit_logs_id': {'table': 'audit_logs', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_audit_logs_id ON audit_logs (id)'},
    'ix_badges_code': {'table': 'badges', 'columns': ['code'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_badges_code ON badges (code)'},
    'ix_badges_domain_id': {'table': 'badges', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_badges_domain_id ON badges (domain_id)'},
    'ix_badges_id': {'table': 'badges', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_badges_id ON badges (id)'},
    'ix_badges_status': {'table': 'badges', 'columns': ['status'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_badges_status ON badges (status)'},
    'ix_curriculum_phases_domain_id': {'table': 'curriculum_phases', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_phases_domain_id ON curriculum_phases (domain_id)'},
    'ix_curriculum_projects_domain_id': {'table': 'curriculum_projects', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_projects_domain_id ON curriculum_projects (domain_id)'},
    'ix_curriculum_projects_phase_id': {'table': 'curriculum_projects', 'columns': ['phase_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_projects_phase_id ON curriculum_projects (phase_id)'},
    'ix_curriculum_resources_domain_id': {'table': 'curriculum_resources', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_resources_domain_id ON curriculum_resources (domain_id)'},
    'ix_curriculum_resources_session_id': {'table': 'curriculum_resources', 'columns': ['session_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_resources_session_id ON curriculum_resources (session_id)'},
    'ix_curriculum_resources_uploaded_by': {'table': 'curriculum_resources', 'columns': ['uploaded_by'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_resources_uploaded_by ON curriculum_resources (uploaded_by)'},
    'ix_curriculum_weeks_domain_id': {'table': 'curriculum_weeks', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_weeks_domain_id ON curriculum_weeks (domain_id)'},
    'ix_curriculum_weeks_phase_id': {'table': 'curriculum_weeks', 'columns': ['phase_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_curriculum_weeks_phase_id ON curriculum_weeks (phase_id)'},
    'ix_domain_memberships_domain_id': {'table': 'domain_memberships', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_domain_memberships_domain_id ON domain_memberships (domain_id)'},
    'ix_domain_memberships_id': {'table': 'domain_memberships', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_domain_memberships_id ON domain_memberships (id)'},
    'ix_domain_memberships_user_id': {'table': 'domain_memberships', 'columns': ['user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_domain_memberships_user_id ON domain_memberships (user_id)'},
    'ix_domains_code': {'table': 'domains', 'columns': ['code'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_domains_code ON domains (code)'},
    'ix_domains_id': {'table': 'domains', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_domains_id ON domains (id)'},
    'ix_email_notifications_created_at': {'table': 'email_notifications', 'columns': ['created_at'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_created_at ON email_notifications (created_at)'},
    'ix_email_notifications_event_type': {'table': 'email_notifications', 'columns': ['event_type'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_event_type ON email_notifications (event_type)'},
    'ix_email_notifications_id': {'table': 'email_notifications', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_id ON email_notifications (id)'},
    'ix_email_notifications_idempotency_key': {'table': 'email_notifications', 'columns': ['idempotency_key'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_email_notifications_idempotency_key ON email_notifications (idempotency_key)'},
    'ix_email_notifications_recipient_email': {'table': 'email_notifications', 'columns': ['recipient_email'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_recipient_email ON email_notifications (recipient_email)'},
    'ix_email_notifications_recipient_user_id': {'table': 'email_notifications', 'columns': ['recipient_user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_recipient_user_id ON email_notifications (recipient_user_id)'},
    'ix_email_notifications_status': {'table': 'email_notifications', 'columns': ['status'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_email_notifications_status ON email_notifications (status)'},
    'ix_events_created_by': {'table': 'events', 'columns': ['created_by'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_events_created_by ON events (created_by)'},
    'ix_events_domain_id': {'table': 'events', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_events_domain_id ON events (domain_id)'},
    'ix_events_id': {'table': 'events', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_events_id ON events (id)'},
    'ix_learning_sessions_domain_id': {'table': 'learning_sessions', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_learning_sessions_domain_id ON learning_sessions (domain_id)'},
    'ix_learning_sessions_id': {'table': 'learning_sessions', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_learning_sessions_id ON learning_sessions (id)'},
    'ix_notification_logs_id': {'table': 'notification_logs', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_notification_logs_id ON notification_logs (id)'},
    'ix_notification_logs_recipient_id': {'table': 'notification_logs', 'columns': ['recipient_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_notification_logs_recipient_id ON notification_logs (recipient_id)'},
    'ix_project_milestones_project_id': {'table': 'project_milestones', 'columns': ['project_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_project_milestones_project_id ON project_milestones (project_id)'},
    'ix_project_submissions_domain_id': {'table': 'project_submissions', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_project_submissions_domain_id ON project_submissions (domain_id)'},
    'ix_project_submissions_project_id': {'table': 'project_submissions', 'columns': ['project_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_project_submissions_project_id ON project_submissions (project_id)'},
    'ix_project_submissions_student_id': {'table': 'project_submissions', 'columns': ['student_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_project_submissions_student_id ON project_submissions (student_id)'},
    'ix_reviews_id': {'table': 'reviews', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_reviews_id ON reviews (id)'},
    'ix_reviews_reviewer_id': {'table': 'reviews', 'columns': ['reviewer_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_reviews_reviewer_id ON reviews (reviewer_id)'},
    'ix_reviews_submission_id': {'table': 'reviews', 'columns': ['submission_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_reviews_submission_id ON reviews (submission_id)'},
    'ix_roles_id': {'table': 'roles', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_roles_id ON roles (id)'},
    'ix_roles_name': {'table': 'roles', 'columns': ['name'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_roles_name ON roles (name)'},
    'ix_student_badges_badge_id': {'table': 'student_badges', 'columns': ['badge_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_badges_badge_id ON student_badges (badge_id)'},
    'ix_student_badges_domain_id': {'table': 'student_badges', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_badges_domain_id ON student_badges (domain_id)'},
    'ix_student_badges_id': {'table': 'student_badges', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_badges_id ON student_badges (id)'},
    'ix_student_badges_user_id': {'table': 'student_badges', 'columns': ['user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_badges_user_id ON student_badges (user_id)'},
    'ix_student_badges_verification_id': {'table': 'student_badges', 'columns': ['verification_id'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_student_badges_verification_id ON student_badges (verification_id)'},
    'ix_student_checklist_progress_id': {'table': 'student_checklist_progress', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_checklist_progress_id ON student_checklist_progress (id)'},
    'ix_student_checklist_progress_item_id': {'table': 'student_checklist_progress', 'columns': ['item_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_checklist_progress_item_id ON student_checklist_progress (item_id)'},
    'ix_student_checklist_progress_task_id': {'table': 'student_checklist_progress', 'columns': ['task_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_checklist_progress_task_id ON student_checklist_progress (task_id)'},
    'ix_student_checklist_progress_user_id': {'table': 'student_checklist_progress', 'columns': ['user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_checklist_progress_user_id ON student_checklist_progress (user_id)'},
    'ix_student_phase_progress_domain_id': {'table': 'student_phase_progress', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_phase_progress_domain_id ON student_phase_progress (domain_id)'},
    'ix_student_phase_progress_student_id': {'table': 'student_phase_progress', 'columns': ['student_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_phase_progress_student_id ON student_phase_progress (student_id)'},
    'ix_student_profiles_id': {'table': 'student_profiles', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_profiles_id ON student_profiles (id)'},
    'ix_student_profiles_role_id': {'table': 'student_profiles', 'columns': ['role_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_profiles_role_id ON student_profiles (role_id)'},
    'ix_student_profiles_student_id': {'table': 'student_profiles', 'columns': ['student_id'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_student_profiles_student_id ON student_profiles (student_id)'},
    'ix_student_profiles_team_id': {'table': 'student_profiles', 'columns': ['team_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_profiles_team_id ON student_profiles (team_id)'},
    'ix_student_profiles_user_id': {'table': 'student_profiles', 'columns': ['user_id'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_student_profiles_user_id ON student_profiles (user_id)'},
    'ix_student_star_awards_domain_id': {'table': 'student_star_awards', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_domain_id ON student_star_awards (domain_id)'},
    'ix_student_star_awards_id': {'table': 'student_star_awards', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_id ON student_star_awards (id)'},
    'ix_student_star_awards_phase_id': {'table': 'student_star_awards', 'columns': ['phase_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_phase_id ON student_star_awards (phase_id)'},
    'ix_student_star_awards_student_id': {'table': 'student_star_awards', 'columns': ['student_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_student_id ON student_star_awards (student_id)'},
    'ix_student_star_awards_target_type': {'table': 'student_star_awards', 'columns': ['target_type'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_target_type ON student_star_awards (target_type)'},
    'ix_student_star_awards_week_id': {'table': 'student_star_awards', 'columns': ['week_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_star_awards_week_id ON student_star_awards (week_id)'},
    'ix_student_task_progress_id': {'table': 'student_task_progress', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_task_progress_id ON student_task_progress (id)'},
    'ix_student_task_progress_task_id': {'table': 'student_task_progress', 'columns': ['task_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_task_progress_task_id ON student_task_progress (task_id)'},
    'ix_student_task_progress_user_id': {'table': 'student_task_progress', 'columns': ['user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_student_task_progress_user_id ON student_task_progress (user_id)'},
    'ix_submission_files_id': {'table': 'submission_files', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_submission_files_id ON submission_files (id)'},
    'ix_submission_files_submission_id': {'table': 'submission_files', 'columns': ['submission_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_submission_files_submission_id ON submission_files (submission_id)'},
    'ix_submissions_id': {'table': 'submissions', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_submissions_id ON submissions (id)'},
    'ix_submissions_submitted_by': {'table': 'submissions', 'columns': ['submitted_by'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_submissions_submitted_by ON submissions (submitted_by)'},
    'ix_submissions_task_id': {'table': 'submissions', 'columns': ['task_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_submissions_task_id ON submissions (task_id)'},
    'ix_system_settings_key': {'table': 'system_settings', 'columns': ['key'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_system_settings_key ON system_settings ("key")'},
    'ix_task_assignments_id': {'table': 'task_assignments', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_task_assignments_id ON task_assignments (id)'},
    'ix_task_assignments_task_id': {'table': 'task_assignments', 'columns': ['task_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_task_assignments_task_id ON task_assignments (task_id)'},
    'ix_task_assignments_team_id': {'table': 'task_assignments', 'columns': ['team_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_task_assignments_team_id ON task_assignments (team_id)'},
    'ix_task_assignments_user_id': {'table': 'task_assignments', 'columns': ['user_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_task_assignments_user_id ON task_assignments (user_id)'},
    'ix_tasks_created_by': {'table': 'tasks', 'columns': ['created_by'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_tasks_created_by ON tasks (created_by)'},
    'ix_tasks_domain_id': {'table': 'tasks', 'columns': ['domain_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': True, 'sql': 'CREATE INDEX ix_tasks_domain_id ON tasks (domain_id)'},
    'ix_tasks_id': {'table': 'tasks', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_tasks_id ON tasks (id)'},
    'ix_tasks_session_id': {'table': 'tasks', 'columns': ['session_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': True, 'sql': 'CREATE INDEX ix_tasks_session_id ON tasks (session_id)'},
    'ix_teams_id': {'table': 'teams', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_teams_id ON teams (id)'},
    'ix_teams_name': {'table': 'teams', 'columns': ['name'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_teams_name ON teams (name)'},
    'ix_teams_team_lead_id': {'table': 'teams', 'columns': ['team_lead_id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_teams_team_lead_id ON teams (team_lead_id)'},
    'ix_users_auth_uid': {'table': 'users', 'columns': ['auth_uid'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_users_auth_uid ON users (auth_uid)'},
    'ix_users_email': {'table': 'users', 'columns': ['email'], 'unique': True, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE UNIQUE INDEX ix_users_email ON users (email)'},
    'ix_users_id': {'table': 'users', 'columns': ['id'], 'unique': False, 'partial': False, 'is_task_fk_batch': False, 'sql': 'CREATE INDEX ix_users_id ON users (id)'}
}

# 1. Query all non-internal SQLite indexes from sqlite_master
actual_rows = conn.execute("""
    SELECT name, tbl_name, sql 
    FROM sqlite_master 
    WHERE type='index' AND name NOT LIKE 'sqlite_%'
    ORDER BY name ASC
""").fetchall()
actual_indexes = {r[0]: {'table': r[1], 'sql': r[2]} for r in actual_rows}

# 2. Strict Exact Index Set Equality Verification
actual_names = set(actual_indexes.keys())
expected_names = set(EXPECTED_INDEX_CATALOG.keys())

missing_indexes = expected_names - actual_names
unexpected_indexes = actual_names - expected_names

if missing_indexes or unexpected_indexes:
    print('INDEX SET RECONCILIATION DISCREPANCY DETECTED:')
    if missing_indexes:
        for idx in sorted(missing_indexes):
            print(f'  MISSING INDEX:    {idx} (expected on table {EXPECTED_INDEX_CATALOG[idx]["table"]})')
    if unexpected_indexes:
        for idx in sorted(unexpected_indexes):
            print(f'  UNEXPECTED INDEX: {idx} (found on table {actual_indexes[idx]["table"]})')
    conn.close()
    sys.exit(1)

# 3. Deep Definition Verification for Every Index in Catalog
discrepancies = []
for idx_name, expected_meta in sorted(EXPECTED_INDEX_CATALOG.items()):
    actual_meta = actual_indexes[idx_name]
    
    # Table binding check
    if actual_meta['table'] != expected_meta['table']:
        discrepancies.append(
            f'Index {idx_name}: table mismatch (expected {expected_meta["table"]}, got {actual_meta["table"]})'
        )
    
    # Uniqueness and partial status via PRAGMA index_list
    ilist = conn.execute(f'PRAGMA index_list("{expected_meta["table"]}")').fetchall()
    matching_ilist = [m for m in ilist if m[1] == idx_name]
    if not matching_ilist:
        discrepancies.append(f'Index {idx_name}: not listed in PRAGMA index_list for table {expected_meta["table"]}')
    else:
        actual_unique = bool(matching_ilist[0][2])
        actual_partial = bool(matching_ilist[0][4])
        if actual_unique != expected_meta['unique']:
            discrepancies.append(
                f'Index {idx_name}: uniqueness mismatch (expected {expected_meta["unique"]}, got {actual_unique})'
            )
        if actual_partial != expected_meta['partial']:
            discrepancies.append(
                f'Index {idx_name}: partial index mismatch (expected {expected_meta["partial"]}, got {actual_partial})'
            )
            
    # Columns and column order via PRAGMA index_info
    info = conn.execute(f'PRAGMA index_info("{idx_name}")').fetchall()
    actual_cols = [col[2] for col in info]
    if actual_cols != expected_meta['columns']:
        discrepancies.append(
            f'Index {idx_name}: column/order mismatch (expected {expected_meta["columns"]}, got {actual_cols})'
        )
        
    # SQL DDL Definition check (normalized whitespace comparison)
    def normalize_sql(s):
        if not s: return ''
        return ' '.join(s.replace('"', '').split()).lower()
        
    if normalize_sql(actual_meta['sql']) != normalize_sql(expected_meta['sql']):
        discrepancies.append(
            f'Index {idx_name}: SQL DDL mismatch (expected "{expected_meta["sql"]}", got "{actual_meta["sql"]}")'
        )

if discrepancies:
    print(f'INDEX DEFINITION VERIFICATION FAILED ({len(discrepancies)} discrepancies):')
    for disc in discrepancies:
        print(f'  MISMATCH: {disc}')
    conn.close()
    sys.exit(1)

# 4. Strict Partition Verification: exactly 88 secondary indexes + 2 task FK batch indexes
secondary_indexes = [k for k, v in EXPECTED_INDEX_CATALOG.items() if not v['is_task_fk_batch']]
task_batch_indexes = [k for k, v in EXPECTED_INDEX_CATALOG.items() if v['is_task_fk_batch']]

assert len(secondary_indexes) == 88, f'Secondary indexes count is {len(secondary_indexes)}, expected 88'
assert len(task_batch_indexes) == 2, f'Task batch FK indexes count is {len(task_batch_indexes)}, expected 2'
assert len(actual_indexes) == 90, f'Total index count is {len(actual_indexes)}, expected 90'

conn.close()
print('ALL 90 INDEXES (88 SECONDARY + 2 TASK BATCH FK) VERIFIED WITH EXACT PARITY (Tables, Columns, Order, Unique, Partial, SQL).')
"
```

> [!CAUTION]
> **STOP CONDITION:** If any index is missing, unexpected, bound to the wrong table, has mismatched column names or order, has incorrect uniqueness or partial-index attributes, or exhibits an altered SQL definition, **TRIGGER PHASE 5 (RECOVERY) IMMEDIATELY.**


### 4.5 Full 30-Table Row Count Reconciliation
```bash
backend/venv/bin/python3 -c "
import sqlite3, json

with open('backend/pre_migration_row_counts.json') as f:
    baseline = json.load(f)

conn = sqlite3.connect('backend/aws_community_hub.db')

print(f'{\"Table Name\":<30} | {\"Before\":<8} | {\"After\":<8} | {\"Diff\":<6} | {\"Status\":<6}')
print('-' * 65)

all_passed = True
total_before = 0
total_after = 0

for table, before_count in baseline.items():
    after_count = conn.execute(f'SELECT COUNT(*) FROM \"{table}\"').fetchone()[0]
    diff = after_count - before_count
    status = 'PASS' if diff == 0 else 'FAIL'
    if diff != 0:
        all_passed = False
    total_before += before_count
    total_after += after_count
    print(f'{table:<30} | {before_count:<8} | {after_count:<8} | {diff:<6} | {status:<6}')

print('-' * 65)
total_diff = total_after - total_before
total_status = 'PASS' if (all_passed and total_after == 304) else 'FAIL'
print(f'{\"TOTAL ROWS\":<30} | {total_before:<8} | {total_after:<8} | {total_diff:<6} | {total_status:<6}')

conn.close()
assert all_passed and total_after == 304, 'Row count reconciliation FAILED!'
"
```

### 4.6 Alembic Zero-Drift Check
```bash
PROVEN_DB_URL=$(cat backend/.proven_alembic_db_url)

backend/venv/bin/alembic \
  -c backend/alembic.ini \
  -x "db_url=${PROVEN_DB_URL}" \
  check
```

**Expected Output:**
```
No new upgrade operations detected.
```

> [!CAUTION]
> **STOP CONDITION:** If any Phase 4 check fails (integrity check != `ok`, FK violations > 0, table set != 30, FK count != 60, secondary index mismatch in the 88 verified set, row count discrepancy on any table, or `alembic check` reports drift), **TRIGGER PHASE 5 (RECOVERY) IMMEDIATELY.**

---

## Phase 5 — Controlled Forensic Quarantine and Staged Rollback

> [!WARNING]
> Use this procedure ONLY if any Phase 4 post-migration check fails or migration halts unexpectedly.  
> **Never overwrite or delete the primary backup file.**

### 5.1 Safe Workspace Process Shutdown
```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub
WORKSPACE_DIR=$(pwd)
DB_PATH="${WORKSPACE_DIR}/backend/aws_community_hub.db"

HOLDING_PIDS=$(lsof -t "${DB_PATH}" "${DB_PATH}-wal" "${DB_PATH}-shm" 2>/dev/null || true)

if [ -n "${HOLDING_PIDS}" ]; then
    for PID in ${HOLDING_PIDS}; do
        PROC_CMD=$(ps -o command= -p "${PID}" 2>/dev/null || true)
        PROC_CWD=$(lsof -a -p "${PID}" -d cwd -Fn 2>/dev/null | grep '^n' | cut -c2- || true)
        
        if [[ "${PROC_CWD}" == "${WORKSPACE_DIR}"* ]] || [[ "${PROC_CMD}" == *"${WORKSPACE_DIR}"* ]]; then
            echo "Stopping workspace process ${PID} (${PROC_CMD})..."
            kill -TERM "${PID}" 2>/dev/null || true
        else
            echo "ERROR: Unidentified process ${PID} (${PROC_CMD}) holds the database during recovery!" >&2
            echo "Manual intervention required. STOPPING." >&2
            exit 1
        fi
    done
    sleep 2
fi

OPEN_HANDLES=$(lsof "${DB_PATH}" "${DB_PATH}-wal" "${DB_PATH}-shm" 2>/dev/null || true)
if [ -n "${OPEN_HANDLES}" ]; then
    echo "ERROR: Handles still open on database during recovery:" >&2
    echo "${OPEN_HANDLES}" >&2
    exit 1
fi
```

### 5.2 Forensic Quarantine of Failed Database and Sidecars (Collision-Proof)
Preserve the entire failed database state into an isolated quarantine folder with a collision-proof timestamped name:

```bash
backend/venv/bin/python3 -c "
import datetime, shutil, os, glob, uuid

ts = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
unique_suffix = uuid.uuid4().hex[:6]
quarantine_dir = f'backend/quarantine_failed_{ts}_{unique_suffix}'

if os.path.exists(quarantine_dir):
    raise RuntimeError(f'Quarantine directory collision: {quarantine_dir} already exists')

os.makedirs(quarantine_dir, exist_ok=False)

for f in glob.glob('backend/aws_community_hub.db*'):
    if 'backup' not in f and 'bak' not in f:
        dest = os.path.join(quarantine_dir, os.path.basename(f))
        shutil.copy2(f, dest)
        if not os.path.isfile(dest):
            raise RuntimeError(f'Verification failed: quarantined file {dest} not written')
        print(f'Preserved failed state file: {f} -> {dest}')

print(f'Failed database state preserved in: {quarantine_dir}')
"
```

### 5.3 Staged Restoration into an Isolated Temporary Database
Restore the verified backup into a temporary staging file first and validate all logical invariants before replacing the active database:

```bash
backend/venv/bin/python3 -c "
import sqlite3, os, json, hashlib

with open('backend/.active_backup_path') as f:
    backup_path = f.read().strip()

with open('backend/.active_backup_sha256') as f:
    expected_backup_sha = f.read().strip()

with open('backend/pre_migration_row_counts.json') as f:
    baseline_counts = json.load(f)

staging_path = os.path.abspath('backend/aws_community_hub_restored_tmp.db')
if os.path.exists(staging_path):
    os.remove(staging_path)

# Verify primary backup file exists and matches its recorded checksum
assert os.path.isfile(backup_path), f'Primary backup missing: {backup_path}'
with open(backup_path, 'rb') as f:
    actual_backup_sha = hashlib.sha256(f.read()).hexdigest()
assert actual_backup_sha == expected_backup_sha, 'Primary backup checksum corrupted!'

# Restore from backup into staging file using SQLite Online Backup API
src_conn = sqlite3.connect(backup_path)
stg_conn = sqlite3.connect(staging_path)
src_conn.backup(stg_conn)
stg_conn.close()
src_conn.close()

# Verify staging database across logical and schema invariants
stg_conn = sqlite3.connect(staging_path)
assert stg_conn.execute('PRAGMA integrity_check;').fetchone()[0] == 'ok', 'Staging integrity failed'
assert len(stg_conn.execute('PRAGMA foreign_key_check;').fetchall()) == 0, 'Staging FK violations found'

# Verify exact 30-table set
stg_tables = sorted([
    r[0] for r in stg_conn.execute(
        \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
    ).fetchall()
])
act_tables = sorted(list(baseline_counts.keys()))
assert stg_tables == act_tables, f'Staging table set mismatch: {set(stg_tables) ^ set(act_tables)}'

# Verify all 30 table row counts (304 rows)
total_rows = 0
for t, expected_count in baseline_counts.items():
    c = stg_conn.execute(f'SELECT COUNT(*) FROM \"{t}\"').fetchone()[0]
    assert c == expected_count, f'Staging row mismatch on {t}: {c} != {expected_count}'
    total_rows += c
assert total_rows == 304, 'Staging total rows mismatch'

# Verify baseline foreign keys (55)
stg_fks = sum(len(stg_conn.execute(f'PRAGMA foreign_key_list(\"{t}\")').fetchall()) for t in stg_tables)
assert stg_fks == 55, f'Expected 55 baseline FKs, found {stg_fks}'

stg_conn.close()
print('Staging database restoration and validation SUCCESS: 30 tables, 304 rows, 55 FKs, 0 violations.')
"
```

### 5.4 Sidecar Evidence Quarantine and Atomic Installation via `os.replace()`
Quarantine any sidecar files to a collision-proof timestamped folder, verify their existence in quarantine, and atomically replace the active database:

```bash
backend/venv/bin/python3 -c "
import os, shutil, hashlib, sqlite3, datetime, uuid

staging_path = os.path.abspath('backend/aws_community_hub_restored_tmp.db')
target_path = os.path.abspath('backend/aws_community_hub.db')

if not os.path.isfile(staging_path):
    raise RuntimeError('Staging file missing! Halting rollback.')

# 1. Create a collision-proof quarantine directory for sidecars
ts = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
sidecar_quarantine_dir = f'backend/quarantine_sidecars_{ts}_{uuid.uuid4().hex[:6]}'
os.makedirs(sidecar_quarantine_dir, exist_ok=False)

wal_path = target_path + '-wal'
shm_path = target_path + '-shm'

# 2. Safely move sidecars to quarantine (never raw delete or overwrite)
for sidecar in [wal_path, shm_path]:
    if os.path.exists(sidecar):
        dest = os.path.join(sidecar_quarantine_dir, os.path.basename(sidecar))
        if os.path.exists(dest):
            raise RuntimeError(f'Sidecar quarantine collision at {dest}! Aborting rollback.')
        shutil.move(sidecar, dest)
        if not os.path.exists(dest):
            raise RuntimeError(f'Verification failed: sidecar was not quarantined at {dest}! Aborting replacement.')
        print(f'Preserved sidecar evidence: {sidecar} -> {dest}')

# 3. Confirm sidecars no longer exist on the active database path
if os.path.exists(wal_path) or os.path.exists(shm_path):
    raise RuntimeError('Sidecar files still exist on target path! Halting replacement.')

# 4. Atomically install the staging database into place
os.replace(staging_path, target_path)

# 5. Record dedicated restored active database SHA-256
with open(target_path, 'rb') as f:
    restored_sha = hashlib.sha256(f.read()).hexdigest()

with open('backend/.restored_active_sha256', 'w') as f:
    f.write(restored_sha)

# 6. Final verification of active database
conn = sqlite3.connect(target_path)
assert conn.execute('PRAGMA integrity_check;').fetchone()[0] == 'ok', 'Restored DB integrity check failed'
assert len(conn.execute('PRAGMA foreign_key_check;').fetchall()) == 0, 'Restored DB FK check failed'

tables = sorted([r[0] for r in conn.execute(
    \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
).fetchall()])
assert len(tables) == 30, f'Restored table count mismatch: {len(tables)}'
conn.close()

print('ROLLBACK COMPLETE: Database successfully restored to exact baseline state.')
print(f'Restored Active Database Dedicated SHA-256: {restored_sha}')
"
```

---

## Phase 6 — Local Post-Migration Application Smoke Test & Startup Audit Verification

> [!NOTE]
> This phase is strictly a **local post-migration application smoke test** to verify that the application boots cleanly and its startup hooks do not mutate schema or application data. It is **not** a production deployment step.
> In Stage 5, `backend/app/main.py` retains `Base.metadata.create_all()` and all six `_ensure_*` startup functions.

### 6.1 Start Local Test Instance with Startup Window Recording
Record the pre-startup baseline timestamp in UTC to establish the exact bounded test window:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub

# Record startup start timestamp in UTC (seconds precision)
STARTUP_START_TS=$(backend/venv/bin/python3 -c "import datetime; print(datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M:%S'))")
echo "${STARTUP_START_TS}" > backend/.startup_window_start
echo "Startup window start recorded: ${STARTUP_START_TS}"

backend/venv/bin/uvicorn app.main:app \
  --app-dir backend \
  --host 127.0.0.1 \
  --port 8000 &
BACKEND_PID=$!
echo "${BACKEND_PID}" > backend/.backend_pid
echo "Backend started with PID ${BACKEND_PID}. Waiting 5 seconds for startup hooks..."
sleep 5
```

### 6.2 Health Check Smoke Test & Graceful Process Termination
Confirm the health endpoint responds cleanly, record the completion timestamp, and stop the test instance gracefully before database inspection:

```bash
cd /Users/apple/.gemini/antigravity/scratch/aws-community-hub

HEALTH_RESP=$(curl -s http://127.0.0.1:8000/api/health)
echo "Health endpoint response: ${HEALTH_RESP}"

STARTUP_END_TS=$(backend/venv/bin/python3 -c "import datetime; print(datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M:%S'))")
echo "${STARTUP_END_TS}" > backend/.startup_window_end
echo "Startup window end recorded: ${STARTUP_END_TS}"

if [ -f backend/.backend_pid ]; then
    STOP_PID=$(cat backend/.backend_pid)
    echo "Stopping test instance PID ${STOP_PID} gracefully with SIGTERM..."
    kill -15 "${STOP_PID}" 2>/dev/null || true
    sleep 2
    rm -f backend/.backend_pid
fi
```
**Expected Result:**
```json
{"status":"healthy","service":"aws-community-hub-api","version":"1.1.0"}
```

### 6.3 Post-Startup Schema Drift & Deep Startup Hook Audit Log Verification

#### Architectural Audit of the Six Startup Functions in `backend/app/main.py`
Inspection of the actual startup routines confirms exactly which functions can write audit log entries:
1. `_ensure_user_avatar_columns()`: Adds columns `full_name`, `avatar_path`, `avatar_updated_at` to `users`. **Produces 0 audit logs.**
2. `_ensure_phase1_schema_and_roles()`: Idempotent role migration. Queries `SELECT id, email FROM users WHERE role = 'admin'`.
   - If user has active domain memberships: updates `users.role = 'domain_admin'`, updates `domain_memberships.role = 'domain_admin'`, and inserts audit log:
     - `actor_id`: `NULL`
     - `action`: `'MIGRATE_ROLE_ADMIN_TO_DOMAIN_ADMIN'`
     - `entity_type`: `'user'`
     - `entity_id`: user `id`
     - `details`: `{"email": email, "assigned_domain_ids": [...]}`
   - If user has 0 active domain memberships: updates `users.role = 'main_admin'` and inserts audit log:
     - `actor_id`: `NULL`
     - `action`: `'MIGRATE_ROLE_ADMIN_TO_MAIN_ADMIN'`
     - `entity_type`: `'user'`
     - `entity_id`: user `id`
     - `details`: `{"email": email, "reason": "legacy_admin_without_domain_memberships"}`
   - **If no users with `role = 'admin'` exist: produces 0 audit logs.**
3. `_ensure_phase3_resource_schema()`: Idempotent resource schema evolution & legacy session resource ID backfill. Inspects `learning_sessions.resources` JSON.
   - If any resource items lack an `id`, backfills them and inserts audit log:
     - `actor_id`: `NULL`
     - `action`: `'BACKFILL_LEGACY_SESSION_RESOURCE_IDS'`
     - `entity_type`: `'learning_session'`
     - `entity_id`: `NULL`
     - `details`: `{"count": N, "items": [{"session_id": sid, "id": res_id, "title": title}, ...]}`
   - **If all session resources already have IDs: produces 0 audit logs.**
4. `_ensure_badge_management_schema()`: Additive column migrations on `badges`. **Produces 0 audit logs.**
5. `_ensure_task_document_columns()`: Additive column migrations on `tasks`. **Produces 0 audit logs.**
6. `_ensure_star_award_schema()`: Additive column migrations on curriculum tables. **Produces 0 audit logs.**

```bash
PROVEN_DB_URL=$(cat backend/.proven_alembic_db_url)

# 1. Verify Alembic version remains head
backend/venv/bin/alembic \
  -c backend/alembic.ini \
  -x "db_url=${PROVEN_DB_URL}" \
  current
# Expected: 0002_reconcile_schema_architecture (head)

# 2. Verify Alembic schema check detects zero drift
backend/venv/bin/alembic \
  -c backend/alembic.ini \
  -x "db_url=${PROVEN_DB_URL}" \
  check
# Expected: No new upgrade operations detected.

# 3. Deep Startup Verification: Integrity, Table Set, Data Rows, and Evidence-Backed Audit Logs
backend/venv/bin/python3 -c "
import sqlite3, json, os, datetime, sys

with open('backend/pre_migration_row_counts.json') as f:
    baseline = json.load(f)

with open('backend/.pre_migration_max_audit_id') as f:
    pre_max_audit_id = int(f.read().strip())

with open('backend/.startup_window_start') as f:
    w_start_str = f.read().strip()
with open('backend/.startup_window_end') as f:
    w_end_str = f.read().strip()

conn = sqlite3.connect('backend/aws_community_hub.db')

# Verify PRAGMAs post-startup
assert conn.execute('PRAGMA integrity_check;').fetchone()[0] == 'ok', 'Post-startup integrity failed'
assert len(conn.execute('PRAGMA foreign_key_check;').fetchall()) == 0, 'Post-startup FK violations found'

# Verify Table Set (30 application tables)
tables = sorted([r[0] for r in conn.execute(
    \"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'alembic_%'\"
).fetchall()])
assert tables == sorted(list(baseline.keys())), 'Post-startup table set altered'

# Audit per-table row counts
print('=== POST-STARTUP DATA MUTATION & AUDIT LOG AUDIT ===')
print(f'{\"Table Name\":<30} | {\"Pre-Migr\":<8} | {\"Post-Boot\":<9} | {\"Delta\":<6} | {\"Status\":<6}')
print('-' * 65)

unexpected_mutations = []
for t, pre_cnt in baseline.items():
    post_cnt = conn.execute(f'SELECT COUNT(*) FROM \"{t}\"').fetchone()[0]
    delta = post_cnt - pre_cnt
    
    status = 'CLEAN'
    if delta != 0:
        if t == 'audit_logs':
            status = 'AUDIT'
        else:
            status = 'MUTATION'
            unexpected_mutations.append((t, pre_cnt, post_cnt, delta))
            
    print(f'{t:<30} | {pre_cnt:<8} | {post_cnt:<9} | {delta:<6} | {status:<6}')

print('-' * 65)

if unexpected_mutations:
    print(f'CRITICAL FAILURE: Unexpected application data mutations detected: {unexpected_mutations}')
    conn.close()
    sys.exit(1)

# Inspect New Audit Log Entries
new_audit_rows = conn.execute("""
    SELECT id, actor_id, action, entity_type, entity_id, timestamp, details
    FROM audit_logs
    WHERE id > ?
    ORDER BY id ASC
""", (pre_max_audit_id,)).fetchall()

print(f'New audit_logs rows detected since baseline: {len(new_audit_rows)}')

# Bounded test window check (with 10-second drift tolerance)
w_start = datetime.datetime.strptime(w_start_str, '%Y-%m-%d %H:%M:%S').replace(tzinfo=datetime.timezone.utc)
w_end = datetime.datetime.strptime(w_end_str, '%Y-%m-%d %H:%M:%S').replace(tzinfo=datetime.timezone.utc)
w_start_buf = w_start - datetime.timedelta(seconds=10)
w_end_buf = w_end + datetime.timedelta(seconds=10)

# Check startup hook preconditions in database state to determine expected audit entries
legacy_admin_count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'admin'").fetchone()[0]

unbackfilled_session_items = 0
session_rows = conn.execute("SELECT id, resources FROM learning_sessions").fetchall()
for sid, raw_res in session_rows:
    if raw_res:
        try:
            r_list = json.loads(raw_res) if isinstance(raw_res, str) else raw_res
            if isinstance(r_list, list):
                for item in r_list:
                    if isinstance(item, dict) and not item.get('id'):
                        unbackfilled_session_items += 1
        except Exception:
            pass

expected_audit_entries = 0
if legacy_admin_count > 0:
    expected_audit_entries += legacy_admin_count
if unbackfilled_session_items > 0:
    expected_audit_entries += 1

print(f'Precondition analysis: Legacy admins requiring migration: {legacy_admin_count}')
print(f'Precondition analysis: Unbackfilled session items: {unbackfilled_session_items}')
print(f'Expected startup audit entries based on confirmed code operations: {expected_audit_entries}')

# If startup hooks produce no audit entries, require zero new entries
if expected_audit_entries == 0 and len(new_audit_rows) > 0:
    print(f'CRITICAL FAILURE: Startup hooks produced no legitimate audit events, but {len(new_audit_rows)} unexpected audit rows were found!')
    conn.close()
    sys.exit(1)

# Deep Evidence-Backed Verification of Each Individual Audit Log Row
for row in new_audit_rows:
    row_id, actor_id, action, entity_type, entity_id, ts_str, details_str = row
    print(f'  Inspecting Audit Row ID {row_id}: Action={action}, Entity={entity_type}, TS={ts_str}')
    
    # 1. Action name alone is NOT sufficient evidence
    if action not in ('MIGRATE_ROLE_ADMIN_TO_DOMAIN_ADMIN', 'MIGRATE_ROLE_ADMIN_TO_MAIN_ADMIN', 'BACKFILL_LEGACY_SESSION_RESOURCE_IDS'):
        print(f'CRITICAL FAILURE: Unauthorized action {action} in audit row {row_id}!')
        conn.close()
        sys.exit(1)
        
    # 2. Actor ID must be NULL for system startup migrations
    if actor_id is not None:
        print(f'CRITICAL FAILURE: Audit row {row_id} has unexpected non-NULL actor_id: {actor_id}!')
        conn.close()
        sys.exit(1)
        
    # 3. Timestamp verification against bounded startup window
    try:
        row_dt = datetime.datetime.strptime(ts_str[:19], '%Y-%m-%d %H:%M:%S').replace(tzinfo=datetime.timezone.utc)
        if not (w_start_buf <= row_dt <= w_end_buf):
            print(f'CRITICAL FAILURE: Audit row {row_id} timestamp {ts_str} falls outside startup window [{w_start_str}, {w_end_str}]!')
            conn.close()
            sys.exit(1)
    except Exception as e:
        print(f'CRITICAL FAILURE: Failed to parse audit row {row_id} timestamp {ts_str}: {e}')
        conn.close()
        sys.exit(1)
        
    # 4. Parse and validate JSON details payload
    try:
        details_obj = json.loads(details_str) if details_str else {}
    except Exception as e:
        print(f'CRITICAL FAILURE: Audit row {row_id} details is not valid JSON: {details_str}')
        conn.close()
        sys.exit(1)
        
    # 5. Validate Action, Entity Type, Entity ID, and Resulting Database State
    if action == 'MIGRATE_ROLE_ADMIN_TO_DOMAIN_ADMIN':
        if entity_type != 'user':
            print(f'CRITICAL FAILURE: Invalid entity_type {entity_type} for {action}')
            conn.close()
            sys.exit(1)
        u_row = conn.execute("SELECT role, email FROM users WHERE id = ?", (entity_id,)).fetchone()
        if not u_row or u_row[0] != 'domain_admin':
            print(f'CRITICAL FAILURE: Target user {entity_id} state mismatch post-migration: {u_row}')
            conn.close()
            sys.exit(1)
        if 'email' not in details_obj or details_obj['email'] != u_row[1]:
            print(f'CRITICAL FAILURE: Email mismatch in details for user {entity_id}: {details_obj}')
            conn.close()
            sys.exit(1)
        # Verify active domain memberships have domain_admin role
        dm_rows = conn.execute("SELECT domain_id, role FROM domain_memberships WHERE user_id = ? AND status = 'active'", (entity_id,)).fetchall()
        assigned_ids = details_obj.get('assigned_domain_ids', [])
        actual_active_ids = [dm[0] for dm in dm_rows]
        if set(assigned_ids) != set(actual_active_ids) or any(dm[1] != 'domain_admin' for dm in dm_rows):
            print(f'CRITICAL FAILURE: Domain membership role/ID mismatch for user {entity_id}: {dm_rows} vs {assigned_ids}')
            conn.close()
            sys.exit(1)
            
    elif action == 'MIGRATE_ROLE_ADMIN_TO_MAIN_ADMIN':
        if entity_type != 'user':
            print(f'CRITICAL FAILURE: Invalid entity_type {entity_type} for {action}')
            conn.close()
            sys.exit(1)
        u_row = conn.execute("SELECT role, email FROM users WHERE id = ?", (entity_id,)).fetchone()
        if not u_row or u_row[0] != 'main_admin':
            print(f'CRITICAL FAILURE: Target user {entity_id} state mismatch post-migration: {u_row}')
            conn.close()
            sys.exit(1)
        if 'email' not in details_obj or details_obj['email'] != u_row[1]:
            print(f'CRITICAL FAILURE: Email mismatch in details for user {entity_id}: {details_obj}')
            conn.close()
            sys.exit(1)
        if details_obj.get('reason') != 'legacy_admin_without_domain_memberships':
            print(f'CRITICAL FAILURE: Reason mismatch in details for user {entity_id}: {details_obj}')
            conn.close()
            sys.exit(1)
        # Verify user has 0 active domain memberships
        dm_count = conn.execute("SELECT COUNT(*) FROM domain_memberships WHERE user_id = ? AND status = 'active'", (entity_id,)).fetchone()[0]
        if dm_count != 0:
            print(f'CRITICAL FAILURE: Main admin user {entity_id} unexpectedly has {dm_count} active domain memberships!')
            conn.close()
            sys.exit(1)
            
    elif action == 'BACKFILL_LEGACY_SESSION_RESOURCE_IDS':
        if entity_type != 'learning_session' or entity_id is not None:
            print(f'CRITICAL FAILURE: Invalid entity_type/ID ({entity_type}/{entity_id}) for {action}')
            conn.close()
            sys.exit(1)
        items = details_obj.get('items', [])
        if details_obj.get('count') != len(items) or len(items) == 0:
            print(f'CRITICAL FAILURE: Item count mismatch in backfill details: {details_obj}')
            conn.close()
            sys.exit(1)
        for item in items:
            s_id = item.get('session_id')
            r_id = item.get('id')
            s_row = conn.execute("SELECT resources FROM learning_sessions WHERE id = ?", (s_id,)).fetchone()
            if not s_row or not s_row[0]:
                print(f'CRITICAL FAILURE: Session {s_id} missing or has no resources')
                conn.close()
                sys.exit(1)
            r_list = json.loads(s_row[0]) if isinstance(s_row[0], str) else s_row[0]
            if not any(isinstance(r, dict) and r.get('id') == r_id for r in r_list):
                print(f'CRITICAL FAILURE: Resource ID {r_id} not found in session {s_id} resources after backfill!')
                conn.close()
                sys.exit(1)
                
    print(f'    -> Accepted: verified against actual startup operation and resulting database state ({action})')

conn.close()
print('Post-startup verification PASSED: Zero schema drift, zero unverified data mutations, all audit entries validated.')
"
```

> [!CAUTION]
> **STOP CONDITION:** If `alembic check` detects schema drift, if any table exhibits unverified data alterations, or if any audit log row fails individual evidence-backed verification against actual startup operations, document the findings and do not proceed.

### 6.4 Clean Temporary Verification Artifacts
Remove transient tracking files (preserving primary backups and forensic quarantine directories):

```bash
rm -f backend/.proven_alembic_db_url
rm -f backend/.active_backup_path
rm -f backend/.active_backup_sha256
rm -f backend/.immediate_prebackup_sha256
rm -f backend/.original_premigration_sha256
rm -f backend/.restored_active_sha256
rm -f backend/.pre_migration_max_audit_id
rm -f backend/.startup_window_start
rm -f backend/.startup_window_end
rm -f backend/pre_migration_row_counts.json
```
