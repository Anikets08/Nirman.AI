"""Structure Mapper (project-level index).

Runs after per-sheet ingest. Produces the project's bill of ELEMENTS by:
  1. guessing each sheet's role from its discipline,
  2. reading quantifiable sheets (vision) for members + figured dimensions,
  3. FUSING everything into consolidated assemblies — one entry per physical element,
     grade resolved from the notes, dimensions gathered from whichever sheet has them,
     each traced back to its source sheet/view, and flagged ready | missing_dims | out_of_scope.

This is what lets the estimate cost an element that spans four sheets instead of one sheet in
isolation — and it makes a layout sheet contribute zero assemblies (so it can't confabulate a BOQ).
"""
from __future__ import annotations

import asyncio
import json
from typing import Any

from . import db
from .ingest import _get_client
from .config import GEMINI_MODEL
from .models import Extraction, ProjectStructure


def _role_guess(discipline: str, has_schedule: bool) -> tuple[str, bool]:
    d = (discipline or "").upper()
    if "LAYOUT" in d or "KEY" in d or "SITE" in d:
        return "locator", False
    if "GAD" in d or "GENERAL" in d or "ARRANGEMENT" in d:
        return "general_arrangement", True
    if "RCC" in d or "STRUCT" in d or "REINF" in d:
        return "reinforcement" if has_schedule else "structural_detail", True
    return "other", False


STRUCT_READ_PROMPT = """You are surveying ONE sheet of a construction drawing to inventory
QUANTIFIABLE structural elements (concrete, steel, formwork). For each member you can see:
- element, category (concrete|steel|formwork|other), grade (infer from the sheet notes/context),
  count, and the FIGURED (written) dimensions in mm needed to compute volume/weight
  (rectangular: length+width+thickness/height; circular: diameter+wall_thickness+height).
Read from ALL views/tables on the sheet (a plan gives width/length, a section gives height, a
details/parameter table gives many values at once). Use printed numbers; never scale.
If this sheet is purely a site layout, key plan, legend, or notes with no structural members,
return an empty items list."""

FUSION_PROMPT = """You are the STRUCTURE MAPPER for one construction drawing SET (one project across
several sheets). You are given, per sheet: its discipline, title, role guess, general notes,
material grades, and any structural members already read from it.

Return JSON matching the schema:

location: the project's STATE and district for rate grounding — read it from the title block,
  employer, or project name (e.g. "Madhya Pradesh, Dhar district"). Do not guess a different state.

sheet_roles: classify EACH sheet — role is one of locator | general_arrangement |
  structural_detail | reinforcement | notes_legend | other; quantifiable = can any BOQ quantity
  come from it (layout/key-plan/legend/notes => false); contributes = [geometry|steel|grades|positions].

params: global project parameters worth reusing (from GAD "details/reservoir/bracings" tables or
  the notes) — name, value, unit. E.g. staging height, container diameter, wall thickness, levels,
  number of columns/bracings.

assemblies: the CONSOLIDATED bill of physical elements to cost. Rules:
  - ONE entry per physical element (e.g. 'Container wall', 'Raft footing', 'Staging column').
    Merge the same element seen on multiple sheets into a single entry.
  - grade: resolve from the notes (e.g. water-retaining => M30, staging/foundation => M25,
    plinth protection => M15). count: real count (e.g. 4 columns).
  - dimensions: fuse from wherever they were found (mm). List any still-needed dims in missing_dims.
  - status: 'ready' if you have enough dimensions to compute a quantity; else 'missing_dims';
    'out_of_scope' for things the drawing marks as separate/indicative (e.g. boundary fencing
    "approved separately", or a security cabin that isn't part of the structure being costed).
  - reason: a SHORT phrase (<=10 words) explaining the status. For out_of_scope, cite the ACTUAL
    basis — quote/paraphrase the note if there is one (e.g. 'layout note: shown as indicative',
    'approved separately', 'ancillary site item, not the primary structure'). For missing_dims,
    name the missing dimension(s). For ready, leave brief or empty.
  - sources: for each element, which page_index + view + what it provided (geometry|reinforcement|grade).
  - Do NOT double-count (never emit both a 'plan area' and its 'concrete volume' for one thing).
  - Do NOT invent elements that aren't in the drawings.

Sheets:
%s"""


async def _extract_sheet(image_path: str) -> Extraction:
    from google.genai import types
    with open(image_path, "rb") as f:
        img = types.Part.from_bytes(data=f.read(), mime_type="image/png")
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=[img, STRUCT_READ_PROMPT],
        config=types.GenerateContentConfig(
            response_mime_type="application/json", response_schema=Extraction),
    )
    return Extraction.model_validate_json(resp.text)


async def _fuse(per_sheet: list[dict[str, Any]]) -> ProjectStructure:
    from google.genai import types
    prompt = FUSION_PROMPT % json.dumps(per_sheet, ensure_ascii=False)[:14000]
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json", response_schema=ProjectStructure),
    )
    return ProjectStructure.model_validate_json(resp.text)


async def build_structure(document_id: str) -> dict[str, Any]:
    sheets = db.get_document_sheets(document_id)
    page_to_sheet = {s["page_index"]: s["id"] for s in sheets}

    per_sheet: list[dict[str, Any]] = []
    quant_pages: list[tuple[int, str]] = []
    for s in sheets:
        els = db.get_sheet_elements(s["id"])
        has_schedule = any(e["kind"] == "schedule" for e in els)
        role_guess, quant = _role_guess(s["discipline"] or "", has_schedule)
        per_sheet.append({
            "page_index": s["page_index"],
            "discipline": s["discipline"],
            "title": s["title"],
            "role_guess": role_guess,
            "notes": (json.loads(s["notes_json"]) if s["notes_json"] else [])[:10],
            "material_spec": json.loads(s["material_json"]) if s["material_json"] else {},
            "views": [{"label": e["label"], "kind": e["kind"]} for e in els],
            "members": [],
        })
        if quant:
            quant_pages.append((s["page_index"], s["image_path"]))

    # Read quantifiable sheets for members + dimensions (concurrently).
    results = await asyncio.gather(
        *(_extract_sheet(path) for _, path in quant_pages), return_exceptions=True)
    by_page = {p: r for (p, _), r in zip(quant_pages, results)}
    for entry in per_sheet:
        r = by_page.get(entry["page_index"])
        if r is not None and not isinstance(r, Exception):
            entry["members"] = [it.model_dump() for it in r.items]

    structure = await _fuse(per_sheet)

    # Persist.
    for sr in structure.sheet_roles:
        sid = page_to_sheet.get(sr.page_index)
        if sid:
            db.set_sheet_role(sid, sr.role)
    params = [p.model_dump() for p in structure.params]
    if structure.location:
        params.insert(0, {"name": "Location", "value": structure.location, "unit": ""})
    db.set_document_params(document_id, params)
    db.replace_assemblies(
        document_id,
        [a.model_dump() for a in structure.assemblies],
        page_to_sheet,
    )
    print(f"[structure] doc {document_id}: {len(structure.assemblies)} assemblies, "
          f"{len(structure.params)} params")
    return {"assemblies": len(structure.assemblies), "params": len(structure.params)}
