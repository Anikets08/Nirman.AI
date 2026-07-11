"""Element-anchored Q&A (Phase 1).

The user selects one element on a sheet and chats about it. The answer is grounded in
**already-persisted data** — no re-processing of the PDF:

  * the sheet's understanding (title block, notes, material grades),
  * every element on the sheet (so cross-references like "same as F1" resolve),
  * the selected element's own record (kind, description, transcribed schedule rows),
  * a hi-res crop of the element's bbox (so the model can read figured dimensions).

One `gemini-3.5-flash` call per question — cheap, because the expensive understanding was
done once at ingest.
"""
from __future__ import annotations

import json
import sqlite3
from typing import Any, Optional

from . import ingest
from .config import GEMINI_MODEL

SYSTEM = """You are Nirman.AI, a senior quantity surveyor and structural-drawing assistant for \
Indian construction / EPC tendering. You answer questions about ONE selected element on a \
construction drawing sheet, using the sheet context and the cropped image provided.

Rules:
- Answer from the given drawing context, the cropped image, AND the PROJECT ELEMENT INDEX \
below. Never invent dimensions, grades, bar marks, or rates that are not present in any of them.
- The selected view (e.g. an ELEVATION / SECTION / GAD) often does NOT print figured dimensions \
itself — they live on other sheets. The PROJECT ELEMENT INDEX is those dimensions and grades, \
already fused across the whole drawing set. ALWAYS check it before answering a "how much" \
question, and use its dimensions/grades/counts to compute. Only say a dimension is missing if it \
is absent from BOTH the sheet context AND the project index.
- When asked "how much concrete / steel / formwork / cement", COMPUTE it and show the formula, \
pulling the members from the project index:
  * concrete volume in cum from the figured dimensions (convert mm -> m); for a circular wall use \
pi * mean_diameter * thickness * height; sum every relevant member (walls, columns, footings, \
beams, slabs) and give a project total plus the per-member breakdown;
  * reinforcement steel mass in kg — unit bar mass = 0.006165 * d^2 kg/m (d in mm), times cut \
length (m) times number of bars; steel density 7850 kg/m3;
  * formwork / shuttering area in sqm from the contact faces.
- Concrete grades and rebar grade/cover come from the notes / material spec / project index.
- Be concise and practical for a site estimator. Give quantities with units. Quote ₹ rates only \
if a rate is actually provided; otherwise give the quantity and note the rate is external.
- Format with simple Markdown only: **bold** for labels and "- " for bullet lists. Do NOT use \
LaTeX or $...$ math delimiters — write variables as plain letters (S, T, H, Ch). No preamble \
like "Certainly"."""


def _clamp01(v: float) -> float:
    return max(0.0, min(1.0, v))


def _sheet_context(sheet: sqlite3.Row, elements: list[sqlite3.Row], focus: sqlite3.Row) -> str:
    notes = json.loads(sheet["notes_json"] or "[]")
    materials = json.loads(sheet["material_json"] or "{}")
    out: list[str] = ["=== SHEET ==="]
    out.append(
        f"Title: {sheet['title']} | Drawing no: {sheet['drawing_no']} | "
        f"Discipline: {sheet['discipline']} | Scale: {sheet['scale']}"
    )
    if sheet["summary"]:
        out.append(f"Summary: {sheet['summary']}")
    if materials:
        mat = "; ".join(
            f"{g}: {', '.join(v) if isinstance(v, list) else v}" for g, v in materials.items()
        )
        out.append(f"Material grades (from notes): {mat}")
    if notes:
        out.append("Notes:")
        out += [f"  {i}. {n}" for i, n in enumerate(notes, 1)]

    out.append("")
    out.append("=== ELEMENTS ON THIS SHEET (for cross-reference) ===")
    for e in elements:
        tag = "  <-- SELECTED" if e["id"] == focus["id"] else ""
        scale = f", scale {e['scale']}" if e["scale"] else ""
        out.append(f"- [{e['kind']}] {e['label']}{scale}: {e['description'] or ''}{tag}")

    out.append("")
    out.append("=== SELECTED ELEMENT (answer about THIS) ===")
    out.append(f"{focus['label']} — kind={focus['kind']}, scale={focus['scale']}")
    if focus["description"]:
        out.append(focus["description"])
    data = json.loads(focus["data_json"] or "null")
    if data:
        out.append("Transcribed schedule rows (JSON):")
        out.append(json.dumps(data, ensure_ascii=False))
    return "\n".join(out)


