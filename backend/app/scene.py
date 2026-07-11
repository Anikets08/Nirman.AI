"""General 3D scene builder — the TYPOLOGY-AGNOSTIC Truth-3D pass (docs/06).

The Structure Mapper already gives us the project's ELEMENTS with figured sizes and grades
(one-off, fused across sheets). This module turns that element index into a 3D scene for ANY
structure — bridge, building, tank, culvert — not just the water tank.

Split of trust (same contract as 05/06):
  - SIZES come from the figured dimensions the mapper read (truth). Missing dimensions are
    filled from the overall envelope and flagged `assumed`.
  - ARRANGEMENT (where each element sits) is inferred from the general-arrangement drawing by
    one Gemini pass — a GAD exists precisely to show the arrangement — and is always flagged.

If the layout pass is unavailable (no API key) or low-confidence, we fall back to a deterministic
EXPLODED view: every main element drawn to scale as a labelled block. Never a blank screen.

A detected overhead water tank is delegated to the high-fidelity parametric builder (geometry.py).
Coordinate convention: mm, Y up, origin at ground centre.
"""
from __future__ import annotations

import json
import re
from typing import Any, Optional

from . import db, geometry
from .config import GEMINI_MODEL, LLM_ENABLED
from .models import BuildingFloor, BuildingMassing, SceneLayout

# Grade -> colour ramp (concrete grades cool->warm by strength; steel distinct).
GRADE_COLOR = {
    "M10": "#94a3b8", "M15": "#94a3b8", "M20": "#a3b18a", "M25": "#f59e0b",
    "M30": "#2dd4bf", "M35": "#38bdf8", "M40": "#818cf8", "M45": "#c084fc", "M50": "#f472b6",
}
STEEL_COLOR = "#f87171"
DEFAULT_COLOR = "#cbd5e1"

# Building massing colours.
BASEMENT_COLOR = "#64748b"
FLOOR_COLOR = "#93c5fd"
ROOF_COLOR = "#f59e0b"
CORE_COLOR = "#a78bfa"

GROUP_ORDER = ["superstructure", "substructure", "foundation", "appurtenance", "other",
               "basement", "floors", "core"]


def _color_for(grade: Optional[str]) -> str:
    if not grade:
        return DEFAULT_COLOR
    g = grade.upper().replace(" ", "").replace("-", "")
    if g.startswith("FE") or "STEEL" in g:
        return STEEL_COLOR
    m = re.search(r"M\d{2}", g)
    if m and m.group() in GRADE_COLOR:
        return GRADE_COLOR[m.group()]
    return DEFAULT_COLOR


# --------------------------------------------------------------------------- #
def build_scene(document_id: str) -> dict[str, Any]:
    doc = db.get_document(document_id)
    if not doc:
        return {"available": False, "reason": "document not found"}

    assemblies = _load_assemblies(document_id)
    params = _json(doc["params_json"], [])
    sheets = db.get_document_sheets(document_id)

    # Architectural / building sets: massing is a STACK OF STOREYS (levels + footprint),
    # not structural members — so it must run before the structural-element guard below.
    if _looks_like_building(assemblies, params, sheets):
        b = _building_scene(document_id, params, sheets)
        if b.get("available"):
            return b

    quantifiable = [a for a in assemblies if a["category"] != "misc" and a["status"] != "out_of_scope"]
    if not quantifiable:
        return {"available": False,
                "reason": "no structural elements indexed — run structure mapping first"}

    # High-fidelity path for a detected overhead water tank.
    if _looks_like_oht(quantifiable):
        g = geometry.build_geometry(document_id)
        if g.get("available"):
            g["structure_type"] = "overhead water tank"
            return g

    by_name = {a["name"]: a for a in assemblies}
    layout = _layout(quantifiable, params, document_id) if LLM_ENABLED else None

    if layout and layout.layout_confidence >= 0.4 and layout.elements:
        nodes, assumptions = _assemble(layout, by_name)
        structure_type = layout.structure_type
        if layout.notes:
            assumptions.append(layout.notes)
        assumptions.insert(0, "Element arrangement inferred from the general-arrangement drawing")
    else:
        nodes, assumptions = _exploded(quantifiable)
        structure_type = (layout.structure_type if layout else "") or "structure"
        assumptions.insert(0, "Exploded view — elements shown to scale, not assembled"
                              + (" (low-confidence arrangement)" if layout else " (no layout model)"))

    grades = sorted({n["grade"] for n in nodes if n["grade"]}, key=lambda g: (g[0] != "M", g))
    legend = [{"grade": g, "color": _color_for(g), "label": g} for g in grades]
    systems = [s for s in GROUP_ORDER if any(n["system"] == s for n in nodes)]
    return {
        "available": True,
        "structure_type": structure_type,
        "meta": {
            "location": _param_str(params, "location"),
            "structure_type": structure_type,
            "element_count": len(quantifiable),
        },
        "legend": legend,
        "systems": systems,
        "assumptions": assumptions,
        "nodes": nodes,
    }


