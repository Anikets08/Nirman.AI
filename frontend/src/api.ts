// API types mirror backend/app/models.py, and thin fetch helpers.

export interface Element {
  id: string;
  kind: string;
  label: string;
  scale: string | null;
  bbox: number[] | null; // [x0,y0,x1,y1] in PDF points
  description: string | null;
  data: RebarRow[] | null; // transcribed schedule rows, when kind === "schedule"
  confidence: number | null;
}

export interface RebarRow {
  bar_mark: string;
  diameter_mm: number | null;
  spacing_mm: number | null;
  count: number | null;
  placement: string | null;
  segment_lengths_mm: number[];
  raw: string;
  confidence: number;
}

export interface Sheet {
  id: string;
  page_index: number;
  image_url: string;
  width_pt: number | null;
  height_pt: number | null;
  drawing_no: string | null;
  title: string | null;
  revision: string | null;
  sheet_no: string | null;
  scale: string | null;
  discipline: string | null;
  summary: string | null;
  notes: string[];
  material_spec: Record<string, unknown>;
  elements: Element[];
}

export interface DocumentT {
  id: string;
  filename: string;
  page_count: number;
  status: "uploaded" | "processing" | "ready" | "error";
  digest: Record<string, unknown>;
  sheets: Sheet[];
}

export interface Project {
  id: string;
  name: string;
  created_at: string;
  documents: DocumentT[];
}

// ---- Phase 2: estimation pipeline ----
export interface BoqLine {
  item: string;
  spec?: string;
  unit: string;
  quantity: number;
  rate_inr?: number;
  amount_inr?: number;
  risk_buffer_pct?: number;
  buffered_amount_inr?: number;
  source?: string;
  calc_note?: string;
}

export interface AgentDef {
  id: string;
  name: string;
}

// One SSE event from POST /api/sheets/{id}/estimate. `type` discriminates.
export interface EstimateEvent {
  type:
    | "run_start"
    | "agent_start"
    | "agent_done"
    | "agent_warn"
    | "result"
    | "complete"
    | "error";
  run_id?: string;
  agents?: AgentDef[];
  agent?: string;
  name?: string;
  message?: string;
  data?: { items?: unknown[]; lines?: BoqLine[]; [k: string]: unknown };
  total_inr?: number;
  buffered_total_inr?: number;
  sheet_url?: string | null;
  calc?: string;
}

