import os
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote_plus

from dotenv import load_dotenv

# Load mock_test/backend/.env before reading os.environ (uvicorn cwd may vary).
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")


class Settings:
    def __init__(self) -> None:
        self.db_host: str = os.getenv("DB_HOST", "13.200.205.130").strip()
        self.db_port: int = int(os.getenv("DB_PORT", "3306"))
        self.db_user: str = os.getenv("DB_USER", "admin").strip()
        self.db_password: str = os.getenv("DB_PASSWORD", "").strip()
        self.db_name: str = os.getenv("DB_NAME", "admin_CriticalCareClasses").strip()
        # If false: only verify login; never UPDATE users.password (PHP owns the 32-char hash).
        # If true: after successful login, rewrite password column to Python-computed PHP-outer hash.
        self.auth_sync_password_on_login: bool = os.getenv(
            "AUTH_SYNC_PASSWORD_ON_LOGIN", ""
        ).lower() in ("1", "true", "yes")
        # LOCAL TESTING ONLY: when true, admin users API can expose decrypted/plaintext password fields.
        # Keep false in production.
        self.admin_expose_plaintext_password: bool = os.getenv(
            "ADMIN_EXPOSE_PLAINTEXT_PASSWORD", "false"
        ).lower() in ("1", "true", "yes")
        # When true, email-only login requires payment_status=Credit and approve=1 (like PHP site).
        # Set to false for internal/mock use where any existing user email is enough.
        self.email_only_login_strict: bool = os.getenv(
            "EMAIL_ONLY_LOGIN_STRICT", "true"
        ).lower() in ("1", "true", "yes")
        self.password_reset_otp_length: int = max(4, min(8, int(os.getenv("PASSWORD_RESET_OTP_LENGTH", "6"))))
        self.password_reset_otp_ttl_minutes: int = max(5, int(os.getenv("PASSWORD_RESET_OTP_TTL_MINUTES", "10")))
        self.password_reset_otp_resend_seconds: int = max(30, int(os.getenv("PASSWORD_RESET_OTP_RESEND_SECONDS", "60")))
        self.event_icu_d_conclave_slug: str = os.getenv(
            "EVENT_ICU_D_CONCLAVE_SLUG", "icu-id-conclave-2026"
        ).strip()
        self.event_icu_d_conclave_fee_inr: float = float(os.getenv("EVENT_ICU_D_CONCLAVE_FEE_INR", "3200"))
        self.event_icu_d_conclave_fee_student_inr: float = float(
            os.getenv("EVENT_ICU_D_CONCLAVE_FEE_STUDENT_INR", "2700")
        )
        self.event_icu_d_conclave_fee_clinician_inr: float = float(
            os.getenv("EVENT_ICU_D_CONCLAVE_FEE_CLINICIAN_INR", os.getenv("EVENT_ICU_D_CONCLAVE_FEE_INR", "3200"))
        )
        self.event_icu_d_conclave_gst_percent: float = float(
            os.getenv("EVENT_ICU_D_CONCLAVE_GST_PERCENT", "18")
        )
        self.event_icu_d_conclave_active: bool = os.getenv(
            "EVENT_ICU_D_CONCLAVE_ACTIVE", "true"
        ).lower() in ("1", "true", "yes")
        _promo = os.getenv("EVENT_ICU_D_CONCLAVE_PROMO_CODES", "CONCLAVE100").strip()
        self.event_icu_d_conclave_promo_codes: list[str] = [
            c.strip().upper() for c in _promo.split(",") if c.strip()
        ]
        self.event_icu_d_conclave_brochure_file: str = os.getenv(
            "EVENT_ICU_D_CONCLAVE_BROCHURE_FILE", ""
        ).strip()
        self.auto_create_event_tables: bool = os.getenv(
            "AUTO_CREATE_EVENT_TABLES", "true"
        ).lower() in ("1", "true", "yes")
        self.api_token_secret: str = os.getenv(
            "API_TOKEN_SECRET",
            "critical-care-classes-fastapi-secret",
        )
        self.api_token_ttl_hours: int = int(os.getenv("API_TOKEN_TTL_HOURS", "24"))
        # How long after JWT exp a refresh is still allowed (covers long mock exams).
        self.api_token_refresh_grace_hours: int = int(
            os.getenv("API_TOKEN_REFRESH_GRACE_HOURS", "12")
        )
        # Comma-separated browser origins allowed for cross-origin API calls (frontend host).
        from app.core.cors_harish import HARISH_REQUIRED_ORIGINS, merge_harish_cors_origins

        _cors = os.getenv("CORS_ORIGINS", "").strip()
        if _cors:
            raw = [o.strip().rstrip("/") for o in _cors.split(",") if o.strip()]
            self.cors_origins: list[str] = merge_harish_cors_origins(raw)
        else:
            self.cors_origins = merge_harish_cors_origins(
                [
                    *HARISH_REQUIRED_ORIGINS,
                    "https://krintixsample.site",
                    "https://data-eta-one.vercel.app",
                    "https://staging.dsuusrdh99pl9.amplifyapp.com",
                    "https://staging.d5w312h4wy6nw.amplifyapp.com",
                    "http://localhost:8080",
                    "http://127.0.0.1:8080",
                    "http://localhost:5173",
                    "http://127.0.0.1:5173",
                ]
            )
        self.payment_gateway_name: str = os.getenv("PAYMENT_GATEWAY_NAME", "razorpay")
        self.payment_key_id: str = os.getenv("PAYMENT_KEY_ID", "")
        self.payment_key_secret: str = os.getenv("PAYMENT_KEY_SECRET", "")
        self.payment_webhook_secret: str = os.getenv("PAYMENT_WEBHOOK_SECRET", "")
        # Create registration_payment_txn on startup if missing (legacy DBs from PHP only).
        self.auto_create_registration_txn_table: bool = os.getenv(
            "AUTO_CREATE_REGISTRATION_TXN_TABLE", "true"
        ).lower() in ("1", "true", "yes")
        self.smtp_host: str = os.getenv("SMTP_HOST", "")
        self.smtp_port: int = int(os.getenv("SMTP_PORT", "587"))
        self.smtp_username: str = os.getenv("SMTP_USERNAME", "")
        self.smtp_password: str = os.getenv("SMTP_PASSWORD", "")
        self.smtp_from: str = os.getenv("SMTP_FROM", self.smtp_username)
        # Comma-separated addresses (matches PHP CC_EMAIL / BCC_EMAIL for thank-you and bulk mail).
        self.smtp_cc: str = os.getenv("SMTP_CC", "").strip()
        self.smtp_bcc: str = os.getenv("SMTP_BCC", "").strip()
        self.smtp_reply_to: str = os.getenv("SMTP_REPLY_TO", "").strip()
        # Used in legacy PHP email views (<?=APP_NAME?>, plain thank-you body).
        self.email_app_name: str = os.getenv("EMAIL_APP_NAME", "Online Master Classes").strip()
        # Base URL for <?=resources_url()?> in copied PHP templates (logo, etc.). No trailing slash.
        _asset = os.getenv("EMAIL_ASSET_BASE_URL", "").strip().rstrip("/")
        self.email_asset_base_url: str = _asset or "https://harishcriticalcareclasses.com"
        _logo = os.getenv("EMAIL_LOGO_URL", "").strip()
        self.email_logo_url: str = _logo or f"{self.email_asset_base_url}/hero/logo.png"
        # Root folder containing PHP views: application/views/email_template (override if repo layout differs).
        _default_tpl = Path(__file__).resolve().parents[4] / "application" / "views" / "email_template"
        self.email_template_php_root: str = os.getenv(
            "EMAIL_TEMPLATE_PHP_ROOT", str(_default_tpl)
        ).strip()
        # Legacy PHP static uploads (old rows only). Do not default to marketing site — new docs use API_PUBLIC_BASE_URL.
        _legacy = os.getenv("LEGACY_UPLOAD_BASE_URL", "").strip().rstrip("/")
        self.legacy_upload_base_url: str = _legacy
        # FastAPI host where /upload/user/document_file/ and admin API run (e.g. https://krintixsample.site).
        _api_public = os.getenv("API_PUBLIC_BASE_URL", "").strip().rstrip("/")
        self.api_public_base_url: str = _api_public or "http://127.0.0.1:8000"
        # S3 user documents (registration uploads). Prefer AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY in .env (never commit).
        self.aws_access_key_id: str = os.getenv("AWS_ACCESS_KEY_ID", "").strip()
        self.aws_secret_access_key: str = os.getenv("AWS_SECRET_ACCESS_KEY", "").strip()
        self.s3_bucket_name: str = os.getenv("S3_BUCKET_NAME", "").strip()
        self.s3_region: str = (
            os.getenv("AWS_REGION", os.getenv("S3_REGION", "ap-south-1")).strip() or "ap-south-1"
        )
        self.s3_user_prefix: str = (os.getenv("S3_USER_PREFIX", "user").strip().strip("/") or "user")
        self.s3_presign_expires_seconds: int = int(os.getenv("S3_PRESIGN_EXPIRES_SEC", "86400"))
        # If "public-read", objects are world-readable and upload returns an https URL to store in DB; leave empty for private + presigned admin links.
        self.s3_object_acl: str = os.getenv("S3_OBJECT_ACL", "").strip()
        # Meta WhatsApp Cloud API (server-side only).
        self.whatsapp_api_key: str = os.getenv("WHATSAPP_API_KEY", "").strip()
        self.whatsapp_phone_number_id: str = os.getenv("WHATSAPP_PHONE_NUMBER_ID", "").strip()
        self.whatsapp_api_base: str = os.getenv(
            "WHATSAPP_API_BASE",
            "https://graph.facebook.com/v20.0",
        ).strip().rstrip("/")
        self.whatsapp_batch_size: int = max(1, int(os.getenv("WHATSAPP_BATCH_SIZE", "25")))
        self.whatsapp_send_delay_ms: int = max(0, int(os.getenv("WHATSAPP_SEND_DELAY_MS", "100")))
        self.whatsapp_send_max_retries: int = max(0, int(os.getenv("WHATSAPP_SEND_MAX_RETRIES", "1")))
        self.whatsapp_send_timeout_sec: int = max(1, int(os.getenv("WHATSAPP_SEND_TIMEOUT_SEC", "15")))
        self.whatsapp_default_template_name: str = os.getenv("WHATSAPP_DEFAULT_TEMPLATE_NAME", "").strip()
        self.whatsapp_default_template_language: str = os.getenv(
            "WHATSAPP_DEFAULT_TEMPLATE_LANGUAGE", "en"
        ).strip() or "en"
        # Approved Meta template with {{1}} (or more) for admin-composed custom body text.
        self.whatsapp_custom_message_template_name: str = os.getenv(
            "WHATSAPP_CUSTOM_MESSAGE_TEMPLATE", ""
        ).strip()
        self.whatsapp_custom_message_template_language: str = os.getenv(
            "WHATSAPP_CUSTOM_MESSAGE_TEMPLATE_LANGUAGE",
            os.getenv("WHATSAPP_DEFAULT_TEMPLATE_LANGUAGE", "en"),
        ).strip() or "en"
        # Meta webhook (GET verify + POST inbound). Never commit real values.
        self.whatsapp_verify_token: str = os.getenv("WHATSAPP_VERIFY_TOKEN", "").strip()
        self.whatsapp_app_secret: str = os.getenv("WHATSAPP_APP_SECRET", "").strip()
        self.auto_create_whatsapp_webhook_table: bool = os.getenv(
            "AUTO_CREATE_WHATSAPP_WEBHOOK_TABLE", "true"
        ).lower() in ("1", "true", "yes")
        # WapBlaster vendor API (www.wapblaster.com/api) — server-side only.
        self.wapblaster_access_token: str = os.getenv("WAPBLASTER_ACCESS_TOKEN", "").strip()
        self.wapblaster_vendor_uid: str = os.getenv("WAPBLASTER_VENDOR_UID", "").strip()
        self.wapblaster_api_base: str = (
            os.getenv("WAPBLASTER_API_BASE", "https://www.wapblaster.com/api").strip().rstrip("/")
        )
        self.wapblaster_default_template_name: str = os.getenv(
            "WAPBLASTER_DEFAULT_TEMPLATE_NAME", "newone"
        ).strip() or "newone"
        self.wapblaster_default_template_language: str = os.getenv(
            "WAPBLASTER_DEFAULT_TEMPLATE_LANGUAGE", "en_US"
        ).strip() or "en_US"
        self.auto_create_wapblaster_contact_cache_table: bool = os.getenv(
            "AUTO_CREATE_WAPBLASTER_CONTACT_CACHE_TABLE", "true"
        ).lower() in ("1", "true", "yes")
        self.auto_create_whatsapp_contact_list_tables: bool = os.getenv(
            "AUTO_CREATE_WHATSAPP_CONTACT_LIST_TABLES", "true"
        ).lower() in ("1", "true", "yes")
        self.whatsapp_contact_upload_max_rows: int = max(
            1, int(os.getenv("WHATSAPP_CONTACT_UPLOAD_MAX_ROWS", "5000"))
        )
        # EC2/disk: keep false. Lambda/ephemeral disk: set true when Cloudinary is configured.
        self.whatsapp_header_use_cloudinary: bool = os.getenv(
            "WHATSAPP_HEADER_USE_CLOUDINARY", "false"
        ).lower() in ("1", "true", "yes")
        # Optional: public host for /upload/whatsapp/ when it differs from API_PUBLIC_BASE_URL (e.g. new.* admin vs api.*).
        self.whatsapp_media_public_base_url: str = os.getenv(
            "WHATSAPP_MEDIA_PUBLIC_BASE_URL", ""
        ).strip().rstrip("/")
        self.whatsapp_header_cloudinary_folder: str = (
            os.getenv("WHATSAPP_HEADER_CLOUDINARY_FOLDER", "whatsapp-headers").strip().strip("/")
            or "whatsapp-headers"
        )
        self.zeptomail_webhook_auth_key: str = os.getenv("ZEPTOMAIL_WEBHOOK_AUTH_KEY", "").strip()
        self.zeptomail_webhook_authorization_header: str = (
            os.getenv("ZEPTOMAIL_WEBHOOK_AUTHORIZATION_HEADER", "Authorization").strip() or "Authorization"
        )
        self.zeptomail_webhook_authorization_value: str = os.getenv(
            "ZEPTOMAIL_WEBHOOK_AUTHORIZATION_VALUE", ""
        ).strip()
        self.zeptomail_webhook_max_skew_sec: int = max(
            60, int(os.getenv("ZEPTOMAIL_WEBHOOK_MAX_SKEW_SEC", "900"))
        )
        self.mail_soft_bounce_suppress_after: int = max(
            1, int(os.getenv("MAIL_SOFT_BOUNCE_SUPPRESS_AFTER", "3"))
        )
        self.mail_dns_timeout_sec: float = max(0.5, float(os.getenv("MAIL_DNS_TIMEOUT_SEC", "2")))
        self.redis_enabled: bool = os.getenv("REDIS_ENABLED", "false").lower() in (
            "1",
            "true",
            "yes",
        )
        self.redis_url: str = os.getenv("REDIS_URL", "redis://127.0.0.1:6379/0").strip()
        self.redis_tls: bool = os.getenv("REDIS_TLS", "").lower() in ("1", "true", "yes")
        self.redis_socket_timeout_sec: int = max(
            1, int(os.getenv("REDIS_SOCKET_TIMEOUT_SEC", "2"))
        )
        self.cache_default_ttl_sec: int = max(1, int(os.getenv("CACHE_DEFAULT_TTL_SEC", "60")))
        self.rate_limit_login_per_min: int = max(
            1, int(os.getenv("RATE_LIMIT_LOGIN_PER_MIN", "10"))
        )
        self.rate_limit_otp_per_hour: int = max(
            1, int(os.getenv("RATE_LIMIT_OTP_PER_HOUR", "5"))
        )
        self.rate_limit_otp_verify_per_min: int = max(
            1, int(os.getenv("RATE_LIMIT_OTP_VERIFY_PER_MIN", "20"))
        )

    @property
    def sqlalchemy_database_uri(self) -> str:
        user = self.db_user
        # URL‑encode the password so '@' and other symbols are safe in the URL
        password = quote_plus(self.db_password)
        host = self.db_host
        port = self.db_port
        name = self.db_name
        return f"mysql+pymysql://{user}:{password}@{host}:{port}/{name}"


@lru_cache
def get_settings() -> Settings:
    return Settings()