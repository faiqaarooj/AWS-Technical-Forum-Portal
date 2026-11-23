"""Phase 7: Uvicorn Worker Comparison and Load Validation Benchmark.

Compares Uvicorn with 1, 2, and 4 workers across:
- Scenario A: Burst Test (50 simultaneous clients, fresh unpooled HTTP connections, no think time)
- Scenario B: Realistic Student Usage (50 simulated students, persistent HTTP keep-alive connections, realistic think times)

Strict Safety:
- Never touches backend/aws_community_hub.db
- Uses disposable copies at /tmp/phase7_disposable.db
"""

import os
import sys
import time
import shutil
import sqlite3
import random
import subprocess
import threading
from typing import Dict, List, Any, Optional
import httpx
import bcrypt

ACTIVE_DB = "backend/aws_community_hub.db"
DISPOSABLE_DB = "/tmp/phase7_disposable.db"
DISPOSABLE_UPLOADS = "/tmp/phase7_uploads"
PORT = 8857
BASE_URL = f"http://127.0.0.1:{PORT}"
CLIENT_TIMEOUT = 10.0


def setup_disposable_environment():
    """Clone active DB to disposable path and seed test data safely."""
    if os.path.exists(DISPOSABLE_DB):
        try:
            os.remove(DISPOSABLE_DB)
        except OSError:
            pass
    for ext in ["-wal", "-shm", "-journal"]:
        if os.path.exists(DISPOSABLE_DB + ext):
            try:
                os.remove(DISPOSABLE_DB + ext)
            except OSError:
                pass

    shutil.copy(ACTIVE_DB, DISPOSABLE_DB)

    # Setup disposable uploads
    if os.path.exists(DISPOSABLE_UPLOADS):
        shutil.rmtree(DISPOSABLE_UPLOADS, ignore_errors=True)
    task_docs_dir = os.path.join(DISPOSABLE_UPLOADS, "task_docs")
    os.makedirs(task_docs_dir, exist_ok=True)
    sample_doc_path = os.path.join(task_docs_dir, "sample_spec.pdf")
    with open(sample_doc_path, "wb") as f:
        f.write(b"%PDF-1.4\n% Phase 7 Rehearsal Test Spec\n%%EOF")

    # Seed disposable database
    conn = sqlite3.connect(DISPOSABLE_DB)
    c = conn.cursor()
    # 1. Update password for student
    hashed = bcrypt.hashpw(b"password123", bcrypt.gensalt()).decode("utf-8")
    c.execute("UPDATE users SET hashed_password = ? WHERE email = ?", (hashed, "web.student@test.com"))
    # 2. Unarchive and publish Task 1, link sample document
    c.execute(
        """UPDATE tasks 
           SET is_archived = 0, 
               is_published = 1,
               requirement_doc_stored_path = ?,
               requirement_doc_name = 'sample_spec.pdf',
               requirement_doc_mime_type = 'application/pdf',
               requirement_doc_size_bytes = ?
           WHERE id = 1""",
        (sample_doc_path, len(b"%PDF-1.4\n% Phase 7 Rehearsal Test Spec\n%%EOF")),
    )
    conn.commit()
    conn.close()


