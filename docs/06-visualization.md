# 06 · Visualization — Truth-3D + GenMedia garnish

> Numbering note: `05` is taken by the **Structure Mapper** ([05-structure-mapper.md](./05-structure-mapper.md)).
> This plan is a **renderer over that mapper's output**, so it lands as `06` and builds on it directly.

Reading these sheets is hard for a reason: a tender set stacks structure + container + access +
pipes + reinforcement + levels onto one A2, and scatters every element's definition across four
sheets (`BR3`'s level is on the GAD, its plan on DS-161/1, its reinforcement on DS-161/2). The goal
here is to **convert the drawing into representations a human actually understands** — a measurable
3D model plus clean 2D schematics — and, as garnish, a cinematic reveal and a layperson explainer.

---

## The one principle: two layers, never mixed

```
                          ┌───────────────── TRUTH LAYER (deterministic, measurable) ──────────────┐
Drawing PNG ──Gemini────► params_json + assemblies ──┬─► Three.js interactive 3D   (click any part │
  vision (read numbers)   (already built in 05)       ├─► clean 2D SVG schematics    → highlight on │
                                                      └─► BOQ quantities              the real sheet)│
                          └───────────────────────────────────────────────────────────────────────┘
       │
       └─ render a viewport still ──► Omni Flash ──► 10-s cinematic flythrough ──┐
          Nano Banana ──► villager "how water reaches you" explainer ────────────┴─ COMMS LAYER
                                                    (illustrative only · SynthID · human-review)
```

- **Truth layer** — deterministic geometry rendered from 05's `params_json`/`assemblies`. Every line
  traces to a figured dimension or table cell. This is what an engineer trusts and what the BOQ is
  computed from. It is the spine; it ships first.
- **Comms layer** — GenMedia. Memorable, cheap, and **decorative**: watermarked, human-reviewed,
  never dimension-bearing. It sits *on top of* the truth, never replaces it.

**Why the split is non-negotiable:** DeepMind's own model card says the image models, "for annotating
diagrams or representing complex data … may misinterpret information or produce factually incorrect
results." Generative pixels cannot be the thing you measure or hand a client. So we keep them strictly
in the communication role.

---

## The model source already exists (thanks to 05)

The Structure Mapper already emits everything the Truth-3D needs:

| Truth-3D needs | Source in 05 |
|---|---|
| staging height, container Ø + wall, levels (NGL→FSL), column/bracing/landing counts | `documents.params_json` |
| per-element geometry, grade, count, `status`, `sources` (page + view) | `assemblies` / `assembly_sources` |
| grade → color mapping (M30 container, M25 staging, M15 PCC) | `assemblies.grade` |
| what to *not* draw as firm (indicative / out-of-scope) | `assemblies.status`, `assembly_sources` |

**Delta to add:** a small `geometry_json` completeness pass so the renderer has an unambiguous set of
solids (column as cylinder Ø400 × staging-height; bracing ring at each RL; container cylinder
Ø4650 × 3000 + 200 wall; footing 2300×2300×400; helical stair from RISER 160 / TREAD 200). Missing
values stay **missing** (rendered as a gap + amber flag), never confabulated — same contract as 05.

---

## Generalized to ANY structure — the scene builder (shipped)

The first cut was tank-specific. A tender set can be a bridge, building, culvert, retaining wall —
so the 3D is **one-off / whole-project**, driven by the mapper's `assemblies`, not a hardcoded
typology. Two-thirds was already general: the Structure Mapper is whole-project, and the Three.js
viewer draws a **generic node list** (box/cylinder/tube), not a tank. Only the *builder* was
typology-bound. It now has two paths:

The builder dispatches on **typology** — "what to render in 3D" depends on the drawing's discipline:

- **Parametric path (`geometry.py`)** — a *detected* overhead water tank keeps its high-fidelity
  model (bracing rings at RLs, water fill to FSL, helical stair). Dispatched via `_looks_like_oht`.
- **Building massing path (`scene.py::_building_scene`)** — an *architectural* set (floor plans /
  elevations; detected via `_looks_like_building`) renders as a **stack of storeys**, not structural
  members. A massing pass reads the floor levels off the elevation + footprint off the plan grid and
  stacks a labelled plate per floor (basements below, roof on top); a params-only fallback derives
  floors from the storey counts if the read fails. *This exists because the structural extractor sees
  almost nothing in an architectural set — a building's "elements" are its floors, not its concrete.*
- **General scene path (`scene.py`)** — every other structure. Split of trust:
  - **Sizes = truth** — each assembly → a primitive sized from its figured dimensions; missing
    dims filled from the envelope and flagged `assumed`.
  - **Arrangement = inferred** — one Gemini pass reads the general-arrangement sheet and places each
    element in 3D (2 abutments at the span ends, deck spanning on top, footings below), with counts
    placed symmetrically. Always flagged "arrangement inferred from the GAD."
  - **Exploded fallback** — no API key, or `layout_confidence < 0.4` ⇒ every element drawn to scale
    as a labelled block. Never a blank screen.

`GET /api/documents/{id}/geometry` returns the same node schema for both paths (+ `rot_y` on boxes),
so the viewer is one component. Grades drive colour (M15→M40 ramp + steel); layer toggles group by
`superstructure | substructure | foundation | appurtenance`; floating labels show name + key dims;
click-any-part → source sheet. **Validated on the 50 KL OHT (parametric) and a Wardha minor-bridge
GAD/RCC set (assembled: deck on 2 abutments over footings).**

---

## The GenMedia models (research, July 2026)

| Model | ID | In → Out | Cost | Role here |
|---|---|---|---|---|
| **Gemini Omni Flash** | `gemini-omni-flash-preview` | text / image / video-ref → **video** | $0.10 / sec, ≤10 s | flythrough from the Three.js still |
| **Nano Banana Pro** | `gemini-3-pro-image-preview` | text / image → **image** | $0.134 / 1–2K (500 free/day) | villager explainer (better text/detail) |
| **Nano Banana 2 Lite** | `gemini-3.1-flash-lite-image` | text / image → **image** | $0.034 / 1K, ~4 s | cheap draft variants only |

- **Omni Flash** animates a still; conversational refinement via the Interactions API (context across
  ~3 sequential edits). Preview caveats: character/consistency **drifts on pans/scene changes**, no
  audio-ref uploads yet — so keep shots short and simple.
- **Nano Banana** is strong at subject consistency + legible in-image text, weak at diagrams/data
  accuracy. For the explainer we therefore **keep critical labels out of the generation** and overlay
  them deterministically in-app (esp. Hindi/Kannada script). All outputs carry an invisible SynthID
  watermark.

---

## Phase V1 — Truth-3D (the spine, ship first)

Procedural OHT rendered from `params_json` + `assemblies`. **No generative media in this phase.**

1. **Geometry generator** (`geometry_json` from 05's model): columns, bracing rings at each RL,
   container + top/bottom slab, cage ladder, footings, helical stair.
2. **Three.js viewer** in the workspace (new right-panel tab / fullscreen toggle):
   - **Layer toggles** — Structure · Container+Water · Access(stair/ladder) · Hydraulics · Levels.
     Toggling one system at a time is the actual cure for the "everything at once" confusion.
   - **RL water fill** — shade the container to FSL 562.50 with the 500 mm free board empty; label
     "50 KL". Answers "I can't picture it" instantly.
   - **Click part → provenance** — selecting a column/bracing highlights its region on the original
     sheet (via `assembly_sources`) and shows grade + dimensions + confidence. This is the trust rail.
   - **Grade coloring** — M30 / M25 / M15 as distinct hues; amber for low-confidence or `missing_dims`.
3. **2D schematics (SVG from the same model), supporting:**
   - **RL level-ladder** — NGL 545.50 → plinth → BR1..BR4 → LSL 559.50 → **FSL 562.50** as one gauge.
   - **Pipe-flow schematic** — inlet 100 → tank → outlet 100, overflow 150, drainout 100, with the
     legend the drawing omits; disambiguates the 7 identical chambers.

**✅ Demo-safe MVP ends here** — an interactive, measurable, source-traceable 3D + clean 2D, with zero
preview-API risk.

---

## Phase V2 — GenMedia garnish (only if V1 is solid)

Scoped to the two angles chosen: **cinematic flythrough** and **villager explainer**. (The report/hero
isometric is explicitly dropped.)

- **V2a · Omni cinematic flythrough.** Render the Three.js viewport to a still → Omni Flash → a 10-s
  reveal (camera rises past BR1→BR4, orbits the container, water fills to FSL). The demo closer; pairs
  with the Hindi-voice stretch.
  **Cut-line / fallback:** if Omni isn't clean in rehearsal, ship a **scripted Three.js camera orbit**
  — deterministic, zero API risk, visually 90% of the way there.
- **V2b · Villager / stakeholder explainer.** Nano Banana turns the hydraulic layout (chambers +
  colored spaghetti) into a friendly "how water reaches your village" illustration — the differentiated
  Impact-in-India story for the non-expert / site persona. Labels overlaid in-app, not generated.
  **Cut-line:** static, non-critical-path; skip freely if V1 or V2a runs long.

**Guardrails on every generated asset:** visible "Illustrative — not to scale" tag, SynthID retained,
human review before it appears in the demo.

---

## Cost & feasibility

A full demo run is pennies: images $0.034–0.13 each (500 Nano Banana Pro/day free on AI Studio), a
10-s Omni clip ≈ $1. **Cost is not the constraint — preview flakiness is**, which is why every
generative step has a deterministic fallback.

---

## Risk register

| # | Risk | Mitigation |
|---|------|-----------|
| 1 | Temptation to ship a one-call generative "3D-ish" image as the hero | It isn't measurable or traceable — loses the technical-depth moat. GenMedia is frosting; the parametric model is the cake. Spine-first is locked. |
| 2 | Omni preview instability (consistency drift, no scene-extend) | Short simple shots; deterministic Three.js orbit fallback on the critical path. |
| 3 | Image model garbles Hindi/Kannada in-image text | Generate without critical text; overlay labels deterministically in-app. |
| 4 | `params_json` incomplete for some element | Render a gap + amber flag; never confabulate (inherits 05's `missing_dims` contract). |
| 5 | A render mistaken for the sanctioned drawing | "Illustrative — not to scale" tag + SynthID on all comms-layer output. |

---

## Validation target (same 50 KL OHT set, DS-160/DS-161)

- Truth-3D reconstructs the tower from `params_json`: 4 × Ø400 columns, bracings at
  548.53/551.21/553.89/556.57, container Ø4650 × 3000 + 200 wall, water to FSL 562.50, footings
  2300×2300, helical stair (RISER 160 / TREAD 200) — grades colored M30/M25/M15.
- Click the container in 3D → highlights the reservoir table on p1 + the M30 reinforcement on p3.
- V2a produces a clean 10-s flythrough (or the deterministic orbit fallback fires).
