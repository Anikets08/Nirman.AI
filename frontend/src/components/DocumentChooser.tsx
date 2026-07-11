import { useEffect, useRef, useState } from "react";
import type { DocumentT } from "../api";

const STATUS_DOT: Record<string, string> = {
  ready: "bg-accent",
  processing: "bg-warn",
  error: "bg-danger",
  uploaded: "bg-faint",
};

const STATUS_TEXT: Record<string, string> = {
  ready: "Ready",
  processing: "Processing…",
  error: "Error",
  uploaded: "Uploaded",
};

function sheetCount(d: DocumentT): number {
  return d.sheets.length || d.page_count || 0;
}

/**
 * Header-level switcher for the active drawing (document). Replaces the old
 * "all documents stacked in one sidebar" model — pick a drawing here, and the
 * left rail shows just that drawing's sheets.
 */
export function DocumentChooser({
  documents,
  activeId,
  onSelect,
  onUpload,
}: {
  documents: DocumentT[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onUpload: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = documents.find((d) => d.id === activeId) ?? documents[0] ?? null;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex max-w-[240px] items-center gap-2 rounded-lg border border-line bg-paper px-2.5 py-1.5 text-left transition-colors hover:bg-surface"
        title={active?.filename}
      >
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[active?.status ?? ""] ?? "bg-faint"}`}
        />
        <span className="min-w-0 truncate text-[13px] font-medium text-ink">
          {active ? active.filename : "No drawing"}
        </span>
        {active && (
          <span className="hidden shrink-0 text-[11px] text-muted md:inline">
            {sheetCount(active)} sheets
          </span>
        )}
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 text-faint transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+6px)] z-30 w-[300px] rounded-xl border border-line bg-paper p-1.5 shadow-lg">
          <div className="px-2 pb-1 pt-1.5">
            <span className="panel-label">Drawings · {documents.length}</span>
          </div>
          <ul className="max-h-[320px] overflow-y-auto">
            {documents.map((d) => {
              const isActive = d.id === active?.id;
              return (
                <li key={d.id}>
                  <button
                    onClick={() => {
                      onSelect(d.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors ${
                      isActive ? "bg-accent-soft" : "hover:bg-surface"
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 self-start rounded-full ${STATUS_DOT[d.status] ?? "bg-faint"}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-[13px] ${isActive ? "font-medium text-accent-ink" : "text-ink"}`}
                      >
                        {d.filename}
                      </span>
                      <span className="block text-[11px] text-muted">
                        {sheetCount(d)} sheets · {STATUS_TEXT[d.status] ?? d.status}
                      </span>
                    </span>
                    {isActive && (
                      <svg
                        viewBox="0 0 24 24"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="shrink-0 text-accent"
                      >
                        <path d="M5 12l5 5L20 6" />
                      </svg>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            onClick={() => {
              onUpload();
              setOpen(false);
            }}
            className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-line px-2 py-2 pt-2.5 text-[13px] font-medium text-accent-ink transition-colors hover:bg-accent-soft"
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            Upload new drawing
          </button>
        </div>
      )}
    </div>
  );
}