class ProcessMetricsMonitor:
    """Monitors CPU and RSS memory of parent Uvicorn process and worker children."""

    def __init__(self, parent_pid: int, interval: float = 0.2):
        self.parent_pid = parent_pid
        self.interval = interval
        self.running = False
        self.thread = None
        self.cpu_samples: List[float] = []
        self.mem_samples: List[float] = []  # in MB

    def _get_all_pids(self) -> List[int]:
        pids = [self.parent_pid]
        try:
            out = subprocess.check_output(["pgrep", "-P", str(self.parent_pid)], text=True)
            for line in out.strip().splitlines():
                if line.strip().isdigit():
                    pids.append(int(line.strip()))
        except subprocess.SubprocessError:
            pass
        return pids

    def _sample(self):
        pids = self._get_all_pids()
        if not pids:
            return
        try:
            pid_str = ",".join(str(p) for p in pids)
            out = subprocess.check_output(["ps", "-o", "%cpu,rss", "-p", pid_str], text=True)
            lines = out.strip().splitlines()[1:]  # skip header
            total_cpu = 0.0
            total_rss_kb = 0
            for line in lines:
                parts = line.strip().split()
                if len(parts) >= 2:
                    try:
                        total_cpu += float(parts[0])
                        total_rss_kb += int(parts[1])
                    except ValueError:
                        pass
            self.cpu_samples.append(total_cpu)
            self.mem_samples.append(total_rss_kb / 1024.0)
        except subprocess.SubprocessError:
            pass

    def _loop(self):
        while self.running:
            self._sample()
            time.sleep(self.interval)

    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._loop, daemon=True)
        self.thread.start()

    def stop(self) -> Dict[str, float]:
        self.running = False
        if self.thread:
            self.thread.join(timeout=1.0)
        avg_cpu = sum(self.cpu_samples) / len(self.cpu_samples) if self.cpu_samples else 0.0
        peak_cpu = max(self.cpu_samples) if self.cpu_samples else 0.0
        avg_mem = sum(self.mem_samples) / len(self.mem_samples) if self.mem_samples else 0.0
        peak_mem = max(self.mem_samples) if self.mem_samples else 0.0
        return {
            "avg_cpu_pct": round(avg_cpu, 1),
            "peak_cpu_pct": round(peak_cpu, 1),
            "avg_rss_mb": round(avg_mem, 1),
            "peak_rss_mb": round(peak_mem, 1),
        }


def start_uvicorn(workers: int) -> subprocess.Popen:
    """Launch Uvicorn with specified workers pointing to disposable DB."""
    backend_abs = os.path.abspath("backend")
    env = os.environ.copy()
    env["DATABASE_URL"] = f"sqlite:///{DISPOSABLE_DB}"
    env["UPLOAD_DIR"] = DISPOSABLE_UPLOADS
    env["ENVIRONMENT"] = "development"
    env["SECRET_KEY"] = "benchmark-secret-key-phase7-testing-32-bytes"
    env["PORT"] = str(PORT)
    env["PYTHONPATH"] = backend_abs

    cmd = [
        os.path.join(backend_abs, "venv/bin/uvicorn"),
        "app.main:app",
        "--host", "127.0.0.1",
        "--port", str(PORT),
        "--workers", str(workers),
        "--log-level", "warning",
    ]
    proc = subprocess.Popen(
        cmd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        cwd=backend_abs,
    )

    # Wait for /api/health
    start_wait = time.time()
    ready = False
    while time.time() - start_wait < 15.0:
        if proc.poll() is not None:
            stdout, stderr = proc.communicate()
            raise RuntimeError(f"Uvicorn failed to start (exit {proc.returncode}):\n{stderr.decode()}")
        try:
            with httpx.Client(timeout=1.0) as client:
                r = client.get(f"{BASE_URL}/api/health")
                if r.status_code == 200:
                    ready = True
                    break
        except Exception:
            pass
        time.sleep(0.2)

    if not ready:
        proc.kill()
        raise TimeoutError("Uvicorn did not become ready within 15 seconds")
    return proc


def stop_uvicorn(proc: subprocess.Popen):
    """Gracefully stop Uvicorn and kill any leftover worker processes."""
    try:
        proc.terminate()
        proc.wait(timeout=3.0)
    except Exception:
        try:
            proc.kill()
            proc.wait(timeout=2.0)
        except Exception:
            pass

    # Ensure no lingering processes on port
    try:
        out = subprocess.check_output(["lsof", "-t", f"-i:{PORT}"], text=True)
        for pid in out.strip().splitlines():
            if pid.strip().isdigit():
                try:
                    os.kill(int(pid.strip()), 9)
                except OSError:
                    pass
    except subprocess.SubprocessError:
        pass
    time.sleep(0.5)


