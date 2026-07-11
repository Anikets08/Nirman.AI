import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, getGeometry, type DocumentT, type Element, type Geometry, type Project, type Sheet } from "../api";
import { CanvasViewer } from "../components/CanvasViewer";
import { ModelViewer } from "../components/ModelViewer";
import { UnderstandingPanel } from "../components/UnderstandingPanel";
import { ElementChat } from "../components/ElementChat";
import { EstimatePanel } from "../components/EstimatePanel";
import { DocumentChooser } from "../components/DocumentChooser";
import { ResizeHandle } from "../components/ResizeHandle";
import { Wordmark } from "../landing/Logo";

const STATUS_LABEL: Record<string, string> = {
  processing: "Processing…",
  ready: "Ready",
  error: "Error",
  uploaded: "Uploaded",
};

// Resizable side-panel bounds (px).
const LEFT = { min: 200, max: 420, def: 264 };
const RIGHT = { min: 300, max: 560, def: 380 };

// Read a persisted panel width, falling back to the default if absent / out of range.
function storedWidth(key: string, b: { min: number; max: number; def: number }): number {
  const v = Number(localStorage.getItem(key));
  return Number.isFinite(v) && v >= b.min && v <= b.max ? v : b.def;
}

// Best element on a sheet for a 3D part's label (assembly name) — token overlap score.
function matchElement(elements: Element[], label: string): Element | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ");
  const toks = norm(label).split(/\s+/).filter((t) => t.length > 2);
  if (!toks.length) return null;
  let best: { el: Element; score: number } | null = null;
  for (const el of elements) {
    const hay = norm(`${el.label} ${el.description ?? ""} ${el.kind}`);
    const score = toks.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { el, score };
  }
  return best?.el ?? null;
}

