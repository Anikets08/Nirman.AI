# 04 · Detailed Implementation Plan

This plan is **backbone-first**. Before any agents or fancy UI, we build the spine: a user uploads a drawing PDF, the backend **processes it into something the LLM understands**, and everything is **persisted in SQLite** so it survives across sessions. Every later feature hangs off this spine.

---

## Architecture at a glance

```
┌──────────────┐   upload    ┌───────────────────────────────┐
│  React (Vite)│ ──────────► │  FastAPI backend (uv, py3.12) │
│  PDF canvas  │             │                               │
│  element pick │  ask + ctx  │  Ingestion:  PyMuPDF render   │
│  agent sidebar│ ──────────► │  Understanding: Gemini pass   │
└──────────────┘   /analyze  │  Pipeline:  A1..A5 (genai)    │
        ▲                     │  Persistence:  SQLite         │
        │  SSE handoffs       │  Sheets:  gspread             │
        └─────────────────────┴───────────────────────────────┘
                                          │
                                          ▼
                                   ┌────────────┐
                                   │  SQLite DB │  projects, sheets,
                                   │ construct. │  messages, comments,
                                   │    db      │  boq_runs, boq_lines
                                   └────────────┘
```

---

## PHASE 0 — The backbone (build this first)

Goal: **upload a PDF → process it → persist it → get it back after a restart.** No agents yet. When Phase 0 is done we have a real, resumable project store.

### 0.1 Project + SQLite bootstrap

```bash
uv init construct-ai --python 3.12
cd construct-ai
uv add "google-genai>=1.0" fastapi "uvicorn[standard]" pymupdf gspread pydantic python-dotenv
```

Directory layout:

```
construct-ai/
├── app/
│   ├── main.py          # FastAPI app + routes
│   ├── db.py            # SQLite connection + schema + helpers
│   ├── ingest.py        # PDF → sheets → understanding pass
│   ├── models.py        # Pydantic schemas
│   ├── pipeline.py      # A1..A5 (Phase 2+)
│   └── sheets.py        # gspread writer (Phase 3)
├── storage/             # uploaded PDFs + rendered page PNGs
├── construct.db         # SQLite file
└── pyproject.toml
```

### 0.2 SQLite schema (`app/db.py`)

One local file, created on startup if absent. Tables:

```sql
-- a user's workspace (no real auth; a user_id string is enough)
CREATE TABLE IF NOT EXISTS projects (
  id            TEXT PRIMARY KEY,      -- uuid
  user_id       TEXT NOT NULL,         -- e.g. device/session id
  name          TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

-- one uploaded PDF
CREATE TABLE IF NOT EXISTS documents (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id),
  filename      TEXT NOT NULL,
  path          TEXT NOT NULL,         -- storage/<id>.pdf
  page_count    INTEGER NOT NULL,
  status        TEXT NOT NULL,         -- uploaded | processing | ready | error
  created_at    TEXT NOT NULL
);

-- one page/sheet of a drawing, with its understanding-pass metadata
CREATE TABLE IF NOT EXISTS sheets (
  id            TEXT PRIMARY KEY,
  document_id   TEXT NOT NULL REFERENCES documents(id),
  page_index    INTEGER NOT NULL,      -- 0-based
  image_path    TEXT NOT NULL,         -- rendered PNG for the canvas
  width_pt      REAL, height_pt REAL,  -- PDF point dimensions
  -- understanding pass (JSON string):
  drawing_no    TEXT, title TEXT, revision TEXT, scale TEXT,
  discipline    TEXT,                  -- GAD | RCC | LAYOUT | ...
  summary       TEXT,                  -- 1-2 line human summary
  notes_json    TEXT,                  -- extracted notes / legend
  created_at    TEXT NOT NULL
);

-- conversation: every question anchored to a region of a sheet
CREATE TABLE IF NOT EXISTS messages (
  id            TEXT PRIMARY KEY,
  sheet_id      TEXT NOT NULL REFERENCES sheets(id),
  role          TEXT NOT NULL,         -- user | assistant
  region_json   TEXT,                  -- {x,y,w,h} in PDF points (null = whole sheet)
  content       TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

-- pinned collaborative comments
CREATE TABLE IF NOT EXISTS comments (
  id            TEXT PRIMARY KEY,
  sheet_id      TEXT NOT NULL REFERENCES sheets(id),
  x REAL, y REAL,                      -- PDF-point coordinates
  author        TEXT NOT NULL,
  body          TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

-- a BOQ estimation run and its line items (Phase 2+)
CREATE TABLE IF NOT EXISTS boq_runs (
  id            TEXT PRIMARY KEY,
  sheet_id      TEXT NOT NULL REFERENCES sheets(id),
  region_json   TEXT,
  status        TEXT NOT NULL,         -- running | done | error
  total_inr     REAL, buffered_total_inr REAL,
  sheet_url     TEXT,                  -- Google Sheet link
  created_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS boq_lines (
  id            TEXT PRIMARY KEY,
  run_id        TEXT NOT NULL REFERENCES boq_runs(id),
  item TEXT, spec TEXT, unit TEXT,
  quantity REAL, rate_inr REAL, amount_inr REAL,
  risk_buffer_pct REAL, buffered_amount_inr REAL,
  source TEXT
);
```