def calculate_latencies(durations: List[float]) -> Dict[str, float]:
    """Calculate latency statistics from duration list (in ms)."""
    if not durations:
        return {"avg": 0, "p50": 0, "p95": 0, "p99": 0, "min": 0, "max": 0}
    sorted_d = sorted(durations)
    n = len(sorted_d)
    avg = sum(sorted_d) / n
    p50 = sorted_d[int(n * 0.50)]
    p95 = sorted_d[min(int(n * 0.95), n - 1)]
    p99 = sorted_d[min(int(n * 0.99), n - 1)]
    return {
        "avg": round(avg, 1),
        "p50": round(p50, 1),
        "p95": round(p95, 1),
        "p99": round(p99, 1),
        "min": round(sorted_d[0], 1),
        "max": round(sorted_d[-1], 1),
    }


def prefetch_token() -> str:
    """Fetch an authentication token for fallback or baseline queries."""
    with httpx.Client(timeout=5.0) as client:
        r = client.post(
            f"{BASE_URL}/api/v1/auth/login",
            json={"email": "web.student@test.com", "password": "password123"},
            headers={"X-Forwarded-For": "198.51.100.1"},
        )
        if r.status_code == 200:
            return r.json()["access_token"]
        raise RuntimeError(f"Login failed during token prefetch: {r.status_code} {r.text}")


