"""Pydantic schemas.

Two roles:
  1. LLM structured-output contracts (SheetIndex, ReinforcementSchedule) — passed as
     `response_schema` so Gemini returns validated JSON.
  2. API response shapes (ProjectOut, DocumentOut, SheetOut) — what the frontend reads.
"""
from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


# ---------------------------------------------------------------------------
# LLM structured-output contracts
# ---------------------------------------------------------------------------
class MaterialGrade(BaseModel):
    """One concrete grade and the elements it applies to. A list of these (not a freeform
    dict) so Gemini structured-output can represent it."""
    grade: str = Field(description="e.g. 'M35', 'M40', 'Fe-500', 'cover-75mm'")
    applies_to: list[str] = Field(default_factory=list, description="e.g. ['abutment','foundation']")


class SheetUnderstanding(BaseModel):
    """Title-block + high-level read of one sheet."""
    drawing_no: Optional[str] = Field(None, description="DWG NO from the title block")
    title: Optional[str] = Field(None, description="DWG TITLE, e.g. 'GAD OF MINOR BRIDGE'")
    revision: Optional[str] = Field(None, description="revision, e.g. 'R2'")
    sheet_no: Optional[str] = Field(None, description="e.g. '01 OF 01'")
    scale: Optional[str] = Field(None, description="sheet-level scale (often 'AS SHOWN')")
    discipline: Optional[str] = Field(None, description="GAD | RCC | LAYOUT | MISC | ...")
    summary: str = Field("", description="1-2 line human summary of what the sheet shows")
    notes: list[str] = Field(default_factory=list, description="general notes verbatim-ish")
    materials: list[MaterialGrade] = Field(
        default_factory=list,
        description="per-element concrete grades / rebar grade / cover when stated in the notes",
    )


class Element(BaseModel):
    """One titled view / block on a sheet — the spatial index unit."""
    kind: str = Field(description="section|plan|detail|schedule|notes|legend|key_plan|other")
    label: str = Field(description="the printed title, e.g. 'SECTION A-A'")
    scale: Optional[str] = Field(None, description="per-view scale, e.g. '1:75' (NOT sheet scale)")
    # normalized [x0,y0,x1,y1] in 0..1 fractions of the page (top-left origin); best-effort
    bbox_norm: Optional[list[float]] = None
    description: Optional[str] = Field(None, description="1 line on what the view shows")


class SheetIndex(BaseModel):
    """What one vision pass over a sheet returns."""
    understanding: SheetUnderstanding
    elements: list[Element] = Field(default_factory=list)


class RebarRow(BaseModel):
    bar_mark: str = Field(description="e.g. 'a1', 'd7', 's2'")
    diameter_mm: Optional[int] = Field(None, description="bar diameter in mm")
    spacing_mm: Optional[int] = Field(None, description="c/c spacing in mm; null if given as count")
    count: Optional[int] = Field(None, description="number of bars if given as 'x Nos.'; else null")
    placement: Optional[str] = Field(None, description="'c/c' | 'nos' | 'both side' | ...")
    segment_lengths_mm: list[int] = Field(default_factory=list, description="dims read off the SHAPE column")
    raw: str = Field("", description="verbatim cell text, for audit")
    confidence: float = Field(1.0, ge=0.0, le=1.0)


class ReinforcementSchedule(BaseModel):
    rows: list[RebarRow] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Agent pipeline contracts (A1 -> A2 -> A3 -> A4).  No inheritance / freeform dicts
# so each is a clean Gemini structured-output schema for the coerce calls.
# ---------------------------------------------------------------------------
class Dimension(BaseModel):
    name: str = Field(description="e.g. 'length', 'height', 'thickness'")
    value_mm: float = Field(description="the figured (written) dimension in mm")


class ExtractedItem(BaseModel):
    element: str = Field(description="e.g. 'Abutment wall (2 nos)'")
    category: str = Field(description="concrete | steel | formwork | other")
    grade: Optional[str] = Field(None, description="e.g. 'M35' for concrete, 'Fe-500' for steel")
    count: int = Field(1, description="number of identical instances")
    dimensions: list[Dimension] = Field(default_factory=list)
    rebar_marks: list[str] = Field(default_factory=list, description="schedule marks, for steel items")
    note: Optional[str] = None
    confidence: float = Field(1.0, ge=0.0, le=1.0)


class Extraction(BaseModel):
    """A1 Drawing Reader output — what physically exists in the selected region."""
    items: list[ExtractedItem] = Field(default_factory=list)
    summary: str = ""


