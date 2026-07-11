import type { Element, RebarRow, Sheet } from "../api";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex gap-2 text-sm">
      <span className="w-24 shrink-0 text-muted">{label}</span>
      <span className="text-ink">{value}</span>
    </div>
  );
}

const KIND_COLOR: Record<string, string> = {
  section: "bg-sky-50 text-sky-700 border-sky-200",
  plan: "bg-accent-soft text-accent-ink border-accent/20",
  detail: "bg-violet-50 text-violet-700 border-violet-200",
  schedule: "bg-warn-soft text-warn border-warn/20",
  notes: "bg-surface-2 text-muted border-line",
  legend: "bg-surface-2 text-muted border-line",
  key_plan: "bg-rose-50 text-rose-700 border-rose-200",
};

function ScheduleTable({ rows }: { rows: RebarRow[] }) {
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-line">
      <table className="w-full text-left text-xs">
        <thead className="bg-surface text-muted">
          <tr>
            <th className="px-2 py-1 font-medium">Mark</th>
            <th className="px-2 py-1 font-medium">Ø</th>
            <th className="px-2 py-1 font-medium">Spacing</th>
            <th className="px-2 py-1 font-medium">Count</th>
            <th className="px-2 py-1 font-medium">Raw</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              className={`border-t border-line ${r.confidence < 0.6 ? "bg-warn-soft/50" : ""}`}
              title={r.confidence < 0.6 ? `low confidence: ${r.confidence}` : ""}
            >
              <td className="px-2 py-1 font-mono text-ink">{r.bar_mark}</td>
              <td className="px-2 py-1">{r.diameter_mm ?? "—"}</td>
              <td className="px-2 py-1">{r.spacing_mm ? `${r.spacing_mm} c/c` : "—"}</td>
              <td className="px-2 py-1">{r.count ?? "—"}</td>
              <td className="px-2 py-1 text-muted">{r.raw}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ElementItem({
  el,
  selected,
  onSelect,
  onAsk,
}: {
  el: Element;
  selected: boolean;
  onSelect?: (id: string) => void;
  onAsk?: (id: string) => void;
}) {
  const color = KIND_COLOR[el.kind] ?? "bg-surface-2 text-muted border-line";
  return (
    <div
      onClick={() => onSelect?.(el.id)}
      className={`cursor-pointer rounded-lg border p-2.5 transition ${
        selected
          ? "border-accent bg-accent-soft ring-1 ring-accent/30"
          : "border-line bg-surface hover:border-accent/40"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">{el.label}</span>
        <span className={`rounded border px-1.5 py-0.5 text-[10px] uppercase ${color}`}>
          {el.kind}
        </span>
      </div>
      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
        {el.scale && <span>scale {el.scale}</span>}
        {el.confidence != null && <span>· conf {el.confidence}</span>}
      </div>
      {el.description && <p className="mt-1 text-xs text-body">{el.description}</p>}
      {el.kind === "schedule" && el.data && el.data.length > 0 && (
        <ScheduleTable rows={el.data} />
      )}
      {selected && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onAsk?.(el.id);
          }}
          className="btn-primary mt-2 w-full text-xs"
        >
          💬 Ask AI about this
        </button>
      )}
    </div>
  );
}

export function UnderstandingPanel({
  sheet,
  selectedElementId,
  onSelectElement,
  onAskElement,
}: {
  sheet: Sheet;
  selectedElementId?: string | null;
  onSelectElement?: (id: string) => void;
  onAskElement?: (id: string) => void;
}) {
  const understood = sheet.title || sheet.discipline || sheet.summary;
  const materials = Object.entries(sheet.material_spec || {});

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-4">
      <div>
        <div className="eyebrow">Title block</div>
        {!understood ? (
          <p className="mt-2 text-sm text-muted">
            No AI understanding yet. Add a <code className="text-ink">GEMINI_API_KEY</code> to{" "}
            <code className="text-ink">backend/.env</code> and re-upload to populate the title
            block, element map, and reinforcement schedule.
          </p>
        ) : (
          <div className="mt-2 space-y-1">
            <Row label="Title" value={sheet.title} />
            <Row label="Discipline" value={sheet.discipline} />
            <Row label="Drawing no" value={sheet.drawing_no} />
            <Row label="Revision" value={sheet.revision} />
            <Row label="Sheet no" value={sheet.sheet_no} />
            <Row label="Scale" value={sheet.scale} />
          </div>
        )}
      </div>

      {sheet.summary && (
        <div>
          <div className="eyebrow">Summary</div>
          <p className="mt-1.5 text-sm text-body">{sheet.summary}</p>
        </div>
      )}

      {materials.length > 0 && (
        <div>
          <div className="eyebrow">Material spec</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {materials.map(([grade, items]) => (
              <span
                key={grade}
                className="rounded border border-line bg-surface px-2 py-0.5 text-xs text-body"
              >
                <span className="font-semibold text-ink">{grade}</span>:{" "}
                {Array.isArray(items) ? items.join(", ") : String(items)}
              </span>
            ))}
          </div>
        </div>
      )}

      {sheet.elements.length > 0 && (
        <div>
          <div className="eyebrow">Elements ({sheet.elements.length})</div>
          <p className="mt-1 text-xs text-muted">
            Select an element to highlight it on the drawing and ask AI about it.
          </p>
          <div className="mt-2 space-y-2">
            {sheet.elements.map((el) => (
              <ElementItem
                key={el.id}
                el={el}
                selected={el.id === selectedElementId}
                onSelect={onSelectElement}
                onAsk={onAskElement}
              />
            ))}
          </div>
        </div>
      )}

      {sheet.notes.length > 0 && (
        <div>
          <div className="eyebrow">Notes ({sheet.notes.length})</div>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-xs text-body">
            {sheet.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
