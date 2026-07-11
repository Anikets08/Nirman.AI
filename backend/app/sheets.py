"""A5 Sheets Writer — writes a BOQ into a live Google Sheet (Phase 3).

Auth: service account (backend/sa.json). A service account has no Drive quota, so it can't CREATE
files in a consumer account — instead we open ONE spreadsheet you own + shared with the SA
(GOOGLE_SHEET_ID) and add a FRESH TAB per run. Degrades gracefully: if creds/id are missing,
`write_boq` raises SheetsUnavailable and the caller persists the BOQ without a link.
"""
from __future__ import annotations

from typing import Any, Optional

import re

from .config import SA_PATH, SHEETS_CREDS_READY

SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive",
]


class SheetsUnavailable(RuntimeError):
    pass


def parse_sheet_id(url_or_id: str) -> Optional[str]:
    """Accept a full Sheets URL or a bare id; return the spreadsheet id."""
    s = (url_or_id or "").strip()
    if not s:
        return None
    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9-_]+)", s)
    if m:
        return m.group(1)
    # a bare id (no slashes/spaces)
    if re.fullmatch(r"[a-zA-Z0-9-_]{20,}", s):
        return s
    return None


_gc = None


def _client():
    global _gc
    if _gc is None:
        if not SHEETS_CREDS_READY:
            raise SheetsUnavailable("Sheets off — backend/sa.json is missing")
        import gspread
        from google.oauth2.service_account import Credentials
        creds = Credentials.from_service_account_file(str(SA_PATH), scopes=SCOPES)
        _gc = gspread.authorize(creds)
    return _gc


def _tab_name(title: str, existing: int) -> str:
    # sheet-tab titles must be unique and <=100 chars; suffix keeps re-runs from colliding
    base = title.replace("/", "-")[:80]
    return f"{base} #{existing}"


def write_boq(sheet_id: str, title: str, meta: dict[str, Any], lines: list[dict[str, Any]],
              total_inr: float, buffered_total_inr: float) -> str:
    """Add a fresh tab to the user's shared spreadsheet, fill the BOQ, deep-link to that tab."""
    gc = _client()
    sh = gc.open_by_key(sheet_id)
    ws = sh.add_worksheet(title=_tab_name(title, len(sh.worksheets())),
                          rows=len(lines) + 20, cols=10)

    rows: list[list[Any]] = [[title], []]
    for k, v in meta.items():
        rows.append([k, v])
    rows.append([])
    rows.append(["Item", "Spec", "Unit", "Qty", "Rate ₹", "Amount ₹", "Buffer %",
                 "Buffered ₹", "Source"])
    for l in lines:
        rows.append([
            l.get("item"), l.get("spec"), l.get("unit"), l.get("quantity"),
            l.get("rate_inr"), l.get("amount_inr"), l.get("risk_buffer_pct"),
            l.get("buffered_amount_inr"), l.get("source"),
        ])
    rows.append([])
    rows.append(["TOTAL", "", "", "", "", total_inr, "", buffered_total_inr, ""])

    ws.update(rows, value_input_option="USER_ENTERED")
    return f"{sh.url}#gid={ws.id}"


def try_write_boq(sheet_id: Optional[str], title: str, meta: dict[str, Any],
                  lines: list[dict[str, Any]], total_inr: float,
                  buffered_total_inr: float) -> Optional[str]:
    """URL on success, None if Sheets is unavailable/unconfigured (never raises)."""
    if not sheet_id:
        return None
    try:
        return write_boq(sheet_id, title, meta, lines, total_inr, buffered_total_inr)
    except SheetsUnavailable:
        return None
    except Exception as e:  # noqa: BLE001
        print(f"[sheets] write failed: {e}")
        return None
