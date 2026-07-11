"""The 5-agent estimation pipeline (Phase 2).

A1 Drawing Reader  → reads the selected region (vision) → Extraction
A2 Quantity Surveyor → code execution → TakeoffResult (auditable formulas)
A3 Rate Analyst     → Google Search grounding → RatedBOQ (₹)
A4 Bid Risk Analyzer → reasoning → RiskedBOQ (buffered)
A5 Sheets Writer    → persistence now, gspread in Phase 3 (handled by the route)

`run_pipeline` is an async generator that yields UI events as each agent starts/finishes,
then a final `result` event carrying the risked BOQ + totals. The route turns those into SSE
and owns persistence (A5).

Gotcha honored: Gemini can't combine a built-in tool with `response_schema` in one call, so
A2 and A3 are each TWO calls — (1) tool-using call → free text, (2) coerce → schema.
Every agent degrades gracefully (indicative rates / LLM-side math) so the demo never dies.
"""
from __future__ import annotations

import json
from typing import Any, AsyncIterator, Optional

from .config import GEMINI_MODEL
from .ingest import _get_client
from .models import Extraction, RatedBOQ, RiskedBOQ, TakeoffResult

AGENTS = [
    ("A1", "Drawing Reader"),
    ("A2", "Quantity Surveyor"),
    ("A3", "Rate Analyst"),
    ("A4", "Bid Risk Analyzer"),
    ("A5", "Sheets Writer"),
]

# Indicative ₹ fallbacks (2024-26 ballpark) — used only if Search grounding fails, so a
# flaky/rate-limited key never breaks the demo. Clearly sourced as "indicative".
FALLBACK_RATES = {
    "concrete_m15": 5500.0, "concrete_m20": 6200.0, "concrete_m25": 6800.0,
    "concrete_m30": 7600.0, "concrete_m35": 8500.0, "concrete_m40": 9200.0,
    "steel_fe500": 70.0,     # ₹/kg
    "formwork": 350.0,       # ₹/sqm
}


def _ev(type: str, agent: Optional[str] = None, name: Optional[str] = None, **kw: Any) -> dict:
    return {"type": type, "agent": agent, "name": name, **kw}


def _context_block(ctx: dict) -> str:
    lines = ["--- sheet context (from the ingest index) ---"]
    if ctx.get("title"):
        lines.append(f"sheet: {ctx['title']} [{ctx.get('discipline')}]")
    if ctx.get("material_spec"):
        lines.append(f"material grades: {json.dumps(ctx['material_spec'], ensure_ascii=False)}")
    if ctx.get("schedule_rows"):
        lines.append(f"reinforcement schedule (already transcribed): "
                     f"{json.dumps(ctx['schedule_rows'], ensure_ascii=False)[:1500]}")
    if ctx.get("notes"):
        lines.append("notes: " + " | ".join(ctx["notes"][:8]))
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# genai call helpers
# ---------------------------------------------------------------------------
async def _vision_json(png: bytes, prompt: str, schema) -> Any:
    from google.genai import types
    img = types.Part.from_bytes(data=png, mime_type="image/png")
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=[img, prompt],
        config=types.GenerateContentConfig(
            response_mime_type="application/json", response_schema=schema),
    )
    return schema.model_validate_json(resp.text)


async def _text_json(prompt: str, schema) -> Any:
    from google.genai import types
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json", response_schema=schema),
    )
    return schema.model_validate_json(resp.text)


async def _tool_text(prompt: str, tool: str) -> str:
    """A single tool-using call returning free text (no response_schema — the gotcha)."""
    from google.genai import types
    if tool == "code":
        t = types.Tool(code_execution=types.ToolCodeExecution())
    else:
        t = types.Tool(google_search=types.GoogleSearch())
    resp = await _get_client().aio.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(tools=[t]),
    )
    return resp.text or ""