# =====================================================================
# Scenario A: Burst Test
# 50 simultaneous clients, fresh unpooled HTTP connections, no think time
# =====================================================================
def run_scenario_a(workers: int) -> Dict[str, Any]:
    print(f"--- Running Scenario A (Burst Test) on {workers} Worker(s) ---")
    setup_disposable_environment()
    proc = start_uvicorn(workers)
    monitor = ProcessMetricsMonitor(proc.pid)
    monitor.start()

    token = prefetch_token()

    concurrency = 50
    requests_per_client = 10
    total_expected = concurrency * requests_per_client
    barrier = threading.Barrier(concurrency)

    results_lock = threading.Lock()
    all_latencies_ms: List[float] = []
    status_counts: Dict[str, int] = {}
    timeouts = 0
    success_count = 0
    fail_count = 0

    endpoints = [
        ("POST", "/api/v1/auth/login", True, {"email": "web.student@test.com", "password": "password123"}),
        ("GET", "/api/v1/dashboard/student", False, None),
        ("GET", "/api/v1/tasks", False, None),
        ("GET", "/api/v1/events", False, None),
        ("GET", "/api/v1/tasks/1/document", False, None),
        ("GET", "/api/v1/dashboard/student", False, None),
        ("GET", "/api/v1/tasks", False, None),
        ("GET", "/api/v1/events", False, None),
        ("GET", "/api/v1/tasks/1/document", False, None),
        ("GET", "/api/v1/dashboard/student", False, None),
    ]

    def client_worker(client_id: int):
        nonlocal timeouts, success_count, fail_count
        client_ip = f"198.51.100.{client_id + 1}"
        barrier.wait()  # Synchronize all 50 clients to fire simultaneously

        for req_idx in range(requests_per_client):
            method, path, is_login, payload = endpoints[req_idx]
            headers = {
                "X-Forwarded-For": client_ip,
                "Connection": "close",  # Force unpooled fresh TCP connection per request
            }
            if not is_login:
                headers["Authorization"] = f"Bearer {token}"

            req_start = time.perf_counter()
            status_str = "TIMEOUT"
            duration_ms = CLIENT_TIMEOUT * 1000.0

            try:
                # Fresh unpooled client per request
                with httpx.Client(timeout=CLIENT_TIMEOUT) as client:
                    if method == "POST":
                        res = client.post(f"{BASE_URL}{path}", json=payload, headers=headers)
                    else:
                        res = client.get(f"{BASE_URL}{path}", headers=headers)
                    duration_ms = (time.perf_counter() - req_start) * 1000.0
                    status_str = str(res.status_code)
                    if res.status_code == 200:
                        is_success = True
                    else:
                        is_success = False
            except httpx.TimeoutException:
                duration_ms = CLIENT_TIMEOUT * 1000.0
                status_str = "TIMEOUT"
                is_success = False
            except Exception as ex:
                duration_ms = (time.perf_counter() - req_start) * 1000.0
                status_str = f"ERR_{type(ex).__name__}"
                is_success = False

            with results_lock:
                all_latencies_ms.append(duration_ms)
                status_counts[status_str] = status_counts.get(status_str, 0) + 1
                if is_success:
                    success_count += 1
                else:
                    fail_count += 1
                    if status_str == "TIMEOUT":
                        timeouts += 1

    wall_start = time.time()
    threads = [threading.Thread(target=client_worker, args=(i,)) for i in range(concurrency)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    wall_duration = time.time() - wall_start

    metrics = monitor.stop()
    stop_uvicorn(proc)

    rps = round(total_expected / wall_duration, 1) if wall_duration > 0 else 0.0
    err_rate = round((fail_count / total_expected) * 100.0, 1)
    latency_stats = calculate_latencies(all_latencies_ms)

    return {
        "scenario": "Scenario A (Burst)",
        "workers": workers,
        "concurrency": concurrency,
        "total_requests": total_expected,
        "success_count": success_count,
        "fail_count": fail_count,
        "timeout_count": timeouts,
        "error_rate_pct": err_rate,
        "wall_time_s": round(wall_duration, 2),
        "rps": rps,
        "status_distribution": status_counts,
        "latency_ms": latency_stats,
        "system": metrics,
    }


# =====================================================================
# Scenario B: Realistic Student Usage
# 50 simulated students, pooled persistent connections, realistic think time
# =====================================================================
def run_scenario_b(workers: int) -> Dict[str, Any]:
    print(f"--- Running Scenario B (Realistic Usage) on {workers} Worker(s) ---")
    setup_disposable_environment()
    proc = start_uvicorn(workers)
    monitor = ProcessMetricsMonitor(proc.pid)
    monitor.start()

    concurrency = 50
    requests_per_client = 10
    total_expected = concurrency * requests_per_client
    stagger_start = threading.Barrier(concurrency)

    results_lock = threading.Lock()
    all_latencies_ms: List[float] = []
    status_counts: Dict[str, int] = {}
    timeouts = 0
    success_count = 0
    fail_count = 0

    student_journey = [
        ("POST", "/api/v1/auth/login", True, {"email": "web.student@test.com", "password": "password123"}),
        ("GET", "/api/v1/dashboard/student", False, None),
        ("GET", "/api/v1/tasks", False, None),
        ("GET", "/api/v1/tasks/1/document", False, None),
        ("GET", "/api/v1/events", False, None),
        ("GET", "/api/v1/dashboard/student", False, None),
        ("GET", "/api/v1/tasks", False, None),
        ("GET", "/api/v1/events", False, None),
        ("GET", "/api/v1/tasks/1/document", False, None),
        ("GET", "/api/v1/dashboard/student", False, None),
    ]

    def simulated_student(student_id: int):
        nonlocal timeouts, success_count, fail_count
        client_ip = f"198.51.100.{student_id + 1}"
        stagger_start.wait()
        # Random initial stagger between 0.0s and 0.5s to simulate natural student arrival
        time.sleep(random.uniform(0.0, 0.5))

        # Persistent connection pool per student (HTTP keep-alive)
        with httpx.Client(timeout=CLIENT_TIMEOUT) as session:
            auth_token = None

            for step_idx, (method, path, is_login, payload) in enumerate(student_journey):
                if step_idx > 0:
                    # Realistic think time delay between 0.2s and 0.6s
                    time.sleep(random.uniform(0.2, 0.6))

                headers = {"X-Forwarded-For": client_ip}
                if auth_token and not is_login:
                    headers["Authorization"] = f"Bearer {auth_token}"

                req_start = time.perf_counter()
                status_str = "TIMEOUT"
                duration_ms = CLIENT_TIMEOUT * 1000.0

                try:
                    if method == "POST":
                        res = session.post(f"{BASE_URL}{path}", json=payload, headers=headers)
                    else:
                        res = session.get(f"{BASE_URL}{path}", headers=headers)
                    duration_ms = (time.perf_counter() - req_start) * 1000.0
                    status_str = str(res.status_code)
                    if res.status_code == 200:
                        is_success = True
                        if is_login:
                            data = res.json()
                            auth_token = data.get("access_token")
                    else:
                        is_success = False
                except httpx.TimeoutException:
                    duration_ms = CLIENT_TIMEOUT * 1000.0
                    status_str = "TIMEOUT"
                    is_success = False
                except Exception as ex:
                    duration_ms = (time.perf_counter() - req_start) * 1000.0
                    status_str = f"ERR_{type(ex).__name__}"
                    is_success = False

                with results_lock:
                    all_latencies_ms.append(duration_ms)
                    status_counts[status_str] = status_counts.get(status_str, 0) + 1
                    if is_success:
                        success_count += 1
                    else:
                        fail_count += 1
                        if status_str == "TIMEOUT":
                            timeouts += 1

    wall_start = time.time()
    threads = [threading.Thread(target=simulated_student, args=(i,)) for i in range(concurrency)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    wall_duration = time.time() - wall_start

    metrics = monitor.stop()
    stop_uvicorn(proc)

    rps = round(total_expected / wall_duration, 1) if wall_duration > 0 else 0.0
    err_rate = round((fail_count / total_expected) * 100.0, 1)
    latency_stats = calculate_latencies(all_latencies_ms)

    return {
        "scenario": "Scenario B (Realistic)",
        "workers": workers,
        "concurrency": concurrency,
        "total_requests": total_expected,
        "success_count": success_count,
        "fail_count": fail_count,
        "timeout_count": timeouts,
        "error_rate_pct": err_rate,
        "wall_time_s": round(wall_duration, 2),
        "rps": rps,
        "status_distribution": status_counts,
        "latency_ms": latency_stats,
        "system": metrics,
    }


def main():
    print("==================================================================")
    print("PHASE 7 — UVICORN WORKER COMPARISON & LOAD VALIDATION BENCHMARK")
    print("==================================================================")
    active_sha = subprocess.check_output(["shasum", "-a", "256", ACTIVE_DB], text=True).split()[0]
    print(f"Pre-test active DB SHA-256: {active_sha}")
    if active_sha != "45b84b8ec4b2cea823452c832f2dd506f015721ab8a861badcca1eebb05fed31":
        print("ERROR: Active DB checksum does not match expected baseline! Aborting.")
        sys.exit(1)

    all_results = []
    worker_configs = [1, 2, 4]

    for w in worker_configs:
        res_a = run_scenario_a(w)
        all_results.append(res_a)
        print(f"Result 1w/2w/4w Scenario A ({w}w): {res_a['success_count']}/{res_a['total_requests']} OK, "
              f"{res_a['timeout_count']} Timeouts, Avg Latency: {res_a['latency_ms']['avg']}ms, "
              f"p95: {res_a['latency_ms']['p95']}ms, RPS: {res_a['rps']}, Peak CPU: {res_a['system']['peak_cpu_pct']}%, Peak RSS: {res_a['system']['peak_rss_mb']}MB")
        time.sleep(1.0)

        res_b = run_scenario_b(w)
        all_results.append(res_b)
        print(f"Result 1w/2w/4w Scenario B ({w}w): {res_b['success_count']}/{res_b['total_requests']} OK, "
              f"{res_b['timeout_count']} Timeouts, Avg Latency: {res_b['latency_ms']['avg']}ms, "
              f"p95: {res_b['latency_ms']['p95']}ms, RPS: {res_b['rps']}, Peak CPU: {res_b['system']['peak_cpu_pct']}%, Peak RSS: {res_b['system']['peak_rss_mb']}MB")
        time.sleep(1.0)

    # Post-test checksum verification
    post_sha = subprocess.check_output(["shasum", "-a", "256", ACTIVE_DB], text=True).split()[0]
    print(f"\nPost-test active DB SHA-256: {post_sha}")
    assert post_sha == active_sha, "Active database was modified during testing!"
    print("Active database integrity 100% PRESERVED.\n")

    # Output JSON summary for report generation
    import json
    print("BENCHMARK_RESULTS_JSON_START")
    print(json.dumps(all_results, indent=2))
    print("BENCHMARK_RESULTS_JSON_END")


if __name__ == "__main__":
    main()
