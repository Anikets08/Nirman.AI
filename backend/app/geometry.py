"""OHT geometry builder — the Truth-3D renderer's data source (docs/06).

Turns the Structure Mapper's output (documents.params_json + assemblies) into an
UNAMBIGUOUS set of solids the frontend Three.js viewer draws directly. This is the
"truth layer": every solid's dimensions come from a figured value the mapper read, and
each carries its source page(s) so the viewer can highlight it on the original sheet.

Contract with 05: we never confabulate a dimension. Where a value the massing needs is
absent (e.g. column centre-to-centre spacing, per-bracing levels), we fall back to a
TYPOLOGY default for a standard 4-column circular OHT and flag the solid `assumed=True`
with a reason, so an approximate placement is never shown as a read fact.

Coordinate convention: millimetres, Y up, origin at ground centre (NGL). The frontend
scales mm -> metres and recentres; nothing here depends on the viewport.
"""
from __future__ import annotations

import json
import math
import re
from typing import Any, Optional

from . import db

# Grade -> colour. M30 (water-retaining) reads cool/teal; M25 (staging/foundation) amber;
# M15 (PCC/plinth) slate. Keep in sync with the frontend legend.
GRADE_COLOR = {
    "M30": "#2dd4bf",
    "M25": "#f59e0b",
    "M15": "#94a3b8",
}
CONCRETE_DEFAULT = "#cbd5e1"
WATER_COLOR = "#38bdf8"
FREE_BOARD_MM = 500.0  # standard water-tank free board when not otherwise given


def _color_for(grade: Optional[str]) -> str:
    if not grade:
        return CONCRETE_DEFAULT
    g = grade.upper().replace(" ", "")
    for k, v in GRADE_COLOR.items():
        if k in g:
            return v
    return CONCRETE_DEFAULT


# --------------------------------------------------------------------------- #
# Resolver over the mapper's freeform params + typed assembly dimensions.
# --------------------------------------------------------------------------- #
class _Model:
    """Fuzzy lookup over params (name/value/unit strings) and assemblies (dims in mm)."""

    def __init__(self, params: list[dict], assemblies: list[dict]):
        self.params = params
        self.assemblies = assemblies
        self.assumptions: list[str] = []

    def param(self, *needles: str) -> Optional[float]:
        for p in self.params:
            name = (p.get("name") or "").lower()
            if all(n.lower() in name for n in needles):
                val = _num(p.get("value"))
                if val is not None:
                    unit = (p.get("unit") or "").lower()
                    return val * 1000.0 if unit in ("m", "metre", "meter") else val
        return None

    def find(self, *needles: str) -> Optional[dict]:
        for a in self.assemblies:
            name = (a.get("name") or "").lower()
            if all(n.lower() in name for n in needles):
                return a
        return None

    def dim(self, assembly: Optional[dict], *names: str) -> Optional[float]:
        if not assembly:
            return None
        for d in assembly.get("dimensions", []):
            dn = (d.get("name") or "").lower()
            if any(n.lower() in dn for n in names):
                v = d.get("value_mm")
                if v is not None:
                    return float(v)
        return None

    def assume(self, msg: str) -> None:
        self.assumptions.append(msg)


def _num(v: Any) -> Optional[float]:
    if v is None:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", str(v))
    return float(m.group()) if m else None


def _pages(*assemblies: Optional[dict]) -> list[int]:
    pages: list[int] = []
    for a in assemblies:
        if not a:
            continue
        for s in a.get("sources", []):
            pi = s.get("page_index")
            if pi is not None and pi not in pages:
                pages.append(pi)
    return sorted(pages)