# ---------------------------------------------------------------------------
# Agents
# ---------------------------------------------------------------------------
A1_PROMPT = """You are the DRAWING READER for a construction BOQ pipeline.
The image is a high-resolution crop of one region of an Indian bridge/RCC tender drawing.

Your priority is CONCRETE-VOLUME items. Extract every quantifiable item into the schema:
- element: what it is, incl. how many (e.g. "Abutment wall (2 nos)", "Staging column (6 nos)").
- category: concrete | steel | formwork | other.
- grade: concrete grade (M35/M30/M15...) or steel grade (Fe-500). If the crop doesn't restate it,
  INFER it from the sheet material grades in the context below.
- dimensions: the FIGURED (written) dimensions in mm needed to compute VOLUME. Give a COMPLETE set
  per member:
    * rectangular member -> length, width/breadth, and thickness/depth/height
    * circular tank/container wall -> diameter, wall_thickness, height
    * column -> width, depth, height    * slab/raft -> length, width, thickness
  Read dimensions from ALL views in the crop (a plan gives width/length, a section/elevation gives
  height/thickness) and combine them for the same member. Use the printed numbers; NEVER scale.
- count: number of identical members (e.g. 6 staging columns).
- rebar_marks: for steel, the schedule bar marks involved (a1, d7, ...).
- confidence: include the item even if one dimension is missing, but lower confidence and note which
  dimension is missing. Do not invent numbers you cannot read."""

A2_CODE_PROMPT = """You are the QUANTITY SURVEYOR. Given extracted drawing items (JSON), compute
quantities using Python so the arithmetic is exact. For each item:
- concrete -> volume in cubic metres (cum): multiply the relevant dimensions (convert mm->m) * count.
- steel -> weight in kg where you can (unit weight kg/m = d^2/162 for dia d mm); otherwise skip.
- formwork -> area in sqm for the relevant faces.
Print each result with the explicit formula you used.

Extracted items:
%s"""

A2_COERCE = """Convert this worked takeoff into the schema. One line per computed quantity.
Keep the exact formula string in calc_note, and use units cum | kg | sqm | nos.

Worked takeoff:
%s"""

A3_SEARCH_PROMPT = """You are the RATE ANALYST. Find CURRENT indicative market rates in Indian Rupees
for these BOQ items (project in Maharashtra, India, %s). Search for things like
"RCC M35 rate per cum Maharashtra 2025", "Fe-500 TMT steel rate per kg", "formwork rate per sqm".
For each item give a ₹ rate with its unit and cite where the number came from.

Items:
%s"""

A3_COERCE = """Produce a rated BOQ in the schema from the quantities and the rate research below.
For each line set rate_inr (₹ per unit), amount_inr = quantity * rate_inr, and source = where the
rate came from. If a rate is missing, use the indicative fallback and set source to
"indicative fallback".

Quantities (JSON):
%s

Rate research:
%s

Indicative fallback rates (₹): %s"""

A4_PROMPT = """You are the BID RISK ANALYZER. Given a rated BOQ (JSON), add a risk buffer per line
reflecting price volatility and escalation for an Indian EPC bid. Steel is more volatile than
concrete; use ~5-12%%. Set risk_buffer_pct and buffered_amount_inr = amount_inr*(1+pct/100).
Add a one-line escalation_note referencing the buffer rationale.

Rated BOQ:
%s

Escalation context: %s"""


