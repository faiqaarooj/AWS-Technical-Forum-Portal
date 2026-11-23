"""Session activity tracker for server-side inactivity timeout enforcement.

Enforces:
- 5-minute (300-second) inactivity timeout server-side.
- Rejection of tokens that have been idle for longer than the timeout period.
- Rolling session activity renewal for active requests.
- Distributed Redis-backed tracking using atomic Lua scripts (shared across all Vercel instances).
- Strict fail-closed behavior in production: NO process-local fallback in serverless production.
- Thread-safe in-memory sliding window fallback exclusively for local offline testing.
"""

import os
import time
import logging
import threading
from typing import Optional
from app.config import settings

logger = logging.getLogger(__name__)

_local_activity_lock = threading.Lock()
_local_activity_cache: dict[int, float] = {}
_redis_client = None
_last_redis_url = None

_LUA_ACTIVITY_SCRIPT = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local timeout = tonumber(ARGV[2])
local token_iat_str = ARGV[3]
local token_iat = nil
if token_iat_str ~= "" then
    token_iat = tonumber(token_iat_str)
end

local last_active_raw = redis.call('GET', key)
if last_active_raw then
    local last_active = tonumber(last_active_raw)
    if (now - last_active) > timeout then
        redis.call('DEL', key)
        return 0
    end
else
    if token_iat and (now - token_iat) > timeout then
        return 0
    end
end

redis.call('SET', key, tostring(now), 'EX', math.floor(timeout + 60))
return 1
"""


def _is_production_serverless() -> bool:
    """Determine whether the application is running in a production or serverless environment."""
    env = getattr(settings, "ENVIRONMENT", "").lower()
    return env == "production" or os.environ.get("VERCEL") == "1"


def _get_redis(force_refresh: bool = False):
    global _redis_client, _last_redis_url
    url = getattr(settings, "RATE_LIMIT_STORAGE_URL", "")
    if force_refresh or _redis_client is None or url != _last_redis_url:
        _last_redis_url = url
        if url and (url.startswith("redis://") or url.startswith("rediss://")):
            try:
                import redis
                _redis_client = redis.from_url(
                    url,
                    socket_connect_timeout=1.0,
                    socket_timeout=1.0,
                    decode_responses=True,
                )
            except Exception as e:
                logger.error("Failed to connect to Redis for session activity: %s", e)
                _redis_client = None
        else:
            _redis_client = None
    return _redis_client


def set_redis_client(client) -> None:
    """Set custom Redis client (used for isolated test mocking)."""
    global _redis_client
    _redis_client = client


class SessionActivityTracker:
    """Tracks and enforces server-side user inactivity timeout."""

    @staticmethod
    def get_timeout_seconds() -> float:
        return float(getattr(settings, "SESSION_INACTIVITY_TIMEOUT_SECONDS", 300))

    @classmethod
    def check_and_update_activity(cls, user_id: int, token_iat: Optional[float] = None) -> bool:
        """Check if user session has exceeded inactivity timeout.
        Returns True if active and updated.
        Returns False if expired due to inactivity or if Redis is unavailable in production.
        """
        if not getattr(settings, "ENFORCE_INACTIVITY_TIMEOUT", True):
            return True

        timeout = cls.get_timeout_seconds()
        now = time.time()
        is_prod = _is_production_serverless()
        r = _get_redis()

        # In production serverless, Redis is mandatory: fail closed immediately if missing
        if is_prod and r is None:
            logger.error("Production serverless requires Redis for session activity tracking. Rejecting request.")
            return False

        # Redis distributed tracking using atomic Lua evaluation
        if r is not None:
            key = f"hub:session_activity:{user_id}"
            iat_str = str(token_iat) if token_iat is not None else ""
            try:
                # Use atomic Lua script to guarantee race-condition-free sliding window update
                result = r.eval(_LUA_ACTIVITY_SCRIPT, 1, key, str(now), str(timeout), iat_str)
                return bool(result == 1)
            except Exception as exc:
                logger.error("Redis activity check error for user %s: %s", user_id, exc)
                if is_prod:
                    # In production serverless, FAIL CLOSED on Redis errors — never fall back to local memory
                    return False
                # In local dev only, fall through to in-memory check below

        # In-memory sliding window tracking (LOCAL DEV & OFFLINE TEST HARNESS ONLY)
        if is_prod:
            return False

        with _local_activity_lock:
            last_active = _local_activity_cache.get(user_id)
            if last_active is not None:
                if (now - last_active) > timeout:
                    _local_activity_cache.pop(user_id, None)
                    return False
            elif token_iat is not None:
                if (now - float(token_iat)) > timeout:
                    return False

            _local_activity_cache[user_id] = now
            return True

    @classmethod
    def clear_activity(cls, user_id: int) -> None:
        """Clear user activity on logout or account termination."""
        r = _get_redis()
        if r is not None:
            try:
                r.delete(f"hub:session_activity:{user_id}")
            except Exception as exc:
                logger.warning("Failed to clear Redis activity for user %s: %s", user_id, exc)
        with _local_activity_lock:
            _local_activity_cache.pop(user_id, None)


session_activity_tracker = SessionActivityTracker()

