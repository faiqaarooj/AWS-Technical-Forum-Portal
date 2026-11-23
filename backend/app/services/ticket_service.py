"""Download ticket service for secure, ephemeral, single-use resource delivery.

Generates cryptographically random, short-lived download tickets.
Only secure SHA-256 hashes of tickets are stored, never raw ticket tokens.
Guarantees atomic single-use consumption and replay immunity via atomic database operations.
Supports primary database (PostgreSQL in production, SQLite in local dev)
as well as standalone test database paths for isolated test harnesses.
"""

import os
import time
from datetime import datetime, timezone, timedelta
import secrets
import hashlib
import sqlite3
import logging
from typing import Optional, Any
from pathlib import Path
from sqlalchemy import update, delete
from sqlalchemy.orm import Session
from app.config import settings
from app.database import SessionLocal
from app.models.download_ticket import DownloadTicket

logger = logging.getLogger(__name__)


class DownloadTicketService:
    """Manages ephemeral, single-use download tickets in primary DB or custom test store."""

    def __init__(self, db_path: Optional[str] = None):
        self.custom_db_path = db_path
        self._sqlite_fallback_path = db_path or self._resolve_default_sqlite_path()
        if self._sqlite_fallback_path:
            self._init_sqlite_db(self._sqlite_fallback_path)

    def _resolve_default_sqlite_path(self) -> str:
        if getattr(settings, "is_serverless", False):
            return "/tmp/.download_tickets.db"
        raw = Path(getattr(settings, "DOWNLOAD_TICKET_DB_PATH", "./uploads/.download_tickets.db"))
        if not raw.is_absolute():
            backend_dir = Path(__file__).resolve().parent.parent.parent
            return str((backend_dir / raw).resolve())
        return str(raw.resolve())

    def _get_sqlite_connection(self, path: Optional[str] = None):
        target = path or self.custom_db_path or self._sqlite_fallback_path
        conn = sqlite3.connect(target, timeout=10.0, isolation_level=None)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_sqlite_db(self, path: str):
        try:
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
            conn = sqlite3.connect(path, timeout=10.0, isolation_level=None)
            try:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS download_tickets (
                        ticket_hash TEXT PRIMARY KEY,
                        user_id INTEGER NOT NULL,
                        resource_type TEXT NOT NULL,
                        resource_id TEXT NOT NULL,
                        created_at REAL NOT NULL,
                        expires_at REAL NOT NULL,
                        is_consumed INTEGER NOT NULL DEFAULT 0,
                        consumed_at REAL NULL
                    );
                """)
                conn.execute("CREATE INDEX IF NOT EXISTS ix_dt_expiry ON download_tickets(expires_at);")
                conn.execute("CREATE INDEX IF NOT EXISTS ix_dt_consumed ON download_tickets(is_consumed);")
            finally:
                conn.close()
        except Exception as e:
            logger.error("Failed to init SQLite ticket db: %s", e)

    def _use_sqlalchemy_table(self, session: Session) -> bool:
        """Check if download_tickets table exists in primary database."""
        if self.custom_db_path:
            return False
        try:
            from sqlalchemy import inspect
            inspector = inspect(session.bind)
            return "download_tickets" in inspector.get_table_names()
        except Exception:
            return False

    @staticmethod
    def hash_ticket(ticket: str) -> str:
        """Compute SHA-256 hash of a ticket for secure storage."""
        return hashlib.sha256(ticket.encode("utf-8")).hexdigest()

    def issue_ticket(
        self,
        user_id: int,
        resource_type: str,
        resource_id: Any,
        ttl_seconds: Optional[float] = None,
        db: Optional[Session] = None,
    ) -> Optional[str]:
        """Issue a short-lived download ticket bound to user and resource.
        Returns the raw ticket token (to be sent once to client), storing only its hash.
        """
        if ttl_seconds is None:
            ttl_seconds = float(getattr(settings, "DOWNLOAD_TICKET_TTL_SECONDS", 60))

        raw_ticket = secrets.token_urlsafe(32)
        ticket_hash = self.hash_ticket(raw_ticket)
        res_id_str = str(resource_id)

        session_provided = db is not None
        session = db or SessionLocal()
        try:
            if self._use_sqlalchemy_table(session):
                # Primary application database mode (PostgreSQL in production or migrated SQLite)
                now_dt = datetime.now(timezone.utc)
                expires_dt = now_dt + timedelta(seconds=ttl_seconds)
                cutoff = now_dt - timedelta(seconds=300)
                session.execute(delete(DownloadTicket).where(DownloadTicket.expires_at < cutoff))

                ticket_record = DownloadTicket(
                    ticket_hash=ticket_hash,
                    user_id=user_id,
                    resource_type=resource_type,
                    resource_id=res_id_str,
                    created_at=now_dt,
                    expires_at=expires_dt,
                    is_consumed=False,
                )
                session.add(ticket_record)
                session.commit()
                return raw_ticket
        except Exception as e:
            logger.error("Failed to issue download ticket via SQLAlchemy: %s", e)
            session.rollback()
        finally:
            if not session_provided:
                session.close()

        # Standalone SQLite / unmigrated dev fallback mode
        now = time.time()
        expires_at = now + ttl_seconds
        try:
            conn = self._get_sqlite_connection()
            try:
                conn.execute("DELETE FROM download_tickets WHERE expires_at < ?;", (now - 300.0,))
                conn.execute("""
                    INSERT INTO download_tickets (
                        ticket_hash, user_id, resource_type, resource_id, created_at, expires_at, is_consumed
                    ) VALUES (?, ?, ?, ?, ?, ?, 0);
                """, (ticket_hash, user_id, resource_type, res_id_str, now, expires_at))
                return raw_ticket
            finally:
                conn.close()
        except sqlite3.Error as e:
            logger.error("Failed to issue download ticket in sqlite: %s", e)
            return None

    def consume_ticket(
        self,
        raw_ticket: str,
        resource_type: str,
        resource_id: Any,
        expected_user_id: Optional[int] = None,
        db: Optional[Session] = None,
    ) -> Optional[int]:
        """Atomically consume a ticket."""
        if not raw_ticket or not isinstance(raw_ticket, str):
            return None

        ticket_hash = self.hash_ticket(raw_ticket)
        res_id_str = str(resource_id)

        session_provided = db is not None
        session = db or SessionLocal()
        try:
            if self._use_sqlalchemy_table(session):
                now_dt = datetime.now(timezone.utc)
                stmt = (
                    update(DownloadTicket)
                    .where(
                        DownloadTicket.ticket_hash == ticket_hash,
                        DownloadTicket.is_consumed == False,
                        DownloadTicket.expires_at > now_dt,
                        DownloadTicket.resource_type == resource_type,
                        DownloadTicket.resource_id == res_id_str,
                    )
                )
                if expected_user_id is not None:
                    stmt = stmt.where(DownloadTicket.user_id == expected_user_id)

                stmt = stmt.values(is_consumed=True, consumed_at=now_dt).returning(DownloadTicket.user_id)
                result = session.execute(stmt)
                row = result.fetchone()
                session.commit()
                if row:
                    return row[0]
                return None
        except Exception as e:
            logger.error("Download ticket consumption failed via SQLAlchemy: %s", e)
            session.rollback()
        finally:
            if not session_provided:
                session.close()

        # Standalone SQLite / unmigrated dev fallback mode
        now = time.time()
        try:
            conn = self._get_sqlite_connection()
            try:
                cursor = conn.cursor()
                if expected_user_id is not None:
                    cursor.execute("""
                        UPDATE download_tickets
                        SET is_consumed = 1, consumed_at = ?
                        WHERE ticket_hash = ?
                          AND is_consumed = 0
                          AND expires_at > ?
                          AND resource_type = ?
                          AND resource_id = ?
                          AND user_id = ?
                        RETURNING user_id;
                    """, (now, ticket_hash, now, resource_type, res_id_str, expected_user_id))
                else:
                    cursor.execute("""
                        UPDATE download_tickets
                        SET is_consumed = 1, consumed_at = ?
                        WHERE ticket_hash = ?
                          AND is_consumed = 0
                          AND expires_at > ?
                          AND resource_type = ?
                          AND resource_id = ?
                        RETURNING user_id;
                    """, (now, ticket_hash, now, resource_type, res_id_str))
                row = cursor.fetchone()
                if row:
                    return row[0]
                return None
            finally:
                conn.close()
        except sqlite3.Error as e:
            logger.error("Download ticket consumption failed in sqlite: %s", e)
            return None

    def cleanup_expired(self, older_than_seconds: float = 0.0, db: Optional[Session] = None) -> int:
        """Prune expired tickets from store."""
        if self.custom_db_path:
            now = time.time()
            cutoff = now - older_than_seconds
            try:
                conn = self._get_sqlite_connection()
                try:
                    cursor = conn.cursor()
                    cursor.execute("DELETE FROM download_tickets WHERE expires_at < ?;", (cutoff,))
                    return cursor.rowcount
                finally:
                    conn.close()
            except sqlite3.Error as e:
                logger.error("Failed to cleanup expired download tickets: %s", e)
                return 0

        now_dt = datetime.now(timezone.utc)
        cutoff_dt = now_dt - timedelta(seconds=older_than_seconds)
        session_provided = db is not None
        session = db or SessionLocal()
        try:
            res = session.execute(
                delete(DownloadTicket).where(DownloadTicket.expires_at < cutoff_dt)
            )
            count = res.rowcount
            session.commit()
            return count
        except Exception as e:
            logger.error("Failed to cleanup expired download tickets: %s", e)
            session.rollback()
            return 0
        finally:
            if not session_provided:
                session.close()


_ticket_service_instance: Optional[DownloadTicketService] = None


def get_ticket_service() -> DownloadTicketService:
    global _ticket_service_instance
    if _ticket_service_instance is None:
        _ticket_service_instance = DownloadTicketService()
    return _ticket_service_instance


def set_ticket_service(svc: Optional[DownloadTicketService]) -> None:
    global _ticket_service_instance
    _ticket_service_instance = svc


ticket_service = get_ticket_service()