export function Workspace() {
  const [project, setProject] = useState<Project | null>(null);
  const [llmEnabled, setLlmEnabled] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showEstimate, setShowEstimate] = useState(false);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"sheet" | "model">("sheet");
  const [leftWidth, setLeftWidth] = useState(() => storedWidth("nirman.leftW", LEFT));
  const [rightWidth, setRightWidth] = useState(() => storedWidth("nirman.rightW", RIGHT));
  const [geom, setGeom] = useState<Geometry | null>(null);
  const [geomDocId, setGeomDocId] = useState<string | null>(null);
  const [geomLoading, setGeomLoading] = useState(false);
  const polling = useRef<Set<string>>(new Set());
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => localStorage.setItem("nirman.leftW", String(leftWidth)), [leftWidth]);
  useEffect(() => localStorage.setItem("nirman.rightW", String(rightWidth)), [rightWidth]);

  // The drawing whose sheets fill the left rail and feed the 3D / BOQ views.
  const activeDoc = useMemo<DocumentT | null>(
    () => project?.documents.find((d) => d.id === activeDocId) ?? project?.documents[0] ?? null,
    [project, activeDocId],
  );

  const allSheets = useMemo<Sheet[]>(
    () => (project?.documents ?? []).flatMap((d) => d.sheets),
    [project],
  );
  const selected = allSheets.find((s) => s.id === selectedId) ?? null;
  const selectedElement =
    selected?.elements.find((e) => e.id === selectedElementId) ?? null;

  // Selected element's bbox (PDF points) -> page fractions for the canvas overlay.
  const highlight = useMemo<[number, number, number, number] | null>(() => {
    const b = selectedElement?.bbox;
    const w = selected?.width_pt;
    const h = selected?.height_pt;
    if (!b || b.length !== 4 || !w || !h) return null;
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const fx0 = clamp(b[0] / w);
    const fy0 = clamp(b[1] / h);
    const fx1 = clamp(b[2] / w);
    const fy1 = clamp(b[3] / h);
    return [Math.min(fx0, fx1), Math.min(fy0, fy1), Math.max(fx0, fx1), Math.max(fy0, fy1)];
  }, [selectedElement, selected]);

  // Reset element selection / chat when the active sheet changes — unless a 3D
  // provenance jump queued an element to highlight on the newly opened sheet.
  const pendingElement = useRef<string | null>(null);
  useEffect(() => {
    setSelectedElementId(pendingElement.current);
    pendingElement.current = null;
    setChatOpen(false);
  }, [selectedId]);

  // Lazy-load the Truth-3D geometry when the model view is opened for a document.
  useEffect(() => {
    if (viewMode !== "model" || !activeDoc) return;
    if (geomDocId === activeDoc.id) return;
    setGeomLoading(true);
    getGeometry(activeDoc.id)
      .then((g) => {
        setGeom(g);
        setGeomDocId(activeDoc.id);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setGeomLoading(false));
  }, [viewMode, activeDoc, geomDocId]);

  // Jump from a 3D part's provenance back to its source sheet — and, when the
  // part's name matches an indexed element there, frame + highlight that element.
  const gotoPage = useCallback(
    (pageIndex: number, label?: string) => {
      const sheet = activeDoc?.sheets.find((s) => s.page_index === pageIndex);
      if (sheet) {
        const el = label ? matchElement(sheet.elements, label) : null;
        if (sheet.id === selectedId) {
          if (el) setSelectedElementId(el.id);
        } else {
          pendingElement.current = el?.id ?? null;
          setSelectedId(sheet.id);
        }
      }
      setViewMode("sheet");
    },
    [activeDoc, selectedId],
  );

  // Switch the active drawing and land on its first sheet.
  const selectDoc = useCallback(
    (id: string) => {
      setActiveDocId(id);
      const doc = project?.documents.find((d) => d.id === id);
      setSelectedId(doc?.sheets[0]?.id ?? null);
      setViewMode("sheet");
    },
    [project],
  );

  // Merge a freshly-polled document back into the project tree.
  const mergeDoc = useCallback((doc: DocumentT) => {
    setProject((p) =>
      p ? { ...p, documents: p.documents.map((d) => (d.id === doc.id ? doc : d)) } : p,
    );
  }, []);

  const pollDoc = useCallback(
    (id: string) => {
      if (polling.current.has(id)) return;
      polling.current.add(id);
      const tick = async () => {
        try {
          const doc = await api.getDocument(id);
          mergeDoc(doc);
          setSelectedId((cur) => cur ?? doc.sheets[0]?.id ?? null);
          if (doc.status === "processing") setTimeout(tick, 1200);
          else polling.current.delete(id);
        } catch {
          polling.current.delete(id);
        }
      };
      tick();
    },
    [mergeDoc],
  );

  const refresh = useCallback(async () => {
    const [p, h] = await Promise.all([api.getProject(), api.health()]);
    setProject(p);
    setLlmEnabled(h.llm_enabled);
    setActiveDocId((cur) => cur ?? p.documents[0]?.id ?? null);
    setSelectedId((cur) => cur ?? p.documents.flatMap((d) => d.sheets)[0]?.id ?? null);
    p.documents.filter((d) => d.status === "processing").forEach((d) => pollDoc(d.id));
  }, [pollDoc]);

  useEffect(() => {
    refresh().catch((e) => setError(String(e)));
  }, [refresh]);

  const doUpload = useCallback(
    async (file: File) => {
      setBusy(true);
      setError(null);
      try {
        const doc = await api.uploadDocument(file);
        setProject((p) => (p ? { ...p, documents: [...p.documents, doc] } : p));
        setActiveDocId(doc.id);
        setSelectedId(null); // let pollDoc land on the new drawing's first sheet
        pollDoc(doc.id);
      } catch (e) {
        setError(String(e));
      } finally {
        setBusy(false);
      }
    },
    [pollDoc],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) doUpload(file);
  };

  const hasDocs = (project?.documents.length ?? 0) > 0;

  return (
    <div className="flex h-screen flex-col bg-paper text-body">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-paper px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link to="/" className="flex shrink-0 items-center px-1" aria-label="Nirman.AI home">
            <Wordmark className="h-6" />
          </Link>
          {hasDocs && (
            <>
              <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
              <DocumentChooser
                documents={project!.documents}
                activeId={activeDoc?.id ?? null}
                onSelect={selectDoc}
                onUpload={() => fileInput.current?.click()}
              />
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className="hidden items-center gap-1.5 lg:inline-flex"
            title={
              llmEnabled
                ? "Gemini understanding is active"
                : "No GEMINI_API_KEY — spine only (render + persist)"
            }
          >
            <span className={`h-1.5 w-1.5 rounded-full ${llmEnabled ? "bg-accent" : "bg-faint"}`} />
            <span className="font-mono text-[11px] text-muted">
              {llmEnabled ? "AI on" : "AI off"}
            </span>
          </span>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && doUpload(e.target.files[0])}
          />
          <button
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            className="btn-ghost-sm disabled:opacity-50"
          >
            {busy ? "Uploading…" : "Upload"}
          </button>
          {hasDocs && (
            <button onClick={() => setShowEstimate(true)} className="btn-primary-sm">
              Project BOQ
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="border-b border-danger/20 bg-danger-soft px-4 py-1.5 text-sm text-danger">
          {error}
        </div>
      )}

      {!hasDocs ? (
        <div
          onDrop={onDrop}
          onDragOver={(e) => e.preventDefault()}
          className="flex flex-1 items-center justify-center bg-surface p-8"
        >
          <div className="max-w-md rounded-2xl border border-dashed border-line-strong bg-paper p-12 text-center">
            <div className="text-4xl">📐</div>
            <h2 className="mt-3 text-lg font-semibold text-ink">
              Upload a construction drawing
            </h2>
            <p className="mt-1 text-sm text-muted">
              Drop a tender PDF here, or click below. The backend renders every sheet, builds an
              index, and persists it so it survives a restart.
            </p>
            <button
              onClick={() => fileInput.current?.click()}
              disabled={busy}
              className="btn-primary mt-5 disabled:opacity-50"
            >
              {busy ? "Uploading…" : "Choose PDF"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 overflow-hidden">
          {/* Left rail — sheets of the active drawing (drag the divider to resize) */}
          <aside
            style={{ width: leftWidth }}
            className="flex shrink-0 flex-col overflow-hidden bg-surface"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-line px-3.5 py-2.5">
              <span className="panel-label">Sheets</span>
              {activeDoc && (
                <span className="text-[11px] text-muted">
                  {activeDoc.sheets.length || activeDoc.page_count}
                </span>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              {activeDoc?.sheets.map((s) => {
                const isActive = s.id === selectedId;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`block w-full border-l-2 px-3.5 py-2 text-left transition-colors ${
                      isActive
                        ? "border-accent bg-accent-soft"
                        : "border-transparent hover:bg-surface-2"
                    }`}
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 font-mono text-[11px] text-faint">
                        {String(s.page_index + 1).padStart(2, "0")}
                      </span>
                      <span
                        className={`truncate text-[13px] ${isActive ? "font-medium text-accent-ink" : "text-body"}`}
                      >
                        {s.title ?? `Sheet ${s.page_index + 1}`}
                      </span>
                    </div>
                    {(s.discipline || s.revision) && (
                      <div className="mt-0.5 flex gap-2 pl-[26px] text-[11px] text-muted">
                        {s.discipline && <span>{s.discipline}</span>}
                        {s.revision && <span>· {s.revision}</span>}
                      </div>
                    )}
                  </button>
                );
              })}
              {activeDoc?.status === "processing" && activeDoc.sheets.length === 0 && (
                <div className="px-3.5 py-2 text-[13px] text-muted">Rendering sheets…</div>
              )}
              {activeDoc && activeDoc.status !== "ready" && activeDoc.sheets.length > 0 && (
                <div className="mt-1 px-3.5 py-1.5 text-[11px] text-muted">
                  {STATUS_LABEL[activeDoc.status] ?? activeDoc.status}
                </div>
              )}
            </div>
          </aside>

          <ResizeHandle
            side="left"
            width={leftWidth}
            setWidth={setLeftWidth}
            min={LEFT.min}
            max={LEFT.max}
            onReset={() => setLeftWidth(LEFT.def)}
            ariaLabel="Resize sheets panel"
          />

          <main className="relative min-w-0 flex-1 overflow-hidden">
            {/* Sheet ↔ 3D segmented toggle */}
            <div className="absolute left-3 top-3 z-10 flex rounded-lg border border-line bg-paper/90 p-0.5 text-xs shadow-sm backdrop-blur">
              {(["sheet", "model"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setViewMode(m)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    viewMode === m
                      ? "bg-accent-soft text-accent-ink"
                      : "text-muted hover:bg-surface-2"
                  }`}
                >
                  {m === "sheet" ? "Sheet" : "3D model"}
                </button>
              ))}
            </div>

            {viewMode === "model" ? (
              geom && geomDocId === activeDoc?.id ? (
                <ModelViewer geometry={geom} onGotoPage={gotoPage} />
              ) : (
                <div className="flex h-full items-center justify-center bg-[#0b1120] text-sm text-white/50">
                  {geomLoading ? "Reconstructing 3D model…" : "Loading…"}
                </div>
              )
            ) : selected ? (
              <CanvasViewer
                src={selected.image_url}
                resetKey={selected.id}
                highlight={highlight}
                focusKey={selectedElementId}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-surface text-faint">
                Select a sheet
              </div>
            )}
          </main>

          <ResizeHandle
            side="right"
            width={rightWidth}
            setWidth={setRightWidth}
            min={RIGHT.min}
            max={RIGHT.max}
            onReset={() => setRightWidth(RIGHT.def)}
            ariaLabel="Resize detail panel"
          />

          {/* Right rail — understanding / element chat (drag the divider to resize) */}
          <aside
            style={{ width: rightWidth }}
            className="shrink-0 overflow-hidden bg-paper"
          >
            <section className="flex h-full w-full flex-col overflow-hidden">
              {selected && chatOpen && selectedElement ? (
                <ElementChat
                  element={selectedElement}
                  sheetTitle={selected.title ?? `Sheet ${selected.page_index + 1}`}
                  onBack={() => setChatOpen(false)}
                />
              ) : (
                <>
                  <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-2.5">
                    <span className="panel-label">Understanding</span>
                    {selected && (
                      <span className="text-[11px] text-muted">Sheet {selected.page_index + 1}</span>
                    )}
                  </div>
                  <div className="min-h-0 flex-1">
                    {selected ? (
                      <UnderstandingPanel
                        sheet={selected}
                        selectedElementId={selectedElementId}
                        onSelectElement={(id) => setSelectedElementId(id)}
                        onAskElement={(id) => {
                          setSelectedElementId(id);
                          setChatOpen(true);
                        }}
                      />
                    ) : (
                      <div className="p-4 text-sm text-muted">No sheet selected</div>
                    )}
                  </div>
                </>
              )}
            </section>
          </aside>
        </div>
      )}

      {showEstimate && activeDoc && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-black/30"
          onClick={() => setShowEstimate(false)}
        >
          <div
            className="flex h-full w-full max-w-[480px] flex-col bg-paper shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div className="text-sm font-semibold text-ink">
                Project BOQ <span className="font-normal text-muted">· whole drawing set</span>
              </div>
              <button
                onClick={() => setShowEstimate(false)}
                className="text-muted hover:text-ink"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <EstimatePanel documentId={activeDoc.id} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