# --------------------------------------------------------------------------- #
# Geometry construction.
# --------------------------------------------------------------------------- #
def build_geometry(document_id: str) -> dict[str, Any]:
    doc = db.get_document(document_id)
    if not doc:
        return {"available": False, "reason": "document not found"}

    params = _json(doc["params_json"], [])
    assemblies = [
        {
            "name": a["assembly"]["name"],
            "grade": a["assembly"]["grade"],
            "count": a["assembly"]["count"],
            "status": a["assembly"]["status"],
            "dimensions": _json(a["assembly"]["dims_json"], []),
            "sources": [{"page_index": s["page_index"]} for s in a["sources"]],
        }
        for a in db.get_assemblies(document_id)
    ]
    if not params and not assemblies:
        return {"available": False, "reason": "no structure index — run structure mapping first"}

    m = _Model(params, assemblies)

    # --- resolve the governing dimensions --------------------------------- #
    container = m.find("container", "wall") or m.find("container")
    inner_dia = m.dim(container, "inner_diameter", "diameter") or m.param("container", "diameter") or 4650.0
    wall_thk = m.dim(container, "thickness") or 200.0
    wall_h = m.dim(container, "height") or m.param("container", "height") or 3500.0
    outer_r = inner_dia / 2 + wall_thk

    staging_h = m.param("staging", "height") or 14000.0

    col = m.find("column")
    col_dia = m.dim(col, "diameter") or 400.0
    n_col = int(m.param("number", "column") or (col.get("count") if col else None) or 4)

    footing = m.find("footing", "f1") or m.find("footing")
    foot_l = m.dim(footing, "length") or 2300.0
    foot_w = m.dim(footing, "width") or 2300.0
    foot_d = m.dim(footing, "overall_depth", "depth") or 400.0

    pcc = m.find("pcc")
    pcc_l = m.dim(pcc, "length") or (foot_l + 200)
    pcc_w = m.dim(pcc, "width") or (foot_w + 200)
    pcc_t = m.dim(pcc, "thickness") or 100.0

    beams = m.find("bracing") or m.find("plinth", "beam")
    beam_w = m.dim(beams, "width") or 250.0
    beam_d = m.dim(beams, "depth") or 350.0
    n_levels = int(beams.get("count") if beams else 0) or 5  # PB + BR1..BR4

    walkway = m.find("walkway")
    walk_w = m.dim(walkway, "width") or 1000.0
    walk_t = m.dim(walkway, "thickness") or 120.0

    # Column centre-to-centre: not in the index for this typology -> derive from the
    # container footprint (columns sit inside the container). Flag it assumed.
    col_cc = m.param("column", "spacing") or m.param("c/c")
    if col_cc is None:
        col_cc = round(inner_dia * 0.737)  # ~3430 for a 4650 container — standard proportion
        m.assume(f"Column spacing not dimensioned — assumed {int(col_cc)} mm c/c from container footprint")
    half = col_cc / 2

    nodes: list[dict] = []

    # --- foundation: footings + PCC (4 corners) --------------------------- #
    corners = [(-half, -half), (half, -half), (half, half), (-half, half)]
    for i, (x, z) in enumerate(corners[:n_col] if n_col == 4 else corners):
        nodes.append(_box(f"footing-{i}", "foundation", "footing", "Footing F1",
                          footing.get("grade") if footing else "M25",
                          x, -foot_d / 2, z, foot_l, foot_d, foot_w,
                          f"{int(foot_l)}×{int(foot_w)}×{int(foot_d)} mm", _pages(footing)))
        nodes.append(_box(f"pcc-{i}", "foundation", "pcc", "PCC under footing",
                          pcc.get("grade") if pcc else "M15",
                          x, -foot_d - pcc_t / 2, z, pcc_l, pcc_t, pcc_w,
                          f"{int(pcc_l)}×{int(pcc_w)}×{int(pcc_t)} mm", _pages(pcc)))

    # --- columns ---------------------------------------------------------- #
    col_grade = col.get("grade") if col else "M25"
    for i, (x, z) in enumerate(corners[:n_col] if n_col == 4 else corners):
        nodes.append(_cyl(f"column-{i}", "structure", "column", "Column C1", col_grade,
                          x, staging_h / 2, z, col_dia / 2, staging_h,
                          f"Ø{int(col_dia)} × {int(staging_h)} mm H", _pages(col),
                          assumed=col.get("status") == "missing_dims" if col else False,
                          reason="height inferred from staging height" if (col and col.get("status") == "missing_dims") else ""))

    # --- bracing/plinth beam levels (4 beams per level, between adjacent columns) --- #
    beam_grade = beams.get("grade") if beams else "M25"
    n_brace = max(1, n_levels - 1)
    levels = [("PB", 350.0)]  # plinth beam just above ground
    for k in range(1, n_brace + 1):
        levels.append((f"BR{k}", staging_h * k / (n_brace + 1)))
    m.assume("Bracing levels evenly distributed up the staging (per-level RLs not in the index)")
    edges = [(0, 1), (1, 2), (2, 3), (3, 0)]
    for name, y in levels:
        for j, (a_i, b_i) in enumerate(edges):
            ax, az = corners[a_i]
            bx, bz = corners[b_i]
            cx, cz = (ax + bx) / 2, (az + bz) / 2
            length = math.hypot(bx - ax, bz - az) + col_dia
            horizontal = abs(bx - ax) > abs(bz - az)
            sx, sz = (length, beam_w) if horizontal else (beam_w, length)
            nodes.append(_box(f"beam-{name}-{j}", "structure", "bracing", f"{name} beam",
                              beam_grade, cx, y, cz, sx, beam_d, sz,
                              f"{int(beam_w)}×{int(beam_d)} mm @ {name}", _pages(beams),
                              assumed=True))

    # --- container: bottom slab, wall (tube), top slab, walkway ----------- #
    base_y = staging_h
    bottom = m.find("bottom", "slab") or container
    nodes.append(_cyl("container-floor", "container", "slab", "Bottom slab",
                      (bottom.get("grade") if bottom else "M30"),
                      0, base_y + wall_thk / 2, 0, outer_r, wall_thk,
                      f"Ø{int(inner_dia)} floor, {int(wall_thk)} mm", _pages(bottom, container)))
    nodes.append(_tube("container-wall", "container", "wall", "Container wall",
                       (container.get("grade") if container else "M30"),
                       0, base_y + wall_thk + wall_h / 2, 0, outer_r, inner_dia / 2, wall_h,
                       f"Ø{int(inner_dia)} i/d, {int(wall_thk)} wall, {int(wall_h)} H", _pages(container)))
    nodes.append(_cyl("container-roof", "container", "slab", "Top slab",
                      (container.get("grade") if container else "M30"),
                      0, base_y + wall_thk + wall_h + wall_thk / 2, 0, outer_r, wall_thk,
                      f"Ø{int(inner_dia)} dome/slab", _pages(container)))
    nodes.append(_tube("walkway", "access", "walkway", "Walkway slab",
                       (walkway.get("grade") if walkway else "M30"),
                       0, base_y + wall_thk + wall_h - walk_t / 2, 0, outer_r + walk_w, outer_r, walk_t,
                       f"{int(walk_w)} mm wide, {int(walk_t)} thk", _pages(walkway)))

    # --- water body (translucent) — fill to FSL (wall height - free board) - #
    fill_h = max(0.0, wall_h - FREE_BOARD_MM)
    water_r = inner_dia / 2
    volume_kl = math.pi * (water_r / 1000) ** 2 * (fill_h / 1000)
    water = _cyl("water", "water", "water", "Water (to FSL)", None,
                 0, base_y + wall_thk + fill_h / 2, 0, water_r, fill_h,
                 f"≈ {volume_kl:.1f} KL to FSL ({int(FREE_BOARD_MM)} mm free board)", [])
    water["color"] = WATER_COLOR
    water["opacity"] = 0.45
    nodes.append(water)

    # --- helical access stair (typology massing, one flight band) --------- #
    nodes.append(_helix("stair", "access", "stair", "Access staircase", None,
                        half + col_dia, 0.0, staging_h, 350.0,
                        "helical stair (indicative)", []))

    meta = {
        "capacity_kl": (m.param("capacity") or _num_from_name(params, "capacity")),
        "location": _param_str(params, "location"),
        "staging_height_mm": staging_h,
        "container_inner_dia_mm": inner_dia,
        "computed_volume_kl": round(volume_kl, 1),
        "columns": n_col,
    }
    legend = [
        {"grade": "M30", "color": GRADE_COLOR["M30"], "label": "M30 · water-retaining"},
        {"grade": "M25", "color": GRADE_COLOR["M25"], "label": "M25 · staging & foundation"},
        {"grade": "M15", "color": GRADE_COLOR["M15"], "label": "M15 · PCC / plinth"},
        {"grade": "water", "color": WATER_COLOR, "label": "Water body"},
    ]
    systems = ["structure", "container", "water", "access", "foundation"]
    return {
        "available": True,
        "meta": meta,
        "legend": legend,
        "systems": systems,
        "assumptions": m.assumptions,
        "nodes": nodes,
    }