def _project_context(params: list[dict[str, Any]], assemblies: list[dict[str, Any]]) -> str:
    """The Structure Mapper's output — figured dims + grades fused across ALL sheets. This is
    what lets a dimension-poor view (elevation/section) answer a 'how much' question."""
    if not params and not assemblies:
        return ""
    out = ["=== PROJECT ELEMENT INDEX (fused across the WHOLE drawing set — authoritative "
           "dimensions & grades, may come from other sheets like DS-161) ==="]
    if params:
        out.append("Project parameters:")
        for p in params:
            out.append(f"  - {p.get('name')}: {p.get('value')} {p.get('unit', '')}".rstrip())
    if assemblies:
        out.append("Members (name | category | grade | count | dimensions | status):")
        for a in assemblies:
            dims = ", ".join(f"{d['name']}={d['value_mm']}mm" for d in a.get("dimensions", []))
            out.append(
                f"  - {a.get('name')} | {a.get('category')} | {a.get('grade')} | "
                f"x{a.get('count', 1)} | {dims or 'no dims'} | {a.get('status')}"
            )
    return "\n".join(out)


def _element_crop(pdf_path: str, sheet: sqlite3.Row, element: sqlite3.Row) -> Optional[bytes]:
    """Hi-res PNG of the element's bbox, or None if no usable bbox."""
    bbox = json.loads(element["bbox_json"] or "null")
    w, h = sheet["width_pt"], sheet["height_pt"]
    if not bbox or len(bbox) != 4 or not w or not h:
        return None
    x0, y0, x1, y1 = bbox
    norm = [_clamp01(x0 / w), _clamp01(y0 / h), _clamp01(x1 / w), _clamp01(y1 / h)]
    norm = [min(norm[0], norm[2]), min(norm[1], norm[3]),
            max(norm[0], norm[2]), max(norm[1], norm[3])]
    if norm[2] - norm[0] < 0.005 or norm[3] - norm[1] < 0.005:
        return None
    try:
        return ingest._crop_png(pdf_path, sheet["page_index"], norm)
    except Exception as e:  # noqa: BLE001
        print(f"[qna] crop failed: {e}")
        return None


async def answer(pdf_path: str, sheet: sqlite3.Row, element: sqlite3.Row,
                 elements: list[sqlite3.Row], question: str,
                 history: list[dict[str, Any]],
                 params: Optional[list[dict[str, Any]]] = None,
                 assemblies: Optional[list[dict[str, Any]]] = None) -> str:
    from google.genai import types

    parts: list[Any] = []
    png = _element_crop(pdf_path, sheet, element)
    if png:
        parts.append(types.Part.from_bytes(data=png, mime_type="image/png"))

    convo = "\n".join(f"{m['role'].upper()}: {m['content']}" for m in history[-8:])
    prompt = _sheet_context(sheet, elements, element)
    project = _project_context(params or [], assemblies or [])
    if project:
        prompt += "\n\n" + project
    if convo:
        prompt += f"\n\n=== CONVERSATION SO FAR ===\n{convo}"
    prompt += f"\n\nUSER QUESTION: {question}\n\nAnswer:"
    parts.append(prompt)

    resp = await ingest._get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=parts,
        config=types.GenerateContentConfig(system_instruction=SYSTEM, temperature=0.3),
    )
    return (resp.text or "").strip() or "I couldn't produce an answer for that."
