"""Application configuration loaded from environment variables."""

from pydantic_settings import BaseSettings
from typing import List


class Settings(BaseSettings):
    """Application settings loaded from .env file."""

    DATABASE_URL: str = "sqlite:///./aws_community_hub.db"
    SECRET_KEY: str = "dev-secret-key-change-in-production"
    FIREBASE_CREDENTIALS_PATH: str = ""
    UPLOAD_DIR: str = "./uploads"
    MAX_RESOURCE_UPLOAD_BYTES: int = 50 * 1024 * 1024  # 50 MB
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"
    GMAIL_CREDENTIALS_PATH: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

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
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",")]

    @property
    def firebase_enabled(self) -> bool:
        return bool(self.FIREBASE_CREDENTIALS_PATH)

    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


settings = Settings()