async def run_pipeline(crop_png: bytes, ctx: dict, region: Optional[list]) -> AsyncIterator[dict]:
    ctx_block = _context_block(ctx)

    # ---- A1 Drawing Reader -------------------------------------------------
    yield _ev("agent_start", "A1", "Drawing Reader")
    extraction: Extraction = await _vision_json(
        crop_png, A1_PROMPT + "\n\n" + ctx_block, Extraction)
    yield _ev("agent_done", "A1", "Drawing Reader", data=extraction.model_dump())

    ext_json = json.dumps(extraction.model_dump(), ensure_ascii=False)

    # ---- A2 Quantity Surveyor (code exec -> coerce) ------------------------
    yield _ev("agent_start", "A2", "Quantity Surveyor")
    try:
        worked = await _tool_text(A2_CODE_PROMPT % ext_json, tool="code")
    except Exception as e:  # noqa: BLE001
        worked = f"(code execution unavailable: {e}) Compute quantities directly."
        yield _ev("agent_warn", "A2", "Quantity Surveyor", message="code exec fallback")
    takeoff: TakeoffResult = await _text_json(A2_COERCE % worked, TakeoffResult)
    yield _ev("agent_done", "A2", "Quantity Surveyor",
              data=takeoff.model_dump(), calc=worked[:1200])

    qty_json = json.dumps(takeoff.model_dump(), ensure_ascii=False)

    # ---- A3 Rate Analyst (search -> coerce) --------------------------------
    yield _ev("agent_start", "A3", "Rate Analyst")
    region_txt = ctx.get("title") or "Maharashtra bridge works"
    items_txt = "\n".join(f"- {l.item} ({l.unit})" for l in takeoff.lines) or "- (none)"
    try:
        rates = await _tool_text(A3_SEARCH_PROMPT % (region_txt, items_txt), tool="search")
    except Exception as e:  # noqa: BLE001
        rates = f"(search unavailable: {e}) Use indicative fallback rates."
        yield _ev("agent_warn", "A3", "Rate Analyst", message="search fallback → indicative rates")
    rated: RatedBOQ = await _text_json(
        A3_COERCE % (qty_json, rates, json.dumps(FALLBACK_RATES)), RatedBOQ)
    yield _ev("agent_done", "A3", "Rate Analyst", data=rated.model_dump())

    # ---- A4 Bid Risk Analyzer ---------------------------------------------
    yield _ev("agent_start", "A4", "Bid Risk Analyzer")
    esc = " | ".join(ctx.get("notes", [])[:6]) or "standard HAM escalation"
    risked: RiskedBOQ = await _text_json(
        A4_PROMPT % (json.dumps(rated.model_dump(), ensure_ascii=False), esc), RiskedBOQ)
    total = round(sum(l.amount_inr for l in risked.lines), 2)
    buffered = round(sum(l.buffered_amount_inr for l in risked.lines), 2)
    yield _ev("agent_done", "A4", "Bid Risk Analyzer",
              data=risked.model_dump(), total_inr=total, buffered_total_inr=buffered)

    # ---- hand off to the route for A5 (persist + Phase-3 gspread) ----------
    yield _ev("result", risked=risked.model_dump(),
              total_inr=total, buffered_total_inr=buffered)


A2_PROJECT_CODE = """You are the QUANTITY SURVEYOR. Using Python (exact arithmetic), compute BOQ
quantities for these building assemblies. Each has a count and figured dimensions in mm.

CONCRETE (cum) + FORMWORK (sqm):
- rectangular member -> cum = (L/1000)*(W/1000)*(H_or_thickness/1000) * count; formwork = exposed faces.
- circular tank/container WALL -> cum = pi*((inner_diameter+thickness)/1000)*(thickness/1000)*(height/1000)*count.
- circular column -> cum = pi*((diameter/1000)/2)**2*(height/1000)*count.
Print each with its formula; skip members without enough dimensions.

REINFORCEMENT STEEL (kg), grade Fe-500 — ALWAYS produce steel lines:
- Prefer the reinforcement schedule below: unit weight kg/m = dia**2/162; bars per member ~= member_dim/spacing;
  bar length from member geometry.
- Where bars can't be mapped to a member, apply standard steel densities to that member's concrete
  volume: footing 80, column 130, beam 150, slab 90, water-retaining wall 110 kg/cum.
- Emit EXACTLY ONE steel line per member (unit kg) aggregating ALL its bars. Do NOT emit per-bar-type
  lines, and do NOT add a separate 'Total' line (that double-counts). Skip members with ~0 kg. STATE
  the method in the note.

Assemblies (JSON):
%s

Reinforcement schedule (JSON — bar mark / diameter / spacing / shape lengths):
%s"""