# --------------------------------------------------------------------------- #
# LLM layout pass.
# --------------------------------------------------------------------------- #
LAYOUT_PROMPT = """You are a structural draughtsman building a SCHEMATIC 3D massing model of ONE
structure from its construction drawing set. You are given the structure's ELEMENTS (already read
from the drawings, with figured sizes in mm, counts and grades) and the GENERAL-ARRANGEMENT image.

Arrange these elements in 3D as they physically assemble, reading the arrangement from the GA image.

World frame (millimetres): X = the main horizontal axis (bridge span / building length),
Y = up (ground level = 0; foundations at/below 0; superstructure above), Z = the other horizontal.
Centre the structure on X=0, Z=0.

For EACH element return:
- name: exactly as given.
- primitive: "box" for walls/slabs/footings/decks/beams/barriers; "cylinder" for columns/piers/pipes/tanks.
- group: superstructure | substructure | foundation | appurtenance | other.
- size_x, size_y, size_z: the element's bounding size in mm. Use the figured dimensions given;
  where a needed dimension is missing, infer a reasonable value from the overall envelope and add
  that axis to assumed_axes.
- instances: ONE entry per real count, placed symmetrically (e.g. 2 abutments at the two span ends;
  columns on their grid). Give the centre x,y,z and rot_y_deg.
- confidence: 0..1 for this element's placement.

Also return structure_type and an overall layout_confidence (0..1). Do NOT invent elements that are
not in the list. Keep it schematic but proportionate.

ELEMENTS:
%s
"""


def _layout(assemblies: list[dict], params: list[dict], document_id: str) -> Optional[SceneLayout]:
    try:
        from google.genai import types
        from .ingest import _get_client

        payload = [
            {"name": a["name"], "category": a["category"], "grade": a["grade"],
             "count": a["count"], "dimensions_mm": {d["name"]: d["value_mm"] for d in a["dimensions"]},
             "missing_dims": a["missing_dims"]}
            for a in assemblies
        ]
        parts: list[Any] = []
        gad = _gad_image_path(document_id)
        if gad:
            with open(gad, "rb") as f:
                parts.append(types.Part.from_bytes(data=f.read(), mime_type="image/png"))
        parts.append(LAYOUT_PROMPT % json.dumps(payload, ensure_ascii=False)[:12000])
        resp = _get_client().models.generate_content(
            model=GEMINI_MODEL,
            contents=parts,
            config=types.GenerateContentConfig(
                response_mime_type="application/json", response_schema=SceneLayout),
        )
        return SceneLayout.model_validate_json(resp.text)
    except Exception as e:  # noqa: BLE001 — layout is best-effort; fall back to exploded.
        print(f"[scene] layout pass failed: {e}")
        return None


