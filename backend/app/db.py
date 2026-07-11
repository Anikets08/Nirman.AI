"""SQLite persistence — one local file, created on startup if absent.

Design notes:
  * A connection is opened per operation (contextmanager `connect`). For a single-user
    hackathon that is simplest and thread-safe across FastAPI background tasks.
  * The full schema (incl. later-phase tables) is created up front so it never migrates.
  * `sheets` carries the sheet-level understanding; `sheet_elements` is the spatial index
    (one row per titled view/block); `documents.digest_json` is the doc-level digest.
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator, Optional

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  filename    TEXT NOT NULL,
  path        TEXT NOT NULL,
  page_count  INTEGER NOT NULL,
  status      TEXT NOT NULL,          -- uploaded | processing | ready | error
  error       TEXT,
  digest_json TEXT,                   -- doc-level digest (TOC, xref, merged material spec)
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sheets (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id),
  page_index  INTEGER NOT NULL,
  image_path  TEXT NOT NULL,
  width_pt    REAL,
  height_pt   REAL,
  drawing_no  TEXT,
  title       TEXT,
  revision    TEXT,
  sheet_no    TEXT,
  scale       TEXT,
  discipline  TEXT,
  summary     TEXT,
  notes_json  TEXT,
  material_json TEXT,
  understood  INTEGER NOT NULL DEFAULT 0,   -- 1 once the vision pass has run
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sheet_elements (
  id          TEXT PRIMARY KEY,
  sheet_id    TEXT NOT NULL REFERENCES sheets(id),
  kind        TEXT,
  label       TEXT,
  scale       TEXT,
  bbox_json   TEXT,                    -- [x0,y0,x1,y1] in PDF points (top-left origin)
  description TEXT,
  data_json   TEXT,                    -- transcribed rows for schedules/tables
  confidence  REAL,
  created_at  TEXT NOT NULL
);

-- later phases; created now so the schema is stable
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  sheet_id    TEXT NOT NULL REFERENCES sheets(id),
  role        TEXT NOT NULL,
  region_json TEXT,
  content     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY,
  sheet_id    TEXT NOT NULL REFERENCES sheets(id),
  x REAL, y REAL,
  author      TEXT NOT NULL,
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS boq_runs (
  id          TEXT PRIMARY KEY,
  sheet_id    TEXT NOT NULL REFERENCES sheets(id),
  region_json TEXT,
  status      TEXT NOT NULL,
  total_inr   REAL, buffered_total_inr REAL,
  sheet_url   TEXT,
  created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS boq_lines (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES boq_runs(id),
  item TEXT, spec TEXT, unit TEXT,
  quantity REAL, rate_inr REAL, amount_inr REAL,
  risk_buffer_pct REAL, buffered_amount_inr REAL,
  source TEXT
);

-- Structure Mapper output: the project's element index (fused across sheets)
CREATE TABLE IF NOT EXISTS assemblies (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL REFERENCES documents(id),
  name         TEXT NOT NULL,
  category     TEXT,
  grade        TEXT,
  count        INTEGER,
  dims_json    TEXT,
  missing_json TEXT,
  status       TEXT,               -- ready | missing_dims | out_of_scope
  reason       TEXT,               -- WHY that status (esp. for out_of_scope / missing_dims)
  note         TEXT,
  confidence   REAL,
  created_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assembly_sources (
  id           TEXT PRIMARY KEY,
  assembly_id  TEXT NOT NULL REFERENCES assemblies(id),
  sheet_id     TEXT REFERENCES sheets(id),
  page_index   INTEGER,
  view_label   TEXT,
  provides     TEXT
);
"""

# Idempotent column adds for stores created before these columns existed.
MIGRATIONS = [
    "ALTER TABLE sheets ADD COLUMN role TEXT",
    "ALTER TABLE documents ADD COLUMN params_json TEXT",
    "ALTER TABLE projects ADD COLUMN sheet_url TEXT",
    "ALTER TABLE projects ADD COLUMN sheet_id TEXT",
    "ALTER TABLE assemblies ADD COLUMN reason TEXT",
    "ALTER TABLE messages ADD COLUMN element_id TEXT",  # Phase 1: element-anchored Q&A
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        for stmt in MIGRATIONS:
            try:
                conn.execute(stmt)
            except sqlite3.OperationalError:
                pass  # column already exists


# --- projects ---------------------------------------------------------------
def get_or_create_default_project(user_id: str, name: str) -> sqlite3.Row:
    with connect() as conn:
        row = conn.execute(
            "SELECT * FROM projects WHERE user_id = ? ORDER BY created_at LIMIT 1", (user_id,)
        ).fetchone()
        if row:
            return row
        pid = new_id()
        conn.execute(
            "INSERT INTO projects (id, user_id, name, created_at) VALUES (?,?,?,?)",
            (pid, user_id, name, now_iso()),
        )
        return conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()


def get_project(project_id: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()


def set_project_sheet(project_id: str, sheet_url: str, sheet_id: str) -> None:
    with connect() as conn:
        conn.execute("UPDATE projects SET sheet_url = ?, sheet_id = ? WHERE id = ?",
                     (sheet_url, sheet_id, project_id))


# --- documents --------------------------------------------------------------
def create_document(project_id: str, filename: str, path: str, page_count: int,
                    doc_id: Optional[str] = None) -> str:
    doc_id = doc_id or new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO documents (id, project_id, filename, path, page_count, status, created_at)"
            " VALUES (?,?,?,?,?,?,?)",
            (doc_id, project_id, filename, path, page_count, "processing", now_iso()),
        )
    return doc_id


def set_document_status(doc_id: str, status: str, error: Optional[str] = None) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE documents SET status = ?, error = ? WHERE id = ?", (status, error, doc_id)
        )