async function jsonOrThrow(res: Response) {
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

// ---- Structure Mapper (project element index) ----
export interface Dimension {
  name: string;
  value_mm: number;
}
export interface AssemblyT {
  name: string;
  category: string;
  grade: string | null;
  count: number;
  status: "ready" | "missing_dims" | "out_of_scope";
  confidence: number | null;
  reason: string | null;
  note: string | null;
  dimensions: Dimension[];
  missing_dims: string[];
  sources: { page_index: number; view_label: string; provides: string }[];
}
export interface ProjectParam {
  name: string;
  value: string;
  unit: string;
}
export interface Structure {
  params: ProjectParam[];
  sheet_roles: { page_index: number; discipline: string | null; role: string | null }[];
  assemblies: AssemblyT[];
}

// Generic SSE POST reader.
async function streamSSE(
  url: string,
  body: unknown,
  onEvent: (e: EstimateEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`${res.status}: ${await res.text()}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const blocks = buf.split("\n\n");
    buf = blocks.pop() ?? "";
    for (const block of blocks) {
      const line = block.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      try {
        onEvent(JSON.parse(line.slice(5).trim()) as EstimateEvent);
      } catch {
        /* ignore malformed keepalive lines */
      }
    }
  }
}

// Per-sheet estimate (region-scoped) — kept for drill-down.
export const estimateStream = (
  sheetId: string,
  region: number[] | null,
  onEvent: (e: EstimateEvent) => void,
  signal?: AbortSignal,
) => streamSSE(`/api/sheets/${sheetId}/estimate`, { region }, onEvent, signal);

// Project-level estimate — costs all ready assemblies, writes a Google Sheet.
export const estimateProjectStream = (
  docId: string,
  onEvent: (e: EstimateEvent) => void,
  signal?: AbortSignal,
) => streamSSE(`/api/documents/${docId}/estimate`, {}, onEvent, signal);

export const getStructure = (docId: string): Promise<Structure> =>
  fetch(`/api/documents/${docId}/structure`).then(jsonOrThrow);

// ---- Truth-3D geometry (docs/06) ----
export interface GeomNode {
  id: string;
  system: "structure" | "container" | "water" | "access" | "foundation";
  kind: string;
  label: string;
  grade: string | null;
  color: string;
  opacity: number;
  source_pages: number[];
  dims_note: string;
  assumed: boolean;
  reason: string;
  shape: "box" | "cylinder" | "tube" | "helix";
  // box
  cx?: number; cy?: number; cz?: number;
  sx?: number; sy?: number; sz?: number;
  rot_y?: number; // box rotation about the vertical axis, degrees
  // cylinder / tube
  radius?: number; inner_radius?: number; height?: number;
  // helix
  y0?: number; y1?: number; tube_r?: number; turns?: number;
}
export interface GeomLegend {
  grade: string;
  color: string;
  label: string;
}
export interface Geometry {
  available: boolean;
  reason?: string;
  structure_type?: string;
  meta?: {
    structure_type?: string;
    location?: string | null;
    element_count?: number;
    // tank-only (parametric path):
    capacity_kl?: number | null;
    staging_height_mm?: number;
    container_inner_dia_mm?: number;
    computed_volume_kl?: number;
    columns?: number;
  };
  legend?: GeomLegend[];
  systems?: string[];
  assumptions?: string[];
  nodes?: GeomNode[];
}

export const getGeometry = (docId: string): Promise<Geometry> =>
  fetch(`/api/documents/${docId}/geometry`).then(jsonOrThrow);

// ---- Element-anchored Q&A (Phase 1) ----
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export const getElementMessages = (elementId: string): Promise<ChatMessage[]> =>
  fetch(`/api/elements/${elementId}/messages`).then(jsonOrThrow);

export const askElement = (elementId: string, question: string): Promise<ChatMessage> =>
  fetch(`/api/elements/${elementId}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  }).then(jsonOrThrow);

// ---- Google Sheets connection ----
export interface Settings {
  sa_email: string | null;
  creds_ready: boolean;
  sheet_url: string | null;
  sheet_id: string | null;
}

export const getSettings = (): Promise<Settings> => fetch("/api/settings").then(jsonOrThrow);

export const connectSheet = (url: string): Promise<{ sheet_url: string; sheet_id: string }> =>
  fetch("/api/settings/sheet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  }).then(jsonOrThrow);

export const pushRunToSheet = (runId: string): Promise<{ sheet_url: string }> =>
  fetch(`/api/boq_runs/${runId}/push`, { method: "POST" }).then(jsonOrThrow);

// A persisted BOQ run, for restoring the estimate panel on reload.
export interface BoqRun {
  id: string;
  sheet_id: string;
  status: string;
  region: number[] | null;
  total_inr: number | null;
  buffered_total_inr: number | null;
  sheet_url: string | null;
  created_at: string;
  lines: BoqLine[];
}

// Latest completed run for a document; null if it's never been estimated.
export const getLatestBoq = (docId: string): Promise<BoqRun | null> =>
  fetch(`/api/documents/${docId}/latest_boq`).then(jsonOrThrow);

export const api = {
  getProject: (): Promise<Project> => fetch("/api/project").then(jsonOrThrow),
  getDocument: (id: string): Promise<DocumentT> =>
    fetch(`/api/documents/${id}`).then(jsonOrThrow),
  uploadDocument: (file: File): Promise<DocumentT> => {
    const fd = new FormData();
    fd.append("file", file);
    return fetch("/api/documents", { method: "POST", body: fd }).then(jsonOrThrow);
  },
  health: (): Promise<{ ok: boolean; llm_enabled: boolean }> =>
    fetch("/api/health").then(jsonOrThrow),
};
