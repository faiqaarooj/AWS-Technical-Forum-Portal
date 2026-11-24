"""Auth service — JWT token creation, password hashing, Firebase verification."""

from datetime import datetime, timedelta, timezone
from typing import Optional
import bcrypt
import jwt
from app.config import settings


ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt."""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a bcrypt hash."""
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT access token with iat and exp claims."""
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    to_encode.update({"iat": int(now.timestamp()), "exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str) -> Optional[dict]:
    """Decode and validate a JWT access token."""
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None


_SUPABASE_TOKEN_CACHE = {}


def verify_supabase_token(access_token: str) -> Optional[dict]:
    """Verify a Supabase Auth access token.
    1. Inspects token claims without verification to quickly detect Supabase token signature.
    2. Checks in-memory cache (TTL 60s) to avoid redundant external network roundtrips.
    3. Validates against Supabase Auth API GET /auth/v1/user.
    Returns dict with 'sub' (auth_uid), 'email', 'user_metadata', 'app_metadata' or None.
    """
    if not access_token or not getattr(settings, "SUPABASE_AUTH_ENABLED", True):
        return None

    # Quick heuristic check: only attempt Supabase verification if token looks like Supabase JWT
    try:
        unverified = jwt.decode(access_token, options={"verify_signature": False})
        iss = unverified.get("iss", "")
        aud = unverified.get("aud", "")
        if "supabase" not in iss and aud != "authenticated":
            return None
    except Exception:
        return None

    import hashlib
    import time

    token_hash = hashlib.sha256(access_token.encode("utf-8")).hexdigest()
    cached = _SUPABASE_TOKEN_CACHE.get(token_hash)
    if cached and cached.get("expires_at", 0) > time.time():
        return cached.get("data")

    supabase_url = (getattr(settings, "SUPABASE_URL", "") or "https://wbrmfnaxvkeeurgxwqay.supabase.co").rstrip("/")
    api_key = getattr(settings, "SUPABASE_ANON_KEY", "") or getattr(settings, "SUPABASE_KEY", "")

    try:
        import httpx
        headers = {
            "Authorization": f"Bearer {access_token}",
            "apikey": api_key,
        }
        with httpx.Client(timeout=4.0) as client:
            resp = client.get(f"{supabase_url}/auth/v1/user", headers=headers)
            if resp.status_code == 200:
                user_info = resp.json()
                data = {
                    "sub": user_info.get("id"),
                    "email": user_info.get("email"),
                    "user_metadata": user_info.get("user_metadata", {}),
                    "app_metadata": user_info.get("app_metadata", {}),
                }
                # Cache for 60 seconds to make parallel dashboard queries near-instantaneous
                if len(_SUPABASE_TOKEN_CACHE) > 200:
                    now = time.time()
                    for k in list(_SUPABASE_TOKEN_CACHE.keys()):
                        if _SUPABASE_TOKEN_CACHE[k].get("expires_at", 0) <= now:
                            _SUPABASE_TOKEN_CACHE.pop(k, None)
                _SUPABASE_TOKEN_CACHE[token_hash] = {
                    "expires_at": time.time() + 60,
                    "data": data,
                }
                return data
    except Exception:
        pass

    return None


def verify_firebase_token(id_token: str) -> Optional[dict]:
    """Verify a Firebase ID token. Returns decoded token or None."""
    if not settings.firebase_enabled:
        return None
    try:
        from firebase_admin import auth as firebase_auth
        decoded = firebase_auth.verify_id_token(id_token)
        return decoded
    except Exception:
        return None


def init_firebase():
    """Initialize Firebase Admin SDK if credentials are configured."""
    if not settings.firebase_enabled:
        return
    try:
        import firebase_admin
        from firebase_admin import credentials
        if not firebase_admin._apps:
            cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
            firebase_admin.initialize_app(cred)
    except Exception as e:
        print(f"Warning: Firebase initialization failed: {e}")