def set_document_digest(doc_id: str, digest: dict[str, Any]) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE documents SET digest_json = ? WHERE id = ?", (json.dumps(digest), doc_id)
        )


def get_document(doc_id: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()


# --- sheets -----------------------------------------------------------------
def create_sheet(document_id: str, page_index: int, image_path: str,
                 width_pt: float, height_pt: float) -> str:
    sid = new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO sheets (id, document_id, page_index, image_path, width_pt, height_pt,"
            " created_at) VALUES (?,?,?,?,?,?,?)",
            (sid, document_id, page_index, image_path, width_pt, height_pt, now_iso()),
        )
    return sid


def update_sheet_understanding(sheet_id: str, u: dict[str, Any]) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE sheets SET drawing_no=?, title=?, revision=?, sheet_no=?, scale=?,"
            " discipline=?, summary=?, notes_json=?, material_json=?, understood=1 WHERE id=?",
            (
                u.get("drawing_no"), u.get("title"), u.get("revision"), u.get("sheet_no"),
                u.get("scale"), u.get("discipline"), u.get("summary"),
                json.dumps(u.get("notes", [])), json.dumps(u.get("material_spec", {})),
                sheet_id,
            ),
        )


def add_element(sheet_id: str, kind: str, label: str, scale: Optional[str],
                bbox: Optional[list[float]], description: Optional[str],
                data: Optional[Any] = None, confidence: Optional[float] = None) -> str:
    eid = new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO sheet_elements (id, sheet_id, kind, label, scale, bbox_json,"
            " description, data_json, confidence, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (
                eid, sheet_id, kind, label, scale,
                json.dumps(bbox) if bbox is not None else None,
                description,
                json.dumps(data) if data is not None else None,
                confidence, now_iso(),
            ),
        )
    return eid


# --- read-back --------------------------------------------------------------
def load_project_full(project_id: str) -> dict[str, Any]:
    """Whole workspace in one shot: project → documents → sheets → elements."""
    with connect() as conn:
        proj = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not proj:
            return {}
        docs = conn.execute(
            "SELECT * FROM documents WHERE project_id = ? ORDER BY created_at", (project_id,)
        ).fetchall()
        out_docs = []
        for d in docs:
            sheets = conn.execute(
                "SELECT * FROM sheets WHERE document_id = ? ORDER BY page_index", (d["id"],)
            ).fetchall()
            out_sheets = []
            for s in sheets:
                els = conn.execute(
                    "SELECT * FROM sheet_elements WHERE sheet_id = ? ORDER BY created_at", (s["id"],)
                ).fetchall()
                out_sheets.append({"sheet": s, "elements": els})
            out_docs.append({"document": d, "sheets": out_sheets})
        return {"project": proj, "documents": out_docs}


# --- sheet lookups (for the estimate pipeline) ------------------------------
def get_sheet(sheet_id: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute("SELECT * FROM sheets WHERE id = ?", (sheet_id,)).fetchone()


def get_sheet_elements(sheet_id: str) -> list[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM sheet_elements WHERE sheet_id = ? ORDER BY created_at", (sheet_id,)
        ).fetchall()


def get_element(element_id: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM sheet_elements WHERE id = ?", (element_id,)
        ).fetchone()


# --- element-anchored Q&A (Phase 1) -----------------------------------------
def add_message(sheet_id: str, element_id: Optional[str], role: str, content: str) -> dict[str, str]:
    mid, ts = new_id(), now_iso()
    with connect() as conn:
        conn.execute(
            "INSERT INTO messages (id, sheet_id, element_id, role, content, created_at)"
            " VALUES (?,?,?,?,?,?)",
            (mid, sheet_id, element_id, role, content, ts),
        )
    return {"id": mid, "created_at": ts}


def get_element_messages(element_id: str) -> list[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM messages WHERE element_id = ? ORDER BY created_at", (element_id,)
        ).fetchall()


# --- BOQ runs / lines -------------------------------------------------------
def create_boq_run(sheet_id: str, region: Optional[Any]) -> str:
    run_id = new_id()
    with connect() as conn:
        conn.execute(
            "INSERT INTO boq_runs (id, sheet_id, region_json, status, created_at)"
            " VALUES (?,?,?,?,?)",
            (run_id, sheet_id, json.dumps(region) if region is not None else None,
             "running", now_iso()),
        )
    return run_id


def finish_boq_run(run_id: str, status: str, total_inr: Optional[float] = None,
                   buffered_total_inr: Optional[float] = None,
                   sheet_url: Optional[str] = None) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE boq_runs SET status=?, total_inr=?, buffered_total_inr=?, sheet_url=?"
            " WHERE id=?",
            (status, total_inr, buffered_total_inr, sheet_url, run_id),
        )