async def run_project_pipeline(assemblies: list[dict], params: list[dict], title: str,
                               schedules: Optional[list[dict]] = None,
                               location: str = "") -> AsyncIterator[dict]:
    """Cost the whole project from the Structure Mapper's ready assemblies (A1 already read
    the drawings at ingest). Streams A1..A4; the route does A5 (gspread + persist)."""
    schedules = schedules or []
    # ---- A1 Element Assembly (from the project index; no vision call needed) ----
    yield _ev("agent_start", "A1", "Element Assembly")
    yield _ev("agent_done", "A1", "Element Assembly",
              data={"assemblies": assemblies}, count=len(assemblies))

    asm_json = json.dumps(assemblies, ensure_ascii=False)
    sched_json = json.dumps(schedules, ensure_ascii=False)[:6000]

    # ---- A2 Quantity Surveyor (code exec -> coerce; incl. steel) ----
    yield _ev("agent_start", "A2", "Quantity Surveyor")
    try:
        worked = await _tool_text(A2_PROJECT_CODE % (asm_json, sched_json), tool="code")
    except Exception as e:  # noqa: BLE001
        worked = f"(code execution unavailable: {e}) Compute quantities directly."
        yield _ev("agent_warn", "A2", "Quantity Surveyor", message="code exec fallback")
    takeoff: TakeoffResult = await _text_json(A2_COERCE % worked, TakeoffResult)
    yield _ev("agent_done", "A2", "Quantity Surveyor", data=takeoff.model_dump(), calc=worked[:1200])

    qty_json = json.dumps(takeoff.model_dump(), ensure_ascii=False)

    # ---- A3 Rate Analyst (search -> coerce; grounded to the project's state SSR) ----
    yield _ev("agent_start", "A3", "Rate Analyst")
    region = location or "India"
    items_txt = "\n".join(f"- {l.item} ({l.unit})" for l in takeoff.lines) or "- (none)"
    search_prompt = (
        f"You are the RATE ANALYST. Find CURRENT indicative rates in INR for these BOQ items for a "
        f"GOVERNMENT water-supply / EPC project in {region}. Prefer that STATE's Schedule of Rates "
        f"(SSR) / PWD / Jal Nigam SSR — not another state. Concrete per cum by grade (M15/M25/M30), "
        f"Fe-500 TMT steel per kg, formwork per sqm. Give each a ₹ rate with unit and cite the source.\n\n"
        f"Items:\n{items_txt}")
    try:
        rates = await _tool_text(search_prompt, tool="search")
    except Exception as e:  # noqa: BLE001
        rates = f"(search unavailable: {e}) Use indicative fallback rates."
        yield _ev("agent_warn", "A3", "Rate Analyst", message="search fallback → indicative rates")
    rated: RatedBOQ = await _text_json(
        A3_COERCE % (qty_json, rates, json.dumps(FALLBACK_RATES)), RatedBOQ)
    yield _ev("agent_done", "A3", "Rate Analyst", data=rated.model_dump())

    # ---- A4 Bid Risk Analyzer ----
    yield _ev("agent_start", "A4", "Bid Risk Analyzer")
    esc = " | ".join(f"{p.get('name')}={p.get('value')}" for p in params[:6]) or "standard escalation"
    risked: RiskedBOQ = await _text_json(
        A4_PROMPT % (json.dumps(rated.model_dump(), ensure_ascii=False), esc), RiskedBOQ)
    total = round(sum(l.amount_inr for l in risked.lines), 2)
    buffered = round(sum(l.buffered_amount_inr for l in risked.lines), 2)
    yield _ev("agent_done", "A4", "Bid Risk Analyzer",
              data=risked.model_dump(), total_inr=total, buffered_total_inr=buffered)

    yield _ev("result", risked=risked.model_dump(),
              total_inr=total, buffered_total_inr=buffered)