class TakeoffLine(BaseModel):
    item: str = Field(description="e.g. 'Concrete M35 — Abutment wall'")
    spec: str = ""
    unit: str = Field(description="cum | kg | sqm | nos")
    quantity: float
    calc_note: str = Field("", description="the exact formula used, e.g. '0.7*11.4*12.1*2 = 236.9'")


class TakeoffResult(BaseModel):
    """A2 Quantity Surveyor output — quantities with auditable formulas."""
    lines: list[TakeoffLine] = Field(default_factory=list)


class RatedLine(BaseModel):
    item: str
    spec: str = ""
    unit: str
    quantity: float
    rate_inr: float = Field(description="unit rate in INR")
    amount_inr: float = Field(description="quantity * rate_inr")
    source: str = Field("", description="where the rate came from")
    calc_note: str = ""


class RatedBOQ(BaseModel):
    """A3 Rate Analyst output — quantities priced in INR from grounded rates."""
    lines: list[RatedLine] = Field(default_factory=list)


class RiskedLine(BaseModel):
    item: str
    spec: str = ""
    unit: str
    quantity: float
    rate_inr: float
    amount_inr: float
    risk_buffer_pct: float = Field(description="volatility/escalation buffer, %")
    buffered_amount_inr: float = Field(description="amount_inr * (1 + risk_buffer_pct/100)")
    source: str = ""


class RiskedBOQ(BaseModel):
    """A4 Bid Risk Analyzer output — final buffered BOQ."""
    lines: list[RiskedLine] = Field(default_factory=list)
    escalation_note: str = ""


# ---------------------------------------------------------------------------
# Structure Mapper contracts — the project-level element index that lets the
# estimate cost ELEMENTS (gathered across sheets) instead of one sheet.
# ---------------------------------------------------------------------------
class SheetRole(BaseModel):
    page_index: int
    role: str = Field(description="locator | general_arrangement | structural_detail | "
                                  "reinforcement | notes_legend | other")
    quantifiable: bool = Field(description="can any BOQ quantity come from this sheet?")
    contributes: list[str] = Field(default_factory=list,
                                   description="geometry | steel | grades | positions")


class ProjectParam(BaseModel):
    name: str = Field(description="e.g. 'Container inner diameter', 'Staging height'")
    value: str
    unit: str = ""


class AssemblySource(BaseModel):
    page_index: int
    view_label: str = Field("", description="which view/table on that sheet, e.g. 'SECTION A-A'")
    provides: str = Field("", description="geometry | reinforcement | grade")


class Assembly(BaseModel):
    """One physical element/assembly to be costed, fused from across the sheet set."""
    name: str = Field(description="e.g. 'Container wall', 'Raft footing', 'Staging column'")
    category: str = Field(description="concrete | steel | formwork | misc")
    grade: Optional[str] = Field(None, description="resolved from the notes, e.g. 'M30'")
    count: int = 1
    dimensions: list[Dimension] = Field(default_factory=list, description="fused, in mm")
    missing_dims: list[str] = Field(default_factory=list, description="dims still needed to cost it")
    status: str = Field(description="ready | missing_dims | out_of_scope")
    reason: Optional[str] = Field(
        None,
        description="short WHY for the status — for out_of_scope cite the note/reason it's excluded; "
                    "for missing_dims name the missing dimension(s)",
    )
    sources: list[AssemblySource] = Field(default_factory=list)
    note: Optional[str] = None
    confidence: float = Field(1.0, ge=0.0, le=1.0)


class ProjectStructure(BaseModel):
    """What the Structure Mapper fusion pass returns for a whole document."""
    location: str = Field("", description="project state + district for rate grounding, "
                                          "from the title block / employer / project name")
    sheet_roles: list[SheetRole] = Field(default_factory=list)
    params: list[ProjectParam] = Field(default_factory=list)
    assemblies: list[Assembly] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Scene layout — the TYPOLOGY-AGNOSTIC 3D pass (docs/06). The mapper's assemblies
# give the elements + figured sizes (truth); this pass places them in 3D from the
# general-arrangement drawing (inferred, flagged). Works for a tank, bridge, building…
# ---------------------------------------------------------------------------
class SceneInstance(BaseModel):
    """One placed copy of an element. World frame: mm, X = main horizontal axis
    (span/length), Y = up, Z = the other horizontal, origin at ground centre."""
    x: float = Field(description="centre X in mm")
    y: float = Field(description="centre Y in mm (vertical; ground = 0, below-ground negative)")
    z: float = Field(description="centre Z in mm")
    rot_y_deg: float = Field(0, description="rotation about the vertical axis, degrees")