> Why SQLite: zero-config, single file, survives restarts, trivially inspectable, no server. Perfect for a local "cross-session store."

### 0.3 Upload endpoint (`POST /projects/{id}/documents`)

1. Save the uploaded PDF to `storage/<doc_id>.pdf`.
2. Insert a `documents` row with `status = 'processing'`.
3. Kick off ingestion (0.4) — inline for simplicity (a small PDF is a few seconds), or as a FastAPI `BackgroundTask`.
4. Return `{document_id, status}`; frontend polls `GET /documents/{id}` until `ready`.

### 0.4 Ingestion — render + understand (`app/ingest.py`)

This is the "make sure the LLM understands the drawing" step.

```python
import fitz  # PyMuPDF
from google import genai
from .models import SheetUnderstanding

client = genai.Client()
FLASH = "gemini-3.5-flash"

def render_pages(pdf_path: str, out_dir: str) -> list[dict]:
    doc = fitz.open(pdf_path)
    pages = []
    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=150)            # canvas-quality PNG
        img_path = f"{out_dir}/p{i}.png"
        pix.save(img_path)
        r = page.rect
        pages.append({"page_index": i, "image_path": img_path,
                      "width_pt": r.width, "height_pt": r.height})
    return pages

async def understand_sheet(image_path: str) -> SheetUnderstanding:
    with open(image_path, "rb") as f:
        img = genai.types.Part.from_bytes(data=f.read(), mime_type="image/png")
    r = await client.aio.models.generate_content(
        model=FLASH,
        contents=[img, UNDERSTAND_PROMPT],   # "This is a construction drawing sheet.
                                             #  Read the title block. Return drawing_no,
                                             #  title, revision, scale, discipline,
                                             #  a 1-line summary, and key notes."
        config=genai.types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=SheetUnderstanding),
    )
    return SheetUnderstanding.model_validate_json(r.text)
```

Ingestion flow per document:
1. `render_pages()` → PNG per sheet + point dimensions.
2. For each page, `understand_sheet()` → title-block metadata + summary (these drawings literally have DWG TITLE / DWG NO / REV / SCALE blocks — easy, high-value extraction).
3. Insert a `sheets` row per page with image path + understanding JSON.
4. Set `documents.status = 'ready'`.

**Result of Phase 0:** upload a PDF, and on reload you get back the project, every sheet rendered on the canvas, and each sheet already labelled ("GAD of Minor Bridge at Ch. 22+820, Rev R2, scale as-shown"). The spine is alive.

### 0.5 Read-back endpoints
- `GET /projects/{id}` → project + documents + sheets (with understanding metadata + image URLs).
- `GET /sheets/{id}/messages`, `GET /sheets/{id}/comments` → restore conversation + pins.
- Static serving of `storage/` PNGs for the canvas.

### 0.6 Minimal frontend to prove the spine
- Upload control → shows processing → renders sheets on the pan/zoom canvas.
- Sidebar lists sheets by their extracted title/revision.
- (No agents yet.) This is the demo-safe foundation everything else builds on.

**✅ Phase 0 exit criteria:** restart the backend, reopen the app, and the uploaded drawing + its sheet index are still there.

---

## PHASE 1 — Element-anchored Q&A

We already extract a structured **element index** per sheet at ingest (footings, walls, columns,
rebar schedules, notes — each with a `bbox`, `kind`, `label`, `description`, and schedule `data`).
Phase 1 makes those elements *interrogable* instead of asking the user to draw boxes:

1. **Select an element** in the sheet's index → it **highlights on the canvas** via its stored
   `bbox` (no new vision pass, the geometry is already persisted).
