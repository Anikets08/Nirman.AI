"""Ingestion: PDF -> rendered sheets -> understanding index -> persisted, resumable store.

Layers (each best-effort; the spine works with no Gemini key):
  1. render_and_extract  — PyMuPDF: page PNG + digitally-extractable text (deterministic).
  2. understand_sheet    — one Gemini vision pass: title block + element map (needs key).
  3. transcribe_schedule — hi-res crop of a Schedule of Reinforcement -> structured rows.
  4. build_digest        — merge per-sheet material specs into a doc-level digest (pure code).
"""
from __future__ import annotations

import asyncio
import traceback
from pathlib import Path
from typing import Any, Optional

import fitz  # PyMuPDF

from . import db
from .config import CROP_DPI, GEMINI_API_KEY, GEMINI_MODEL, LLM_ENABLED, RENDER_DPI, STORAGE_DIR
from .models import ReinforcementSchedule, SheetIndex

# Physically valid rebar values — used to sanity-flag OCR reads rather than trust them blindly.
_REBAR_DIA = {8, 10, 12, 16, 20, 25, 32, 40}
_REBAR_SPACING = {75, 100, 125, 150, 175, 200, 250, 300}


# ---------------------------------------------------------------------------
# 1. Deterministic render + text extraction (no LLM)
# ---------------------------------------------------------------------------
def render_and_extract(pdf_path: str, out_dir: Path) -> list[dict[str, Any]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    doc = fitz.open(pdf_path)
    pages: list[dict[str, Any]] = []
    for i, page in enumerate(doc):
        pix = page.get_pixmap(dpi=RENDER_DPI)
        img_path = out_dir / f"p{i}.png"
        pix.save(img_path)
        r = page.rect
        # words: (x0, y0, x1, y1, "word", block, line, wordno) — top-left origin, points.
        words = page.get_text("words")
        text_hint = _compact_text(words)
        pages.append({
            "page_index": i,
            "image_path": str(img_path),
            "width_pt": r.width,
            "height_pt": r.height,
            "text_hint": text_hint,
        })
    doc.close()
    return pages


def _compact_text(words: list) -> str:
    """Join extracted words into a compact hint. Partial by nature — CAD dimension text and
    schedule tables are often outlined vectors that don't extract; the vision pass covers those."""
    toks = [w[4] for w in words if w[4].strip()]
    return " ".join(toks)[:4000]


# ---------------------------------------------------------------------------
# Gemini client (lazy; only built when a key exists)
# ---------------------------------------------------------------------------
_client = None


def _get_client():
    global _client
    if _client is None:
        from google import genai
        _client = genai.Client(api_key=GEMINI_API_KEY)
    return _client


UNDERSTAND_PROMPT = """You are reading ONE sheet of an Indian construction tender drawing (bridge / RCC).

Return JSON matching the schema.

understanding:
- Read the TITLE BLOCK (usually bottom-right): drawing_no, title, revision, sheet_no, scale.
  The sheet-level `scale` is very often literally "AS SHOWN" — that is fine, record it verbatim.
- discipline: one of GAD, RCC, LAYOUT, MISC, or a short tag.
- summary: 1-2 lines on what this sheet contains.
- notes: the GENERAL NOTES block, item by item (concise).
- material_spec: when the notes give concrete grade per element, map grade -> [elements],
  e.g. {"M35": ["abutment","foundation"], "M40": ["crash barrier"], "M15": ["levelling course"]}.
  Include reinforcement grade / clear cover under keys like "rebar" / "cover" if stated.

elements: list EVERY titled view or block on the sheet. For each:
- kind: section | plan | detail | schedule | notes | legend | key_plan | other
- label: the printed title verbatim, e.g. "SECTION A-A", "FOUNDATION PLAN", "SCHEDULE OF REINFORCEMENT".
- scale: the PER-VIEW scale printed under the title, e.g. "1:75" (this differs per view; do NOT
  copy the sheet-level scale).
- bbox_norm: [x0, y0, x1, y1] as fractions 0..1 of the page (top-left origin), tightly around
  the whole view including its title. Best effort.
- description: 1 line.

A digitally-extracted (partial) text dump of this sheet is provided to help you locate titles;
trust the IMAGE for anything dimensional. Do not invent content you cannot see."""

SCHEDULE_PROMPT = """This image is a cropped SCHEDULE OF REINFORCEMENT table from a bridge drawing.
Transcribe EVERY row into the schema. For each bar:
- bar_mark: the mark, e.g. "a1", "d7", "s2".
- diameter_mm: the bar diameter (the number before the Ø / dia symbol).
- spacing_mm: the c/c spacing if given as "@ NNN c/c"; else null.
- count: the number of bars if given as "N Nos." / "N x M Nos."; else null.
- placement: "c/c", "nos", "both side", etc.
- segment_lengths_mm: the dimension numbers printed on the SHAPE sketch (for cut length). [] if none.
- raw: the row's text verbatim.
- confidence: 0..1, lower it if the shape/dims are unclear.
Do not invent rows or values you cannot read."""


async def understand_sheet(image_path: str, text_hint: str) -> SheetIndex:
    from google.genai import types
    with open(image_path, "rb") as f:
        img = types.Part.from_bytes(data=f.read(), mime_type="image/png")
    prompt = UNDERSTAND_PROMPT + f"\n\n--- extracted text (partial) ---\n{text_hint}"
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=[img, prompt],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=SheetIndex,
        ),
    )
    return SheetIndex.model_validate_json(resp.text)


