# 05 · Structure Mapper & Project-Level Estimate

This extends the Phase-2 pipeline. It exists because of a failure we hit in testing: running the
estimate on a **layout sheet** produced a confident but wrong BOQ (fabricated fencing/cabin lines),
because the structural quantities live on *other* sheets.

## The core insight: cost elements, not sheets

A tender set is **one project described redundantly across sheets, split by role.** A single physical
element — e.g. an overhead-tank container — has its *plan* on one sheet, its *section/levels* on the
GAD, its *grade* in the notes, and its *reinforcement* in a schedule on a fourth. So the unit of
costing is a physical **element/assembly**, and its data is fragmented across sheets by design.
Estimating one sheet in isolation is structurally guaranteed to be incomplete.

## The Structure Mapper (`app/structure.py`)

Runs once after per-sheet ingest (and is re-runnable via `POST /api/documents/{id}/build_structure`).
Produces a **project element index**:

1. **Sheet role classification** — each sheet → `locator | general_arrangement | structural_detail |
   reinforcement | notes_legend | other`, with a `quantifiable` flag. A first guess comes from the
   discipline; the fusion pass finalizes it. Layout/key-plan/legend/notes ⇒ not quantifiable.
2. **Vision read of quantifiable sheets** — each such sheet is read for concrete/steel/formwork
   members and their **figured** (written) dimensions (never scaled).
3. **Fusion** — one call consolidates everything into `assemblies`: one entry per physical element,
   with `grade` resolved from the notes, `count`, fused `dimensions`, `missing_dims`, per-element
   `sources` (`page_index` + view + what it provided), and `status`:
   - `ready` — enough dimensions to compute a quantity
   - `missing_dims` — surfaced, never confabulated
   - `out_of_scope` — things the drawing marks separate/indicative (e.g. boundary fencing "approved
     separately")

   Each element also carries a **`reason`** — a short WHY for its status, so an ignore is never a
   black box: `out_of_scope` cites the actual basis ("layout note: approved separately", "shown as
   indicative"), `missing_dims` names the missing dimension ("height of columns").

It also extracts project-level **params** (from GAD "details/reservoir/bracings" tables or notes —
staging height, container diameter, wall thickness, levels, column/bracing counts) and the project
**location** (state + district, from the title block) — used to ground rates to the right state SSR.

### Data model (SQLite)

- `sheets.role`
- `documents.params_json`
- `assemblies(name, category, grade, count, dims_json, missing_json, status, note, confidence)`
- `assembly_sources(assembly_id, sheet_id, page_index, view_label, provides)`

## Project-level estimate

`POST /api/documents/{id}/estimate` (SSE) costs **all `ready` assemblies** (skipping `misc`):
A1 Element Assembly (from the index) → A2 Quantity Surveyor (code execution) → A3 Rate Analyst
(Google Search) → A4 Bid Risk Analyzer → A5 Sheets Writer. The per-sheet estimate route remains for
region-scoped drill-down. Persists a `boq_run` + `boq_lines`.

- **A2 also computes Fe-500 reinforcement steel (kg)** from the transcribed rebar schedules + member
  dimensions (schedule-driven where mappable; standard kg/cum densities otherwise), so the BOQ isn't
  concrete-only.
- **A3 grounds rates to the project's state SSR** using the extracted `location` (e.g. "MP PWD SOR"
  for a Madhya Pradesh job), not a hard-coded region.

The UI surfaces this as a **project-level drawer** ("Project BOQ · whole drawing set") opened from the
header — separate from the per-sheet index panel — making clear the estimate is one-off/project-wide.

### Validation (50 KL OHT set, DS-160/DS-161)

- Roles: p0 LAYOUT→locator, p1→general_arrangement, p2→structural_detail, p3→reinforcement.
- Container Wall correctly **M30** with geometry fused across p1+p3; Columns/Footings/Beams **M25**;
  Plinth Protection **M15**. Chain fencing + security cabin correctly `out_of_scope`.
- BOQ ≈ ₹5.8L → buffered ₹6.1L, dominated by real structure (Container 10.67 cum, Columns 8.17 cum…).

## Google Sheets export (user-connected)

A service account has **no Drive quota**, so it cannot create files in a consumer account. Instead:

- The BOQ always lives **in the app**.
- To also push to Sheets, the user connects **their own** sheet via an in-app modal: it shows the
  service-account email (`GET /api/settings`) to share the sheet with as Editor, and takes the pasted
  link (`POST /api/settings/sheet` → parsed id stored on the project).
- A5 writes a **fresh tab per run** into that sheet; `POST /api/boq_runs/{id}/push` populates a sheet
  connected *after* a run. Missing creds/sheet ⇒ graceful no-op (BOQ still in-app).