class SceneElement(BaseModel):
    name: str = Field(description="MUST match one assembly name exactly")
    primitive: str = Field(description="box | cylinder")
    group: str = Field(description="superstructure | substructure | foundation | appurtenance | other")
    # axis-aligned bounding size in mm (before rot_y). Take from the element's figured
    # dimensions; where a dimension is missing, infer from the overall envelope and list
    # the inferred axis in assumed_axes.
    size_x: float
    size_y: float
    size_z: float
    assumed_axes: list[str] = Field(default_factory=list,
                                    description="axes whose size was inferred, not read (x|y|z)")
    instances: list[SceneInstance] = Field(default_factory=list,
                                           description="one per real count, placed symmetrically")
    confidence: float = Field(1.0, ge=0.0, le=1.0)


class SceneLayout(BaseModel):
    """LLM output: the whole structure arranged in 3D."""
    structure_type: str = Field(description="e.g. 'minor bridge', 'overhead water tank', 'building'")
    elements: list[SceneElement] = Field(default_factory=list)
    layout_confidence: float = Field(1.0, ge=0.0, le=1.0,
                                     description="how confident the overall arrangement is")
    notes: str = ""


# ---------------------------------------------------------------------------
# Building massing — the typology for architectural floor-plan sets. Its 3D is a
# STACK OF STOREYS (levels + footprint), not structural members.
# ---------------------------------------------------------------------------
class BuildingFloor(BaseModel):
    name: str = Field(description="e.g. 'Ground Floor', '1st Basement', '3rd Floor', 'Roof'")
    level_m: float = Field(description="finished floor level (RL) in METRES; ground ≈ 0, "
                                       "basements negative, upper floors positive")


class BuildingCore(BaseModel):
    present: bool = False
    x_m: float = Field(0, description="core centre X from building centre, metres")
    z_m: float = Field(0, description="core centre Z from building centre, metres")
    length_m: float = 0
    width_m: float = 0


class BuildingMassing(BaseModel):
    """LLM output: a multi-storey building reduced to a stack of floor plates."""
    footprint_length_m: float = Field(description="overall plan length in metres (from the grid)")
    footprint_width_m: float = Field(description="overall plan width in metres")
    floors: list[BuildingFloor] = Field(default_factory=list,
                                        description="every storey incl. basements, ground, floors, roof")
    core: Optional[BuildingCore] = Field(None, description="stair/lift core, if identifiable")
    confidence: float = Field(1.0, ge=0.0, le=1.0)
    notes: str = ""


# ---------------------------------------------------------------------------
# API response shapes
# ---------------------------------------------------------------------------
class SheetOut(BaseModel):
    id: str
    page_index: int
    image_url: str
    width_pt: Optional[float] = None
    height_pt: Optional[float] = None
    drawing_no: Optional[str] = None
    title: Optional[str] = None
    revision: Optional[str] = None
    sheet_no: Optional[str] = None
    scale: Optional[str] = None
    discipline: Optional[str] = None
    summary: Optional[str] = None
    notes: list[str] = Field(default_factory=list)
    material_spec: dict[str, Any] = Field(default_factory=dict)
    elements: list[dict[str, Any]] = Field(default_factory=list)


class DocumentOut(BaseModel):
    id: str
    filename: str
    page_count: int
    status: str
    digest: dict[str, Any] = Field(default_factory=dict)
    sheets: list[SheetOut] = Field(default_factory=list)


class ProjectOut(BaseModel):
    id: str
    name: str
    created_at: str
    sheet_url: Optional[str] = None
    documents: list[DocumentOut] = Field(default_factory=list)


class SheetLinkIn(BaseModel):
    url: str


class BoqLineOut(BaseModel):
    item: Optional[str] = None
    spec: Optional[str] = None
    unit: Optional[str] = None
    quantity: Optional[float] = None
    rate_inr: Optional[float] = None
    amount_inr: Optional[float] = None
    risk_buffer_pct: Optional[float] = None
    buffered_amount_inr: Optional[float] = None
    source: Optional[str] = None


class BoqRunOut(BaseModel):
    id: str
    sheet_id: str
    status: str
    region: Optional[dict[str, Any]] = None
    total_inr: Optional[float] = None
    buffered_total_inr: Optional[float] = None
    sheet_url: Optional[str] = None
    created_at: str
    lines: list[BoqLineOut] = Field(default_factory=list)


class EstimateRequest(BaseModel):
    # normalized [x0,y0,x1,y1] in 0..1 of the page (top-left origin); null = whole sheet
    region: Optional[list[float]] = None


# ---------------------------------------------------------------------------
# Element-anchored Q&A (Phase 1)
# ---------------------------------------------------------------------------
class AskIn(BaseModel):
    question: str


class MessageOut(BaseModel):
    id: str
    role: str            # user | assistant
    content: str
    created_at: str
