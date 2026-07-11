"""FastAPI app — Phase 0 spine: upload -> ingest -> persist -> read back.

Single-user hackathon shape: one default project. All AI is best-effort; with no Gemini
key the spine (render + persist + read back) still works end-to-end.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Optional

import fitz  # PyMuPDF
from fastapi import BackgroundTasks, FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import config, db, ingest, pipeline, qna, scene, structure
from . import sheets as gsheets
from .config import DEFAULT_PROJECT_NAME, DEFAULT_USER_ID, LLM_ENABLED, STORAGE_DIR
from .models import (AskIn, BoqLineOut, BoqRunOut, DocumentOut, EstimateRequest, MessageOut,
                     ProjectOut, SheetLinkIn, SheetOut)

app = FastAPI(title="construct.ai backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # local dev only
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/storage", StaticFiles(directory=str(STORAGE_DIR)), name="storage")


@app.on_event("startup")
def _startup() -> None:
    db.init_db()
    print(f"[startup] db ready · llm_enabled={LLM_ENABLED}")


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _json(s: Optional[str], default: Any) -> Any:
    if not s:
        return default
    try:
        return json.loads(s)
    except (json.JSONDecodeError, TypeError):
        return default


def _image_url(image_path: str) -> str:
    rel = Path(image_path).relative_to(STORAGE_DIR)
    return f"/storage/{rel.as_posix()}"


def _serialize_sheet(s, elements) -> SheetOut:
    return SheetOut(
        id=s["id"],
        page_index=s["page_index"],
        image_url=_image_url(s["image_path"]),
        width_pt=s["width_pt"],
        height_pt=s["height_pt"],
        drawing_no=s["drawing_no"],
        title=s["title"],
        revision=s["revision"],
        sheet_no=s["sheet_no"],
        scale=s["scale"],
        discipline=s["discipline"],
        summary=s["summary"],
        notes=_json(s["notes_json"], []),
        material_spec=_json(s["material_json"], {}),
        elements=[
            {
                "id": e["id"],
                "kind": e["kind"],
                "label": e["label"],
                "scale": e["scale"],
                "bbox": _json(e["bbox_json"], None),
                "description": e["description"],
                "data": _json(e["data_json"], None),
                "confidence": e["confidence"],
            }
            for e in elements
        ],
    )


def _load_document(doc_id: str) -> Optional[DocumentOut]:
    with db.connect() as conn:
        d = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        if not d:
            return None
        sheets = conn.execute(
            "SELECT * FROM sheets WHERE document_id = ? ORDER BY page_index", (doc_id,)
        ).fetchall()
        out_sheets: list[SheetOut] = []
        for s in sheets:
            els = conn.execute(
                "SELECT * FROM sheet_elements WHERE sheet_id = ? ORDER BY created_at", (s["id"],)
            ).fetchall()
            out_sheets.append(_serialize_sheet(s, els))
    return DocumentOut(
        id=d["id"], filename=d["filename"], page_count=d["page_count"], status=d["status"],
        digest=_json(d["digest_json"], {}), sheets=out_sheets,
    )


# ---------------------------------------------------------------------------
# routes
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "llm_enabled": LLM_ENABLED}


@app.get("/api/project", response_model=ProjectOut)
def get_project() -> ProjectOut:
    """Full workspace read-back — the resumability proof."""
    proj = db.get_or_create_default_project(DEFAULT_USER_ID, DEFAULT_PROJECT_NAME)
    data = db.load_project_full(proj["id"])
    docs: list[DocumentOut] = []
    for d in data.get("documents", []):
        drow = d["document"]
        out_sheets = [_serialize_sheet(sd["sheet"], sd["elements"]) for sd in d["sheets"]]
        docs.append(DocumentOut(
            id=drow["id"], filename=drow["filename"], page_count=drow["page_count"],
            status=drow["status"], digest=_json(drow["digest_json"], {}), sheets=out_sheets,
        ))
    return ProjectOut(
        id=proj["id"], name=proj["name"], created_at=proj["created_at"],
        sheet_url=proj["sheet_url"], documents=docs,
    )


# ---------------------------------------------------------------------------
# Google Sheets connection (user pastes their own sheet link; stored per project)
# ---------------------------------------------------------------------------
@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    proj = db.get_or_create_default_project(DEFAULT_USER_ID, DEFAULT_PROJECT_NAME)
    return {
        "sa_email": config.sa_client_email(),        # who to share the sheet with
        "creds_ready": config.SHEETS_CREDS_READY,     # is sa.json present
        "sheet_url": proj["sheet_url"],
        "sheet_id": proj["sheet_id"],
    }


@app.post("/api/settings/sheet")
def connect_sheet(body: SheetLinkIn) -> dict[str, Any]:
    sheet_id = gsheets.parse_sheet_id(body.url)
    if not sheet_id:
        raise HTTPException(400, "Could not read a Google Sheet id from that link.")
    proj = db.get_or_create_default_project(DEFAULT_USER_ID, DEFAULT_PROJECT_NAME)
    db.set_project_sheet(proj["id"], body.url.strip(), sheet_id)
    return {"sheet_url": body.url.strip(), "sheet_id": sheet_id}


@app.post("/api/documents", response_model=DocumentOut)
async def upload_document(file: UploadFile, background: BackgroundTasks) -> DocumentOut:
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Please upload a PDF file.")

    proj = db.get_or_create_default_project(DEFAULT_USER_ID, DEFAULT_PROJECT_NAME)
    doc_id = db.new_id()
    pdf_path = STORAGE_DIR / f"{doc_id}.pdf"

    data = await file.read()
    pdf_path.write_bytes(data)

    try:
        with fitz.open(pdf_path) as fdoc:
            page_count = fdoc.page_count
    except Exception as e:  # noqa: BLE001
        pdf_path.unlink(missing_ok=True)
        raise HTTPException(400, f"Could not read PDF: {e}")

    db.create_document(proj["id"], file.filename, str(pdf_path), page_count, doc_id=doc_id)
    # Ingest after the response is sent; frontend polls GET /api/documents/{id}.
    background.add_task(ingest.process_document, doc_id, str(pdf_path))

    doc = _load_document(doc_id)
    assert doc is not None
    return doc


@app.get("/api/documents/{doc_id}", response_model=DocumentOut)
def get_document(doc_id: str) -> DocumentOut:
    doc = _load_document(doc_id)
    if doc is None:
        raise HTTPException(404, "document not found")
    return doc


# ---------------------------------------------------------------------------
# Phase 1 — element-anchored Q&A
# ---------------------------------------------------------------------------
@app.get("/api/elements/{element_id}/messages", response_model=list[MessageOut])
def get_element_messages(element_id: str) -> list[MessageOut]:
    if db.get_element(element_id) is None:
        raise HTTPException(404, "element not found")
    return [
        MessageOut(id=m["id"], role=m["role"], content=m["content"], created_at=m["created_at"])
        for m in db.get_element_messages(element_id)
    ]


@app.post("/api/elements/{element_id}/ask", response_model=MessageOut)
async def ask_element(element_id: str, body: AskIn) -> MessageOut:
    element = db.get_element(element_id)
    if element is None:
        raise HTTPException(404, "element not found")
    if not LLM_ENABLED:
        raise HTTPException(400, "Q&A requires a GEMINI_API_KEY in backend/.env.")
    question = (body.question or "").strip()
    if not question:
        raise HTTPException(400, "empty question")

    sheet = db.get_sheet(element["sheet_id"])
    doc = db.get_document(sheet["document_id"]) if sheet else None
    if not sheet or not doc:
        raise HTTPException(404, "sheet/document not found")

    history = [dict(m) for m in db.get_element_messages(element_id)]
    db.add_message(sheet["id"], element_id, "user", question)
    elements = db.get_sheet_elements(sheet["id"])
    # The project element index (Structure Mapper) — figured dims + grades fused across ALL
    # sheets, so a dimension-poor view (elevation/section) can still answer "how much".
    params = _json(doc["params_json"], [])
    assemblies = [
        {"name": r["assembly"]["name"], "category": r["assembly"]["category"],
         "grade": r["assembly"]["grade"], "count": r["assembly"]["count"],
         "status": r["assembly"]["status"], "dimensions": _json(r["assembly"]["dims_json"], [])}
        for r in db.get_assemblies(doc["id"])
    ]
    try:
        text = await qna.answer(doc["path"], sheet, element, elements, question, history,
                                params, assemblies)
    except Exception as e:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        raise HTTPException(502, f"Q&A failed: {e}")
    saved = db.add_message(sheet["id"], element_id, "assistant", text)
    return MessageOut(id=saved["id"], role="assistant", content=text,
                      created_at=saved["created_at"])


# ---------------------------------------------------------------------------
# Phase 2 — the 5-agent estimation pipeline (SSE)
# ---------------------------------------------------------------------------
def _sse(obj: Any) -> str:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n"


def _region_png(doc_row, sheet_row, region: Optional[list[float]]) -> bytes:
    """Region crop at hi-res, or the already-rendered whole-page PNG."""
    if region:
        return ingest._crop_png(doc_row["path"], sheet_row["page_index"], region)
    return Path(sheet_row["image_path"]).read_bytes()


def _sheet_context(sheet_row) -> dict[str, Any]:
    """Feed the ingest index into the pipeline: grades + already-transcribed schedule rows."""
    schedule_rows: list[Any] = []
    for e in db.get_sheet_elements(sheet_row["id"]):
        if e["kind"] == "schedule":
            schedule_rows.extend(_json(e["data_json"], []) or [])
    return {
        "title": sheet_row["title"],
        "discipline": sheet_row["discipline"],
        "material_spec": _json(sheet_row["material_json"], {}),
        "notes": _json(sheet_row["notes_json"], []),
        "schedule_rows": schedule_rows,
    }


@app.post("/api/sheets/{sheet_id}/estimate")
async def estimate(sheet_id: str, req: Optional[EstimateRequest] = None) -> StreamingResponse:
    sheet = db.get_sheet(sheet_id)
    if not sheet:
        raise HTTPException(404, "sheet not found")
    doc = db.get_document(sheet["document_id"])
    if not doc:
        raise HTTPException(404, "document not found")
    if not LLM_ENABLED:
        raise HTTPException(400, "Estimation requires a GEMINI_API_KEY in backend/.env.")

    region = req.region if req else None
    crop = _region_png(doc, sheet, region)
    ctx = _sheet_context(sheet)
    run_id = db.create_boq_run(sheet_id, region)

    async def gen():
        yield _sse({"type": "run_start", "run_id": run_id,
                    "agents": [{"id": a, "name": n} for a, n in pipeline.AGENTS]})
        try:
            async for event in pipeline.run_pipeline(crop, ctx, region):
                if event["type"] == "result":
                    # A5 Sheets Writer — persist now; live gspread write lands in Phase 3.
                    yield _sse({"type": "agent_start", "agent": "A5", "name": "Sheets Writer"})
                    for line in event["risked"]["lines"]:
                        db.add_boq_line(run_id, line)
                    db.finish_boq_run(run_id, "done", event["total_inr"],
                                      event["buffered_total_inr"], None)
                    yield _sse({"type": "agent_done", "agent": "A5", "name": "Sheets Writer",
                                "run_id": run_id, "sheet_url": None,
                                "total_inr": event["total_inr"],
                                "buffered_total_inr": event["buffered_total_inr"]})
                    yield _sse({"type": "complete", "run_id": run_id,
                                "total_inr": event["total_inr"],
                                "buffered_total_inr": event["buffered_total_inr"]})
                else:
                    yield _sse(event)
        except Exception as e:  # noqa: BLE001
            import traceback
            traceback.print_exc()
            db.finish_boq_run(run_id, "error")
            yield _sse({"type": "error", "message": str(e)})

    return StreamingResponse(
        gen(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# ---------------------------------------------------------------------------
# Structure Mapper — project element index
# ---------------------------------------------------------------------------
@app.post("/api/documents/{doc_id}/build_structure")
async def build_structure(doc_id: str) -> dict[str, Any]:
    doc = db.get_document(doc_id)
    if not doc:
        raise HTTPException(404, "document not found")
    if not LLM_ENABLED:
        raise HTTPException(400, "Structure mapping requires a GEMINI_API_KEY.")
    return await structure.build_structure(doc_id)


@app.post("/api/documents/{doc_id}/estimate")
async def estimate_project(doc_id: str) -> StreamingResponse:
    """Project-level BOQ: cost every `ready` assembly, then A5 writes a live Google Sheet."""
    doc = db.get_document(doc_id)
    if not doc:
        raise HTTPException(404, "document not found")
    if not LLM_ENABLED:
        raise HTTPException(400, "Estimation requires a GEMINI_API_KEY.")
    sheet_rows = db.get_document_sheets(doc_id)
    if not sheet_rows:
        raise HTTPException(400, "document has no sheets")

    ready = []
    for a in db.get_assemblies(doc_id):
        r = a["assembly"]
        # cost the primary quantity categories; skip 'misc' (earthing plates, etc.)
        if r["status"] == "ready" and r["category"] in ("concrete", "steel", "formwork"):
            ready.append({"name": r["name"], "category": r["category"], "grade": r["grade"],
                          "count": r["count"], "dimensions": _json(r["dims_json"], [])})
    if not ready:
        raise HTTPException(400, "No costable assemblies — run structure mapping first.")

    params = _json(doc["params_json"], [])
    title = f"BOQ · {doc['filename']}"
    proj = db.get_project(doc["project_id"])
    sheet_id = (proj["sheet_id"] if proj else None) or config.GOOGLE_SHEET_ID or None
    run_id = db.create_boq_run(sheet_rows[0]["id"], None)  # anchor on the first sheet

    # rate-grounding region + transcribed rebar schedules (for A2 steel takeoff)
    location = next((str(p.get("value", "")) for p in params
                     if str(p.get("name", "")).lower() in ("location", "region", "state")), "")
    schedules = []
    for s in sheet_rows:
        for e in db.get_sheet_elements(s["id"]):
            if e["kind"] == "schedule" and e["data_json"]:
                rows = _json(e["data_json"], [])
                if rows:
                    schedules.append({"page_index": s["page_index"], "rows": rows})

    async def gen():
        yield _sse({"type": "run_start", "run_id": run_id,
                    "agents": [{"id": a, "name": n} for a, n in pipeline.AGENTS]})
        try:
            async for event in pipeline.run_project_pipeline(
                    ready, params, doc["filename"], schedules, location):
                if event["type"] == "result":
                    yield _sse({"type": "agent_start", "agent": "A5", "name": "Sheets Writer"})
                    lines = event["risked"]["lines"]
                    for line in lines:
                        db.add_boq_line(run_id, line)
                    meta = {"Project": "Nirman.AI", "Drawing": doc["filename"],
                            "Generated": db.now_iso()}
                    for p in params[:8]:
                        meta[str(p.get("name"))] = f"{p.get('value')} {p.get('unit', '')}".strip()
                    url = gsheets.try_write_boq(sheet_id, title, meta, lines,
                                                event["total_inr"], event["buffered_total_inr"])
                    db.finish_boq_run(run_id, "done", event["total_inr"],
                                      event["buffered_total_inr"], url)
                    yield _sse({"type": "agent_done", "agent": "A5", "name": "Sheets Writer",
                                "run_id": run_id, "sheet_url": url,
                                "total_inr": event["total_inr"],
                                "buffered_total_inr": event["buffered_total_inr"]})
                    yield _sse({"type": "complete", "run_id": run_id, "sheet_url": url,
                                "total_inr": event["total_inr"],
                                "buffered_total_inr": event["buffered_total_inr"]})
                else:
                    yield _sse(event)
        except Exception as e:  # noqa: BLE001
            import traceback
            traceback.print_exc()
            db.finish_boq_run(run_id, "error")
            yield _sse({"type": "error", "message": str(e)})

    return StreamingResponse(
        gen(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.get("/api/documents/{doc_id}/structure")
def get_structure(doc_id: str) -> dict[str, Any]:
    doc = db.get_document(doc_id)
    if not doc:
        raise HTTPException(404, "document not found")
    sheets = db.get_document_sheets(doc_id)
    assemblies = []
    for a in db.get_assemblies(doc_id):
        row = a["assembly"]
        assemblies.append({
            "name": row["name"], "category": row["category"], "grade": row["grade"],
            "count": row["count"], "status": row["status"], "confidence": row["confidence"],
            "reason": row["reason"], "note": row["note"],
            "dimensions": _json(row["dims_json"], []),
            "missing_dims": _json(row["missing_json"], []),
            "sources": [
                {"page_index": s["page_index"], "view_label": s["view_label"],
                 "provides": s["provides"]}
                for s in a["sources"]
            ],
        })
    return {
        "params": _json(doc["params_json"], []),
        "sheet_roles": [{"page_index": s["page_index"], "discipline": s["discipline"],
                         "role": s["role"]} for s in sheets],
        "assemblies": assemblies,
    }


@app.get("/api/documents/{doc_id}/geometry")
def get_geometry(doc_id: str) -> dict[str, Any]:
    """Truth-3D scene (docs/06): a detected water tank uses the parametric builder;
    any other structure is arranged from its element index (assembled, else exploded)."""
    return scene.build_scene(doc_id)


def _boq_run_out(data: dict[str, Any]) -> BoqRunOut:
    r = data["run"]
    cols = ("item", "spec", "unit", "quantity", "rate_inr", "amount_inr",
            "risk_buffer_pct", "buffered_amount_inr", "source")
    return BoqRunOut(
        id=r["id"], sheet_id=r["sheet_id"], status=r["status"],
        region=_json(r["region_json"], None), total_inr=r["total_inr"],
        buffered_total_inr=r["buffered_total_inr"], sheet_url=r["sheet_url"],
        created_at=r["created_at"],
        lines=[BoqLineOut(**{k: line[k] for k in cols}) for line in data["lines"]],
    )


@app.get("/api/documents/{doc_id}/latest_boq", response_model=Optional[BoqRunOut])
def latest_boq(doc_id: str) -> Optional[BoqRunOut]:
    """Most recent completed BOQ for a document, so the panel restores it on reload.
    Returns null when the document has never been estimated."""
    data = db.get_latest_boq_run_for_document(doc_id)
    return _boq_run_out(data) if data else None


@app.get("/api/boq_runs/{run_id}", response_model=BoqRunOut)
def get_boq_run(run_id: str) -> BoqRunOut:
    data = db.get_boq_run(run_id)
    if not data:
        raise HTTPException(404, "run not found")
    return _boq_run_out(data)


@app.post("/api/boq_runs/{run_id}/push")
def push_boq_to_sheet(run_id: str) -> dict[str, Any]:
    """Write an existing run's BOQ into the connected Google Sheet (populate-later)."""
    data = db.get_boq_run(run_id)
    if not data:
        raise HTTPException(404, "run not found")
    if not config.SHEETS_CREDS_READY:
        raise HTTPException(400, "Google Sheets isn't set up on the server (sa.json missing).")
    run = data["run"]
    sheet = db.get_sheet(run["sheet_id"])
    doc = db.get_document(sheet["document_id"]) if sheet else None
    proj = db.get_project(doc["project_id"]) if doc else None
    sheet_id = (proj["sheet_id"] if proj else None) or config.GOOGLE_SHEET_ID or None
    if not sheet_id:
        raise HTTPException(400, "No Google Sheet connected — connect one first.")

    lines = [dict(l) for l in data["lines"]]
    params = _json(doc["params_json"], []) if doc else []
    meta = {"Project": "Nirman.AI", "Drawing": doc["filename"] if doc else "",
            "Generated": db.now_iso()}
    for p in params[:8]:
        meta[str(p.get("name"))] = f"{p.get('value')} {p.get('unit', '')}".strip()
    title = f"BOQ · {doc['filename']}" if doc else "BOQ"
    url = gsheets.try_write_boq(sheet_id, title, meta, lines,
                                run["total_inr"] or 0, run["buffered_total_inr"] or 0)
    if not url:
        raise HTTPException(502, "Sheet write failed — is the sheet shared with the service "
                                 "account as Editor?")
    db.finish_boq_run(run_id, "done", run["total_inr"], run["buffered_total_inr"], url)
    return {"sheet_url": url}
