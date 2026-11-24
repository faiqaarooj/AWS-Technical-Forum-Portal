"""Application configuration loaded from environment variables."""

from pydantic_settings import BaseSettings
from typing import List, Optional, Set, Union
import os
import ipaddress
from urllib.parse import urlparse


class Settings(BaseSettings):
    """Application settings loaded from .env file."""

    ENVIRONMENT: Optional[str] = "development"  # "development", "staging", "production", "prod", "test"
    DATABASE_URL: str = "sqlite:///./aws_community_hub.db"
    DATABASE_MIGRATION_URL: Optional[str] = None
    SECRET_KEY: str = "dev-secret-key-change-in-production"
    RATE_LIMIT_STORAGE_URL: str = ""  # e.g. "redis://localhost:6379" (required in production)
    SESSION_ACTIVITY_REDIS_URL: Optional[str] = None
    TRUSTED_PROXIES: str = "127.0.0.1,::1"  # Comma-separated list of trusted reverse proxy IPs or CIDRs
    FIREBASE_CREDENTIALS_PATH: str = ""
    UPLOAD_DIR: str = "./uploads"
    MAX_RESOURCE_UPLOAD_BYTES: int = 50 * 1024 * 1024  # 50 MB
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"
    GMAIL_CREDENTIALS_PATH: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours
    DOWNLOAD_TICKET_TTL_SECONDS: int = 60  # Short-lived single-use download ticket TTL
    DOWNLOAD_TICKET_DB_PATH: str = "./uploads/.download_tickets.db"

    # Serverless & Deployment settings
    IS_SERVERLESS: bool = False
    RUN_MIGRATIONS_ON_STARTUP: bool = False
    USE_NULL_POOL: bool = True

    # Storage backend settings ("local" or "supabase")
    STORAGE_BACKEND: str = "local"
    SUPABASE_URL: str = ""
    SUPABASE_KEY: str = ""  # Service role key for backend operations
    SUPABASE_ANON_KEY: str = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indicm1mbmF4dmtlZXVyZ3h3cWF5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUzMzA4MTcsImV4cCI6MjExMDkwNjgxN30.eWTQbsISYMEUnf-w5CXOJtQGCZmWNrCyU7hmfB_KpRw"
    SUPABASE_AUTH_ENABLED: bool = True
    SUPABASE_SECRET_KEY: Optional[str] = None
    SUPABASE_STORAGE_BUCKET: Optional[str] = None
    SUPABASE_STORAGE_BUCKET_AVATARS: str = "avatars"
    SUPABASE_STORAGE_BUCKET_BADGES: str = "badges"
    SUPABASE_STORAGE_BUCKET_TASKS: str = "task-documents"
    SUPABASE_STORAGE_BUCKET_CURRICULUM: str = "curriculum-resources"
    SUPABASE_STORAGE_BUCKET_SESSIONS: str = "session-resources"
    SUPABASE_STORAGE_BUCKET_SUBMISSIONS: str = "submissions"
    SUPABASE_STORAGE_BUCKET_TEMP: str = "temp-uploads"
    STORAGE_SIGNED_URL_TTL_SECONDS: int = 300  # 5 minutes

    # Session & Inactivity timeout settings (5 minutes inactivity)
    SESSION_INACTIVITY_TIMEOUT_SECONDS: int = 300  # 5 minutes
    ENFORCE_INACTIVITY_TIMEOUT: bool = True

    # CORS & Vercel preview domain pattern
    VERCEL_PREVIEW_PATTERN: str = r"^https:\/\/[a-zA-Z0-9_-]+\.vercel\.app$"
    ALLOW_VERCEL_PREVIEWS: bool = True

    # Email notification settings
    EMAIL_PROVIDER: str = "mock"  # "smtp", "resend", "ses", "mock"
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_USE_TLS: bool = True
    SMTP_FROM_EMAIL: str = "noreply@awssbgl.lgu.edu.pk"
    SMTP_FROM_NAME: str = "AWS SBGL-LGU Community Hub"
    RESEND_API_KEY: str = ""
    PORTAL_BASE_URL: str = "http://localhost:3000"

    @property
    def normalized_environment(self) -> str:
        """Normalized environment string: stripped of whitespace and lowercase."""
        return (self.ENVIRONMENT or "").strip().lower()

    @property
    def is_production(self) -> bool:
        """Determine if current environment is production, immune to casing or whitespace variations."""
        return self.normalized_environment in ("production", "prod")

    @property
    def is_serverless(self) -> bool:
        """Determine if application is running in a serverless environment (e.g. Vercel)."""
        return bool(self.IS_SERVERLESS or os.environ.get("VERCEL") == "1")

    @property
    def should_run_migrations_on_startup(self) -> bool:
        """Control whether DDL and table creations run at application boot.
        Disabled by default across all environments so schema modifications happen
        exclusively via explicit Alembic migrations.
        """
        return bool(self.RUN_MIGRATIONS_ON_STARTUP)

    @property
    def cors_origins_list(self) -> List[str]:
        """Normalized list of allowed CORS origins with whitespace and trailing slashes stripped."""
        raw = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        if self.PORTAL_BASE_URL and self.PORTAL_BASE_URL.strip():
            portal_origin = self.PORTAL_BASE_URL.strip().rstrip("/")
            if portal_origin not in raw:
                raw.append(portal_origin)
        if not raw and not self.is_production:
            return ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173", "http://127.0.0.1:5173"]
        return raw

    @property
    def trusted_proxy_networks(self) -> List[Union[ipaddress.IPv4Network, ipaddress.IPv6Network]]:
        """Parse TRUSTED_PROXIES into a list of IPv4/IPv6 Network objects (supporting single IPs and CIDRs)."""
        raw_list = [p.strip() for p in self.TRUSTED_PROXIES.split(",") if p.strip()]
        networks = []
        for item in raw_list:
            try:
                networks.append(ipaddress.ip_network(item, strict=False))
            except ValueError:
                continue
        return networks

    def is_ip_trusted(self, ip_str: Optional[str]) -> bool:
        """Check if an IP address string belongs to any configured trusted proxy network."""
        if not ip_str:
            return False
        try:
            ip_obj = ipaddress.ip_address(ip_str.strip())
        except ValueError:
            return False
        for net in self.trusted_proxy_networks:
            if ip_obj in net:
                return True
        return False

    def validate_trusted_proxies(self):
        """Validate all entries in TRUSTED_PROXIES during startup."""
        raw_list = [p.strip() for p in self.TRUSTED_PROXIES.split(",") if p.strip()]
        for item in raw_list:
            try:
                ipaddress.ip_network(item, strict=False)
            except ValueError:
                raise RuntimeError(
                    f"FATAL SECURITY CONFIGURATION: Invalid proxy IP/CIDR in TRUSTED_PROXIES: '{item}'. "
                    "Must be a valid IPv4/IPv6 address or CIDR range."
                )

    @property
    def firebase_enabled(self) -> bool:
        return bool(self.FIREBASE_CREDENTIALS_PATH)

    def validate_security(self):
        """Enforce strict production startup validation and verify infrastructure connectivity."""
        # Always validate trusted proxies syntax regardless of environment
        self.validate_trusted_proxies()

        if self.is_production:
            # 1. SECRET_KEY validation
            if not self.SECRET_KEY or self.SECRET_KEY == "dev-secret-key-change-in-production":
                raise RuntimeError(
                    "FATAL SECURITY CONFIGURATION: Insecure default SECRET_KEY configured in production. "
                    "Set a cryptographically secure SECRET_KEY in your production environment variables."
                )
            if len(self.SECRET_KEY.strip()) < 32:
                raise RuntimeError(
                    f"FATAL SECURITY CONFIGURATION: Production SECRET_KEY is too short ({len(self.SECRET_KEY.strip())} chars). "
                    "Must be at least 32 characters long."
                )

            # 2. CORS configuration validation
            if not self.cors_origins_list or len(self.cors_origins_list) == 0:
                raise RuntimeError(
                    "FATAL SECURITY CONFIGURATION: CORS_ORIGINS must be explicitly configured with allowed frontend domains in production."
                )
            if "*" in self.cors_origins_list:
                raise RuntimeError(
                    "FATAL SECURITY CONFIGURATION: Wildcard '*' CORS_ORIGINS is prohibited in production when credentials are enabled."
                )
            for origin in self.cors_origins_list:
                if not (origin.startswith("http://") or origin.startswith("https://")):
                    raise RuntimeError(
                        f"FATAL SECURITY CONFIGURATION: Invalid CORS origin '{origin}'. Origins must include scheme (https:// or http://)."
                    )

            # 3. Distributed Rate Limiting Storage validation & live connectivity check
            if not self.RATE_LIMIT_STORAGE_URL or not (
                self.RATE_LIMIT_STORAGE_URL.startswith("redis://") or self.RATE_LIMIT_STORAGE_URL.startswith("rediss://")
            ):
                raise RuntimeError(
                    "FATAL SECURITY CONFIGURATION: RATE_LIMIT_STORAGE_URL must be configured with a Redis instance "
                    "(e.g. 'redis://host:port' or 'rediss://...') in production for distributed rate limiting across workers."
                )

            # 4. Storage configuration validation in production
            if self.STORAGE_BACKEND == "supabase":
                if not self.SUPABASE_URL or not self.SUPABASE_KEY:
                    raise RuntimeError(
                        "FATAL SECURITY CONFIGURATION: SUPABASE_URL and SUPABASE_KEY must be configured when STORAGE_BACKEND is 'supabase'."
                    )

            # Verify actual Redis connectivity without exposing credentials in logs
            import redis
            try:
                r = redis.from_url(self.RATE_LIMIT_STORAGE_URL, socket_connect_timeout=2.0, socket_timeout=2.0)
                r.ping()
            except Exception as e:
                parsed = urlparse(self.RATE_LIMIT_STORAGE_URL)
                safe_host = f"{parsed.scheme}://{parsed.hostname}:{parsed.port or 6379}"
                raise RuntimeError(
                    f"FATAL SECURITY CONFIGURATION: Failed to connect to production Redis at {safe_host}. "
                    f"Error: {type(e).__name__}. Ensure Redis is running and reachable."
                ) from None

    def model_post_init(self, __context):
        if self.SUPABASE_SECRET_KEY and not self.SUPABASE_KEY:
            self.SUPABASE_KEY = self.SUPABASE_SECRET_KEY
        if self.SESSION_ACTIVITY_REDIS_URL and not self.RATE_LIMIT_STORAGE_URL:
            self.RATE_LIMIT_STORAGE_URL = self.SESSION_ACTIVITY_REDIS_URL

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


settings = Settings()