2. A **"Ask AI"** affordance opens a chat **scoped to that element** — e.g. *"how much steel does
   this use,"* *"what's the concrete volume,"* *"what grade is this,"* *"explain this detail."*
3. The answer is grounded in the element **plus the whole sheet's context** — the sheet's stored
   understanding (title block, notes, materials/grades) and its other elements — so cross-references
   ("as per General Note 4", "same as F1") resolve without re-reading the PDF.

- `POST /api/elements/{id}/ask` with `{question}` → one `gemini-3.5-flash` call. The prompt is
  assembled **from persisted data** (element record + sheet understanding + every other element on
  the sheet + a hi-res crop of the element's `bbox` when vision helps) → persist both `messages`
  rows (user + assistant), anchored to the element via `messages.element_id`.
  `GET /api/elements/{id}/messages` restores the thread on reload. (`app/qna.py`.)
- **Why this beats region-select:** the expensive understanding is done once at ingest; a question is
  a cheap, well-grounded single call. This is the payoff for the indexing work in Phase 0 — the user
  can "come back any time and ask" without the LLM re-processing the drawing.

---

## PHASE 2 — The 5-agent estimation pipeline

- `app/pipeline.py`: A1 Drawing Reader → A2 Quantity Surveyor (code exec) → A3 Rate Analyst (Search) → A4 Bid Risk Analyzer → A5 Sheets Writer.
- `POST /sheets/{id}/estimate` returns a **Server-Sent Events** stream — one event per agent start/finish with its JSON payload → drives the "visible handoff" sidebar.
- Persist a `boq_runs` row + `boq_lines`; JSON contracts between agents (see `models.py` — Extraction → TakeoffResult → RatedBOQ → RiskedBOQ).
- Remember: A2 & A3 are **two calls each** (tool call → schema-coerce call).

---

## PHASE 3 — Google Sheets delivery

- `app/sheets.py` with **gspread + service account** (pre-created sheet, shared with the SA email as Editor — zero OAuth).
- A5 writes header + line rows + TOTAL, stores the sheet URL on the `boq_runs` row.
- Demo: the sheet tab is already open; judges watch rows appear live.

---

---

## Build timeline (3 people, 6.5 h)

| Time | FE | BE | Integration / Prompts |
|------|----|----|----|
| 0.0–0.5 | Vite scaffold | **Phase 0.1–0.2**: uv init, SQLite schema | verify Gemini key + service-account sheet write |
| 0.5–2.0 | canvas render + pan/zoom | **Phase 0.3–0.5**: upload + ingest + read-back | iterate the *understanding* + A1 prompts on real crops |
| 2.0–3.5 | element select + highlight + agent sidebar | **Phase 2**: A1–A3 over SSE | golden PDF locked; hand-verify a concrete volume |
| 3.5–4.5 | wire estimate flow | **Phase 2–3**: A4, A5, Sheets | end-to-end run writes live sheet |
| — | | | **✅ Hour 4.5 = demo-safe MVP.** Record backup video; cache agent JSON behind `?demo=1` |
| 4.5–5.5 | element Q&A polish, ₹ totals | hardening | Antigravity garnish (optional, if ahead) |
| 5.5–6.5 | two full rehearsals · freeze at 6.0 · rehearse the 90-sec pitch | | |

---

## Risk register

| # | Risk | Mitigation |
|---|------|-----------|
| 1 | A1 misreads dimensions on dense sheets | high-res client crop (scale ~6); rehearse on golden-PDF regions; surface a `confidence` field as amber flags; A2 exposes its formula (`calc_note`) so bad inputs are traceable |
| 2 | Flaky/rate-limited API keys | backup AI Studio key; ~9 calls/run is fine; retry-with-backoff; `?demo=1` cached mode |
| 3 | Search grounding returns junk rates | anchored prompts ("₹/cum RCC M30 Bangalore 2026"); code-side sanity clamps; hardcoded "indicative" fallback table |
| 4 | OAuth / Sheets friction live | service account + pre-shared sheet; verified in first 30 min; tab pre-opened |
| 5 | Orchestration framework time-sink | ADK rejected; plain asyncio; stubs let FE/BE integrate from hour 1; Antigravity strictly post-MVP |

---

## Immediate next step

Scaffold **Phase 0**: `uv init`, `app/db.py` (schema above), `app/models.py` (Pydantic), `app/ingest.py` (render + understanding pass), and the upload + read-back routes in `app/main.py`. That gives us the resumable spine to build every feature on.