def _crop_png(pdf_path: str, page_index: int, bbox_norm: list[float]) -> bytes:
    """Hi-res PNG of a normalized sub-rect of a page — legibility for schedule OCR."""
    doc = fitz.open(pdf_path)
    page = doc[page_index]
    r = page.rect
    x0, y0, x1, y1 = bbox_norm
    clip = fitz.Rect(x0 * r.width, y0 * r.height, x1 * r.width, y1 * r.height)
    pix = page.get_pixmap(dpi=CROP_DPI, clip=clip)
    data = pix.tobytes("png")
    doc.close()
    return data


async def transcribe_schedule(pdf_path: str, page_index: int,
                              bbox_norm: list[float]) -> ReinforcementSchedule:
    from google.genai import types
    png = _crop_png(pdf_path, page_index, bbox_norm)
    img = types.Part.from_bytes(data=png, mime_type="image/png")
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=[img, SCHEDULE_PROMPT],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=ReinforcementSchedule,
        ),
    )
    sched = ReinforcementSchedule.model_validate_json(resp.text)
    _clamp_rebar(sched)
    return sched


def _clamp_rebar(sched: ReinforcementSchedule) -> None:
    """Flag physically-impossible reads by lowering confidence (never silently rewrite)."""
    for row in sched.rows:
        if row.diameter_mm is not None and row.diameter_mm not in _REBAR_DIA:
            row.confidence = min(row.confidence, 0.4)
        if row.spacing_mm is not None and row.spacing_mm not in _REBAR_SPACING:
            row.confidence = min(row.confidence, 0.5)


# ---------------------------------------------------------------------------
# 4. Doc-level digest (pure code — no extra LLM call)
# ---------------------------------------------------------------------------
def build_digest(sheet_rows: list[dict[str, Any]]) -> dict[str, Any]:
    toc, merged_material = [], {}
    for s in sheet_rows:
        toc.append({
            "page_index": s.get("page_index"),
            "discipline": s.get("discipline"),
            "title": s.get("title"),
            "drawing_no": s.get("drawing_no"),
            "revision": s.get("revision"),
        })
        for grade, items in (s.get("material_spec") or {}).items():
            if isinstance(items, list):
                bucket = merged_material.setdefault(grade, [])
                for it in items:
                    if it not in bucket:
                        bucket.append(it)
            else:
                merged_material.setdefault(grade, items)
    return {"sheet_count": len(sheet_rows), "toc": toc, "material_spec": merged_material}


# ---------------------------------------------------------------------------
# Orchestrator
# ---------------------------------------------------------------------------
async def process_document(doc_id: str, pdf_path: str) -> None:
    """Render + persist the spine always; layer understanding on top when a key exists."""
    try:
        out_dir = STORAGE_DIR / doc_id
        pages = await asyncio.to_thread(render_and_extract, pdf_path, out_dir)

        sheet_ids: list[str] = []
        for p in pages:
            sid = db.create_sheet(doc_id, p["page_index"], p["image_path"],
                                  p["width_pt"], p["height_pt"])
            sheet_ids.append(sid)

        digest_rows: list[dict[str, Any]] = [
            {"page_index": p["page_index"]} for p in pages
        ]

        if LLM_ENABLED:
            # Understand all sheets concurrently (a handful of pages).
            results = await asyncio.gather(
                *(understand_sheet(p["image_path"], p["text_hint"]) for p in pages),
                return_exceptions=True,
            )
            for idx, (sid, p, res) in enumerate(zip(sheet_ids, pages, results)):
                if isinstance(res, Exception):
                    print(f"[ingest] understand failed p{p['page_index']}: {res}")
                    continue
                u = res.understanding.model_dump()
                # materials [{grade, applies_to}] -> {grade: applies_to} for storage/frontend
                u["material_spec"] = {m["grade"]: m["applies_to"] for m in u.pop("materials", [])}
                db.update_sheet_understanding(sid, u)
                digest_rows[idx] = {"page_index": p["page_index"], **u}

                for el in res.elements:
                    bbox_pts = _norm_to_points(el.bbox_norm, p["width_pt"], p["height_pt"])
                    data = None
                    conf = None
                    if el.kind == "schedule" and el.bbox_norm:
                        try:
                            sched = await transcribe_schedule(pdf_path, p["page_index"], el.bbox_norm)
                            data = sched.model_dump()["rows"]
                            conf = _avg_conf(sched)
                        except Exception as e:  # noqa: BLE001
                            print(f"[ingest] schedule transcription failed: {e}")
                    db.add_element(sid, el.kind, el.label, el.scale, bbox_pts,
                                   el.description, data, conf)

        db.set_document_digest(doc_id, build_digest(digest_rows))

        # Structure Mapper: fuse the per-sheet index into a project element index.
        if LLM_ENABLED:
            try:
                from . import structure  # lazy import to avoid an import cycle
                await structure.build_structure(doc_id)
            except Exception as e:  # noqa: BLE001
                print(f"[ingest] structure mapping failed: {e}")

        db.set_document_status(doc_id, "ready")
        print(f"[ingest] document {doc_id} ready ({len(pages)} sheets, llm={LLM_ENABLED})")
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        db.set_document_status(doc_id, "error", str(e))


def _norm_to_points(bbox_norm: Optional[list[float]], w: float, h: float) -> Optional[list[float]]:
    if not bbox_norm or len(bbox_norm) != 4:
        return None
    x0, y0, x1, y1 = bbox_norm
    return [x0 * w, y0 * h, x1 * w, y1 * h]


def _avg_conf(sched: ReinforcementSchedule) -> Optional[float]:
    if not sched.rows:
        return None
    return round(sum(r.confidence for r in sched.rows) / len(sched.rows), 3)
