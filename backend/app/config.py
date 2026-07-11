"""Central configuration. Loads .env once; everything else imports from here."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")

# --- storage ---
STORAGE_DIR = BACKEND_DIR / "storage"
STORAGE_DIR.mkdir(exist_ok=True)
DB_PATH = BACKEND_DIR / "construct.db"

# --- Gemini ---
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
# The hackathon model list names gemini-3.5-flash; keep it overridable so a wrong
# id is a one-line fix, not a code change.
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash").strip()

# When true, ingestion runs the vision understanding passes. When false (no key),
# ingestion still renders + persists the spine so the app is fully testable.
LLM_ENABLED = bool(GEMINI_API_KEY)

# --- rendering ---
RENDER_DPI = int(os.getenv("RENDER_DPI", "150"))       # canvas-quality page PNG
CROP_DPI = int(os.getenv("CROP_DPI", "300"))           # hi-res crop for schedule OCR

# --- Google Sheets delivery (A5) ---
# A service account has no Drive quota, so it can't CREATE files in a consumer account. Instead
# the USER creates a sheet, shares it with the SA email (shown in-app), and pastes the link; we
# store the id per-project in the DB and write a fresh TAB per run into it.
SA_PATH = BACKEND_DIR / "sa.json"
SHEETS_CREDS_READY = SA_PATH.exists()
# optional default sheet id (env); a per-project id pasted in the app takes precedence
GOOGLE_SHEET_ID = os.getenv("GOOGLE_SHEET_ID", "").strip()


def sa_client_email() -> Optional[str]:
    """The service-account email the user must share their sheet with (from sa.json)."""
    if not SA_PATH.exists():
        return None
    try:
        import json
        return json.loads(SA_PATH.read_text()).get("client_email")
    except Exception:  # noqa: BLE001
        return None

# --- default single-user workspace (no real auth for the hackathon) ---
DEFAULT_USER_ID = "local"
DEFAULT_PROJECT_NAME = "Nirman.AI"