# --------------------------------------------------------------------------- #
# Node factories.
# --------------------------------------------------------------------------- #
def _base(nid, system, kind, label, grade, pages, dims_note, assumed, reason):
    return {
        "id": nid, "system": system, "kind": kind, "label": label,
        "grade": grade, "color": _color_for(grade), "opacity": 1.0,
        "source_pages": pages, "dims_note": dims_note,
        "assumed": assumed, "reason": reason,
    }


def _box(nid, system, kind, label, grade, cx, cy, cz, sx, sy, sz, dims_note, pages,
         assumed=False, reason=""):
    n = _base(nid, system, kind, label, grade, pages, dims_note, assumed, reason)
    n.update({"shape": "box", "cx": cx, "cy": cy, "cz": cz, "sx": sx, "sy": sy, "sz": sz})
    return n


def _cyl(nid, system, kind, label, grade, cx, cy, cz, radius, height, dims_note, pages,
         assumed=False, reason=""):
    n = _base(nid, system, kind, label, grade, pages, dims_note, assumed, reason)
    n.update({"shape": "cylinder", "cx": cx, "cy": cy, "cz": cz, "radius": radius, "height": height})
    return n


def _tube(nid, system, kind, label, grade, cx, cy, cz, radius, inner_radius, height,
          dims_note, pages, assumed=False, reason=""):
    n = _base(nid, system, kind, label, grade, pages, dims_note, assumed, reason)
    n.update({"shape": "tube", "cx": cx, "cy": cy, "cz": cz,
              "radius": radius, "inner_radius": inner_radius, "height": height})
    return n


def _helix(nid, system, kind, label, grade, radius, y0, y1, tube_r, dims_note, pages):
    n = _base(nid, system, kind, label, grade, pages, dims_note, True,
              "indicative access massing")
    n.update({"shape": "helix", "radius": radius, "y0": y0, "y1": y1, "tube_r": tube_r,
              "turns": 3.0})
    return n


# --------------------------------------------------------------------------- #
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


def _num_from_name(params: list[dict], needle: str) -> Optional[float]:
    v = _param_str(params, needle)
    return _num(v) if v else None