def add_boq_line(run_id: str, line: dict[str, Any]) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO boq_lines (id, run_id, item, spec, unit, quantity, rate_inr,"
            " amount_inr, risk_buffer_pct, buffered_amount_inr, source)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (
                new_id(), run_id, line.get("item"), line.get("spec"), line.get("unit"),
                line.get("quantity"), line.get("rate_inr"), line.get("amount_inr"),
                line.get("risk_buffer_pct"), line.get("buffered_amount_inr"), line.get("source"),
            ),
        )


def get_boq_run(run_id: str) -> Optional[dict[str, Any]]:
    with connect() as conn:
        run = conn.execute("SELECT * FROM boq_runs WHERE id = ?", (run_id,)).fetchone()
        if not run:
            return None
        lines = conn.execute("SELECT * FROM boq_lines WHERE run_id = ?", (run_id,)).fetchall()
        return {"run": run, "lines": lines}


def get_latest_boq_run_for_document(document_id: str) -> Optional[dict[str, Any]]:
    """The most recent completed run for a document, so the UI can restore it on reload.
    Runs are anchored on a sheet, so we join back to the owning document."""
    with connect() as conn:
        run = conn.execute(
            "SELECT r.* FROM boq_runs r JOIN sheets s ON r.sheet_id = s.id "
            "WHERE s.document_id = ? AND r.status = 'done' "
            "ORDER BY r.created_at DESC LIMIT 1",
            (document_id,),
        ).fetchone()
        if not run:
            return None
        lines = conn.execute("SELECT * FROM boq_lines WHERE run_id = ?", (run["id"],)).fetchall()
        return {"run": run, "lines": lines}


# --- Structure Mapper persistence ------------------------------------------
def get_document_sheets(document_id: str) -> list[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM sheets WHERE document_id = ? ORDER BY page_index", (document_id,)
        ).fetchall()


def set_sheet_role(sheet_id: str, role: str) -> None:
    with connect() as conn:
        conn.execute("UPDATE sheets SET role = ? WHERE id = ?", (role, sheet_id))


def set_document_params(document_id: str, params: Any) -> None:
    with connect() as conn:
        conn.execute("UPDATE documents SET params_json = ? WHERE id = ?",
                     (json.dumps(params), document_id))


def replace_assemblies(document_id: str, assemblies: list[dict[str, Any]],
                       page_to_sheet: dict[int, str]) -> None:
    """Idempotent: clear any prior assemblies for this doc, then insert the fresh set."""
    with connect() as conn:
        old = conn.execute("SELECT id FROM assemblies WHERE document_id = ?",
                           (document_id,)).fetchall()
        if old:
            ids = [r["id"] for r in old]
            conn.executemany("DELETE FROM assembly_sources WHERE assembly_id = ?",
                             [(i,) for i in ids])
            conn.execute("DELETE FROM assemblies WHERE document_id = ?", (document_id,))
        for a in assemblies:
            aid = new_id()
            conn.execute(
                "INSERT INTO assemblies (id, document_id, name, category, grade, count,"
                " dims_json, missing_json, status, reason, note, confidence, created_at)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (aid, document_id, a.get("name"), a.get("category"), a.get("grade"),
                 a.get("count"), json.dumps(a.get("dimensions", [])),
                 json.dumps(a.get("missing_dims", [])), a.get("status"),
                 a.get("reason"), a.get("note"), a.get("confidence"), now_iso()),
            )
            for s in a.get("sources", []):
                conn.execute(
                    "INSERT INTO assembly_sources (id, assembly_id, sheet_id, page_index,"
                    " view_label, provides) VALUES (?,?,?,?,?,?)",
                    (new_id(), aid, page_to_sheet.get(s.get("page_index")),
                     s.get("page_index"), s.get("view_label"), s.get("provides")),
                )


def get_assemblies(document_id: str) -> list[dict[str, Any]]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM assemblies WHERE document_id = ? ORDER BY created_at", (document_id,)
        ).fetchall()
        out = []
        for a in rows:
            srcs = conn.execute(
                "SELECT * FROM assembly_sources WHERE assembly_id = ?", (a["id"],)
            ).fetchall()
            out.append({"assembly": a, "sources": srcs})
        return out