def _assemble(layout: SceneLayout, by_name: dict[str, dict]) -> tuple[list[dict], list[str]]:
    nodes: list[dict] = []
    assumptions: list[str] = []
    for el in layout.elements:
        a = by_name.get(el.name) or _fuzzy(by_name, el.name)
        grade = a["grade"] if a else None
        pages = _pages(a)
        dims_note = _dims_note(a) if a else f"{int(el.size_x)}×{int(el.size_y)}×{int(el.size_z)} mm"
        assumed = bool(el.assumed_axes) or el.confidence < 0.7
        reason_bits = []
        if el.assumed_axes:
            reason_bits.append(f"size on {'/'.join(el.assumed_axes)} inferred")
            assumptions.append(f"{el.name}: {', '.join(el.assumed_axes)} size inferred (not dimensioned)")
        reason = "; ".join(reason_bits)
        for i, inst in enumerate(el.instances or []):
            nodes.append(_node(f"{_slug(el.name)}-{i}", el, grade, dims_note, pages, assumed, reason, inst))
    return nodes, assumptions


def _exploded(assemblies: list[dict]) -> tuple[list[dict], list[str]]:
    """Deterministic parts-catalogue: each element to scale on a spaced grid."""
    from .models import SceneElement, SceneInstance

    ordered = sorted(assemblies, key=lambda a: -_footprint(a))
    cols = max(1, int(len(ordered) ** 0.5 + 0.999))
    pitch = 1.35 * max((max(_box_size(a)[:3]) for a in ordered), default=3000.0)
    nodes: list[dict] = []
    for idx, a in enumerate(ordered):
        sx, sy, sz, assumed_axes = _box_size(a)
        r, c = divmod(idx, cols)
        x = (c - (cols - 1) / 2) * pitch
        z = (r) * pitch
        el = SceneElement(name=a["name"], primitive="cylinder" if _is_round(a) else "box",
                          group=_group_of(a), size_x=sx, size_y=sy, size_z=sz,
                          assumed_axes=assumed_axes, instances=[], confidence=0.5)
        inst = SceneInstance(x=x, y=sy / 2, z=z, rot_y_deg=0)
        reason = f"size on {'/'.join(assumed_axes)} inferred" if assumed_axes else ""
        nodes.append(_node(_slug(a["name"]), el, a["grade"], _dims_note(a), _pages(a),
                           True, reason, inst))
    return nodes, []


# --------------------------------------------------------------------------- #
# Building massing — architectural sets render as a stack of storeys.
# --------------------------------------------------------------------------- #
BUILDING_PROMPT = """You are building a SCHEMATIC 3D MASSING of a multi-storey building from its
ARCHITECTURAL drawings. You are given ELEVATION and/or FLOOR-PLAN images.

Return, in METRES:
- footprint_length_m, footprint_width_m: the overall building plan footprint (from the plan grid).
- floors: EVERY storey — basements, ground, each upper floor, and the roof — each with its NAME and
  its finished floor level in metres (level_m; ground floor ≈ 0, basements negative, upper floors
  positive). Read the level marks off the elevation/section (e.g. -8.40, -5.60, -2.80, 0.00,
  +2.80 … +19.60).
- core (optional): the stair/lift core footprint + its position (metres, from building centre).
- confidence 0..1.

Known: about %s basement level(s) and %s storey(s) above ground. Do not invent floors beyond the
drawings. Keep it schematic but proportionate."""


def _looks_like_building(assemblies: list[dict], params: list[dict], sheets: list) -> bool:
    pnames = " ".join((p.get("name") or "").lower() for p in params)
    has_floors = any(k in pnames for k in ("storey", "story", "stories", "storeys", "basement")) \
        or "floor" in pnames
    disc = [(_col(s, "discipline") or "").upper() for s in sheets]
    arch = sum(1 for d in disc if d == "AR" or "ARCH" in d)
    titles = " ".join((_col(s, "title") or "").lower() for s in sheets)
    return has_floors or arch >= max(1, len(sheets) // 2) or "floor plan" in titles


def _building_scene(document_id: str, params: list[dict], sheets: list) -> dict[str, Any]:
    m = _massing(document_id, params, sheets)
    if not m or not m.floors:
        return {"available": False, "reason": "could not read building floors"}

    fp_l = _clamp_m(m.footprint_length_m, 12.0)
    fp_w = _clamp_m(m.footprint_width_m, 12.0)
    floors = sorted(m.floors, key=lambda f: f.level_m)
    src = sorted({s["page_index"] for s in _pick_building_sheets(sheets)})

    nodes: list[dict] = []
    for i, fl in enumerate(floors):
        top = floors[i + 1].level_m if i + 1 < len(floors) else fl.level_m + 3.0
        is_roof = "roof" in fl.name.lower()
        is_base = fl.level_m < -0.01 and not is_roof
        h_m = 0.4 if is_roof else max(0.6, top - fl.level_m)
        gap = 0.0 if is_roof else 0.12               # visual seam between storeys
        sy = (h_m - gap) * 1000
        cy = fl.level_m * 1000 + sy / 2
        color = ROOF_COLOR if is_roof else (BASEMENT_COLOR if is_base else FLOOR_COLOR)
        nodes.append(_bnode(
            f"floor-{i}", "basement" if is_base else "floors", "storey", fl.name, color,
            0, cy, 0, fp_l * 1000, sy, fp_w * 1000,
            f"{fl.name} · FFL {fl.level_m:+.2f} m · {fp_l:.1f}×{fp_w:.1f} m footprint", src))

    if m.core and m.core.present and m.core.length_m and m.core.width_m:
        y0, y1 = floors[0].level_m * 1000, floors[-1].level_m * 1000 + 3000
        nodes.append(_bnode(
            "core", "core", "core", "Stair / lift core", CORE_COLOR,
            m.core.x_m * 1000, (y0 + y1) / 2, m.core.z_m * 1000,
            m.core.length_m * 1000, y1 - y0, m.core.width_m * 1000,
            "vertical circulation core", src))

    present = {n["color"] for n in nodes}
    legend = [
        {"grade": g, "color": c, "label": lbl}
        for g, c, lbl in [("basement", BASEMENT_COLOR, "Basement"), ("floor", FLOOR_COLOR, "Floor"),
                          ("roof", ROOF_COLOR, "Roof"), ("core", CORE_COLOR, "Circulation core")]
        if c in present
    ]
    systems = [s for s in ("basement", "floors", "core") if any(n["system"] == s for n in nodes)]
    n_base = sum(1 for f in floors if f.level_m < -0.01 and "roof" not in f.name.lower())
    assumptions = ["Storey massing — floor plates stacked at their level marks; footprint from the plan grid"]
    if m.confidence < 0.5:
        assumptions.append(m.notes or "levels approximated from storey counts")
    return {
        "available": True, "structure_type": "building",
        "meta": {"location": _param_str(params, "location"), "structure_type": "building",
                 "element_count": len(floors), "stories": len(floors) - n_base, "basements": n_base},
        "legend": legend, "systems": systems, "assumptions": assumptions, "nodes": nodes,
    }


def _massing(document_id: str, params: list[dict], sheets: list) -> Optional[BuildingMassing]:
    if not LLM_ENABLED:
        return _fallback_massing(params)
    try:
        from google.genai import types
        from .ingest import _get_client

        parts: list[Any] = []
        for s in _pick_building_sheets(sheets):
            with open(s["image_path"], "rb") as f:
                parts.append(types.Part.from_bytes(data=f.read(), mime_type="image/png"))
        nb = int(_param_num(params, "basement") or 0)
        ns = int(_param_num(params, "stor") or _param_num(params, "floor") or 1)
        parts.append(BUILDING_PROMPT % (nb, ns))
        resp = _get_client().models.generate_content(
            model=GEMINI_MODEL, contents=parts,
            config=types.GenerateContentConfig(
                response_mime_type="application/json", response_schema=BuildingMassing))
        m = BuildingMassing.model_validate_json(resp.text)
        if not m.floors or m.confidence < 0.3:
            return _fallback_massing(params, m)
        return m
    except Exception as e:  # noqa: BLE001
        print(f"[scene] massing pass failed: {e}")
        return _fallback_massing(params)


def _fallback_massing(params: list[dict], partial: Optional[BuildingMassing] = None) -> BuildingMassing:
    nb = int(_param_num(params, "basement") or 0)
    ns = int(_param_num(params, "stor") or _param_num(params, "floor") or 1)
    floors = [BuildingFloor(name=f"{_ord(k)} Basement", level_m=-3.0 * k) for k in range(nb, 0, -1)]
    floors.append(BuildingFloor(name="Ground Floor", level_m=0.0))
    floors += [BuildingFloor(name=f"{_ord(k)} Floor", level_m=3.0 * k) for k in range(1, ns + 1)]
    floors.append(BuildingFloor(name="Roof", level_m=3.0 * (ns + 1)))
    fp_l = (partial.footprint_length_m if partial else 0) or 12.0
    fp_w = (partial.footprint_width_m if partial else 0) or 12.0
    return BuildingMassing(footprint_length_m=fp_l, footprint_width_m=fp_w, floors=floors,
                           confidence=0.4, notes="floors derived from storey counts (levels not read)")


def _pick_building_sheets(sheets: list) -> list:
    def has(s, *kw):
        blob = ((_col(s, "title") or "") + " " + (_col(s, "summary") or "")).lower()
        return any(k in blob for k in kw)
    elev = next((s for s in sheets if has(s, "elevation")), None)
    plan = next((s for s in sheets if has(s, "floor plan", "section")), None)
    chosen = [x for x in (elev, plan) if x]
    return (chosen or list(sheets[:2]))[:3]


def _bnode(nid, system, kind, label, color, cx, cy, cz, sx, sy, sz, dims_note, pages) -> dict:
    return {
        "id": nid, "system": system, "kind": kind, "label": label, "grade": None, "color": color,
        "opacity": 1.0, "source_pages": pages, "dims_note": dims_note, "assumed": True,
        "reason": "massing — storey height from level marks", "shape": "box",
        "cx": cx, "cy": cy, "cz": cz, "sx": sx, "sy": sy, "sz": sz, "rot_y": 0,
    }


def _clamp_m(v: float, default: float) -> float:
    if not v or v <= 0:
        return default
    while v > 120:          # 1373 (cm) -> 137.3 -> 13.73 m
        v /= 10
    return v


def _param_num(params: list[dict], needle: str) -> Optional[float]:
    for p in params:
        if needle in (p.get("name") or "").lower():
            n = re.search(r"\d+", str(p.get("value") or ""))
            if n:
                return float(n.group())
    return None


def _ord(k: int) -> str:
    return {1: "1st", 2: "2nd", 3: "3rd"}.get(k, f"{k}th")


def _col(row: Any, key: str) -> Any:
    try:
        return row[key]
    except Exception:
        return None


# --------------------------------------------------------------------------- #
# Node construction (schema matches the frontend viewer; box gains rot_y).
# --------------------------------------------------------------------------- #
def _node(nid, el, grade, dims_note, pages, assumed, reason, inst) -> dict:
    n = {
        "id": nid, "system": el.group if el.group in GROUP_ORDER else "other",
        "kind": el.primitive, "label": el.name, "grade": grade, "color": _color_for(grade),
        "opacity": 1.0, "source_pages": pages, "dims_note": dims_note,
        "assumed": assumed, "reason": reason,
        "cx": inst.x, "cy": inst.y, "cz": inst.z, "rot_y": inst.rot_y_deg,
    }
    if el.primitive == "cylinder":
        n.update({"shape": "cylinder", "radius": min(el.size_x, el.size_z) / 2, "height": el.size_y})
    else:
        n.update({"shape": "box", "sx": el.size_x, "sy": el.size_y, "sz": el.size_z})
    return n


# --------------------------------------------------------------------------- #
# Helpers.
# --------------------------------------------------------------------------- #
def _load_assemblies(document_id: str) -> list[dict]:
    out = []
    for a in db.get_assemblies(document_id):
        row = a["assembly"]
        out.append({
            "name": row["name"], "category": row["category"], "grade": row["grade"],
            "count": row["count"], "status": row["status"],
            "dimensions": _json(row["dims_json"], []),
            "missing_dims": _json(row["missing_json"], []),
            "sources": [{"page_index": s["page_index"]} for s in a["sources"]],
        })
    return out


def _looks_like_oht(assemblies: list[dict]) -> bool:
    names = " ".join(a["name"].lower() for a in assemblies)
    return ("container" in names or "staging" in names) and "column" in names


def _gad_image_path(document_id: str) -> Optional[str]:
    sheets = db.get_document_sheets(document_id)
    gad = next((s for s in sheets if (s["role"] or "") == "general_arrangement"), None)
    gad = gad or (sheets[0] if sheets else None)
    return gad["image_path"] if gad else None


def _dims(a: dict) -> dict[str, float]:
    return {(d.get("name") or "").lower(): float(d["value_mm"]) for d in a.get("dimensions", [])
            if d.get("value_mm") is not None}


def _get(dims: dict[str, float], *keys: str) -> Optional[float]:
    for k in keys:
        for name, v in dims.items():
            if k in name:
                return v
    return None


def _box_size(a: dict) -> tuple[float, float, float, list[str]]:
    """Deterministic bounding box from figured dims; missing axes flagged."""
    d = _dims(a)
    length = _get(d, "length", "span", "diameter")
    width = _get(d, "width", "base_width", "diameter")
    height = _get(d, "height", "depth", "clear_height", "staging")
    thick = _get(d, "thickness")
    assumed: list[str] = []
    sx = length or thick or width or 2000.0
    if not length and not thick:
        assumed.append("x")
    sz = width or thick or length or 1500.0
    if not width and not thick:
        assumed.append("z")
    sy = height or thick or 700.0
    if not height and not thick:
        assumed.append("y")
    return abs(sx), abs(sy), abs(sz), assumed


def _footprint(a: dict) -> float:
    sx, _, sz, _ = _box_size(a)
    return sx * sz


def _is_round(a: dict) -> bool:
    n = a["name"].lower()
    return any(k in n for k in ("column", "pier", "pile", "pipe", "circular", "tank"))


def _group_of(a: dict) -> str:
    n = a["name"].lower()
    if any(k in n for k in ("deck", "slab", "girder", "beam", "wearing", "approach", "carriageway")):
        return "superstructure"
    if any(k in n for k in ("abutment", "pier", "column", "wall", "staging", "return")):
        return "substructure"
    if any(k in n for k in ("footing", "foundation", "pile", "raft", "pcc", "leveling", "levelling")):
        return "foundation"
    if any(k in n for k in ("barrier", "railing", "parapet", "spout", "drain", "pipe", "ladder")):
        return "appurtenance"
    return "other"


def _dims_note(a: dict) -> str:
    parts = [f"{d['name'].replace('_', ' ')} {int(d['value_mm'])}" for d in a.get("dimensions", [])
             if d.get("value_mm") is not None]
    head = f"{a['name']}" + (f" · {a['grade']}" if a.get("grade") else "")
    if a.get("count", 1) > 1:
        head += f" · ×{a['count']}"
    return head + ((" — " + ", ".join(parts) + " mm") if parts else "")


def _pages(a: Optional[dict]) -> list[int]:
    if not a:
        return []
    return sorted({s["page_index"] for s in a.get("sources", []) if s.get("page_index") is not None})


def _fuzzy(by_name: dict[str, dict], name: str) -> Optional[dict]:
    nl = name.lower()
    for k, v in by_name.items():
        if nl in k.lower() or k.lower() in nl:
            return v
    return None


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "el"


def _json(raw: Any, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _param_str(params: list[dict], needle: str) -> Optional[str]:
    for p in params:
        if needle.lower() in (p.get("name") or "").lower():
            return p.get("value")
    return None
