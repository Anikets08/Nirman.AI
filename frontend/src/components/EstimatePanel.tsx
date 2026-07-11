import { useCallback, useEffect, useRef, useState } from "react";
import {
  estimateProjectStream,
  getLatestBoq,
  getSettings,
  getStructure,
  pushRunToSheet,
  type AgentDef,
  type AssemblyT,
  type BoqLine,
  type Settings,
  type Structure,
} from "../api";
import { ConnectSheetModal } from "./ConnectSheetModal";

type AgentStatus = "pending" | "running" | "done" | "warn";

const DEFAULT_AGENTS: AgentDef[] = [
  { id: "A1", name: "Element Assembly" },
  { id: "A2", name: "Quantity Surveyor" },
  { id: "A3", name: "Rate Analyst" },
  { id: "A4", name: "Bid Risk Analyzer" },
  { id: "A5", name: "Sheets Writer" },
];

const inr = (n: number | undefined) =>
  n == null ? "—" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

// Indian-convention compact figure for headline totals: ₹5.81 L / ₹1.24 Cr.
const inrCompact = (n: number | undefined) => {
  if (n == null) return "—";
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  return inr(n);
};

const STATUS_META: Record<string, { icon: string; cls: string; label: string }> = {
  ready: { icon: "✅", cls: "text-accent", label: "ready" },
  missing_dims: { icon: "🟡", cls: "text-warn", label: "needs dims" },
  out_of_scope: { icon: "⛔", cls: "text-muted", label: "out of scope" },
};

function StatusDot({ s }: { s: AgentStatus }) {
  if (s === "done") return <span className="text-accent">✓</span>;
  if (s === "running")
    return (
      <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
    );
  if (s === "warn") return <span className="text-warn">⚠</span>;
  return <span className="inline-block h-2 w-2 rounded-full bg-line-strong" />;
}

function AssemblyList({ assemblies }: { assemblies: AssemblyT[] }) {
  const order = ["ready", "missing_dims", "out_of_scope"];
  const sorted = [...assemblies].sort(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status),
  );
  return (
    <ul className="space-y-1">
      {sorted.map((a, i) => {
        const m = STATUS_META[a.status] ?? STATUS_META.ready;
        return (
          <li key={i} className="rounded-md border border-line bg-paper px-2 py-1 text-xs">
            <div className="flex items-center gap-2">
              <span>{m.icon}</span>
              <span className="flex-1 text-ink">
                {a.name}
                {a.count > 1 && <span className="text-muted"> ×{a.count}</span>}
              </span>
              {a.grade && (
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-body">
                  {a.grade}
                </span>
              )}
              <span className={`font-mono text-[10px] ${m.cls}`}>{m.label}</span>
            </div>
            {a.status !== "ready" && (a.reason || a.missing_dims.length > 0) && (
              <p className="mt-0.5 pl-5 text-[10px] italic text-muted">
                {a.reason || `missing: ${a.missing_dims.join(", ")}`}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function EstimatePanel({ documentId }: { documentId: string }) {
  const [structure, setStructure] = useState<Structure | null>(null);
  const [agents, setAgents] = useState<AgentDef[]>(DEFAULT_AGENTS);
  const [status, setStatus] = useState<Record<string, AgentStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<BoqLine[]>([]);
  const [totals, setTotals] = useState<{ total?: number; buffered?: number }>({});
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [pushing, setPushing] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    getStructure(documentId)
      .then(setStructure)
      .catch(() => setStructure(null));
  }, [documentId]);

  // Restore the last saved BOQ on load / document switch so a refresh doesn't
  // wipe the estimate. The run itself is persisted server-side.
  useEffect(() => {
    let cancelled = false;
    getLatestBoq(documentId)
      .then((run) => {
        if (cancelled) return;
        if (run && run.lines.length > 0) {
          setLines(run.lines);
          setTotals({
            total: run.total_inr ?? undefined,
            buffered: run.buffered_total_inr ?? undefined,
          });
          setRunId(run.id);
          setSheetUrl(run.sheet_url ?? null);
        } else {
          setLines([]);
          setTotals({});
          setRunId(null);
          setSheetUrl(null);
        }
      })
      .catch(() => {
        /* no prior run — leave the panel empty */
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  useEffect(() => {
    getSettings().then(setSettings).catch(() => setSettings(null));
  }, []);

  const pushToSheet = useCallback(
    async (id: string) => {
      setPushing(true);
      setError(null);
      try {
        const r = await pushRunToSheet(id);
        setSheetUrl(r.sheet_url);
      } catch (e) {
        setError(String(e));
      } finally {
        setPushing(false);
      }
    },
    [],
  );

  const onExportClick = () => {
    if (!runId) return;
    if (settings?.sheet_id) pushToSheet(runId);
    else setShowModal(true);
  };

  const readyCount = structure?.assemblies.filter((a) => a.status === "ready").length ?? 0;

  const run = useCallback(async () => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setRunning(true);
    setError(null);
    setStatus({});
    setNotes({});
    setLines([]);
    setTotals({});
    setSheetUrl(null);
    try {
      await estimateProjectStream(
        documentId,
        (e) => {
          switch (e.type) {
            case "run_start":
              setRunId(e.run_id ?? null);
              if (e.agents?.length) setAgents(e.agents);
              setStatus(Object.fromEntries((e.agents ?? []).map((a) => [a.id, "pending"])));
              break;
            case "agent_start":
              setStatus((s) => ({ ...s, [e.agent!]: "running" }));
              break;
            case "agent_warn":
              setNotes((n) => ({ ...n, [e.agent!]: e.message ?? "" }));
              setStatus((s) => ({ ...s, [e.agent!]: "warn" }));
              break;
            case "agent_done":
              setStatus((s) => ({ ...s, [e.agent!]: "done" }));
              if (e.agent === "A4" && e.data?.lines) setLines(e.data.lines);
              if (e.sheet_url) setSheetUrl(e.sheet_url);
              break;
            case "complete":
              setTotals({ total: e.total_inr, buffered: e.buffered_total_inr });
              if (e.sheet_url) setSheetUrl(e.sheet_url);
              break;
            case "error":
              setError(e.message ?? "pipeline error");
              break;
          }
        },
        ac.signal,
      );
    } catch (err) {
      if (!ac.signal.aborted) setError(String(err));
    } finally {
      setRunning(false);
    }
  }, [documentId]);

  const started = Object.keys(status).length > 0;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <div className="eyebrow">Project estimate</div>
          <p className="mt-0.5 text-xs text-muted">
            {readyCount} costable {readyCount === 1 ? "element" : "elements"} across the set
          </p>
        </div>
        <button
          onClick={run}
          disabled={running || readyCount === 0}
          className="btn-primary shrink-0 text-xs disabled:opacity-50"
        >
          {running ? "Running…" : started || lines.length > 0 ? "Re-run" : "Generate BOQ"}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {error && (
          <div className="mb-3 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </div>
        )}

        {/* element index */}
        {structure && structure.assemblies.length > 0 && (
          <div className="mb-4">
            <div className="eyebrow mb-2">Elements ({structure.assemblies.length})</div>
            <AssemblyList assemblies={structure.assemblies} />
          </div>
        )}

        {/* agent handoff */}
        {started && (
          <ol className="mb-4 space-y-1.5">
            {agents.map((a) => {
              const s = status[a.id] ?? "pending";
              return (
                <li
                  key={a.id}
                  className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                    s === "running"
                      ? "border-accent/40 bg-accent-soft"
                      : s === "done"
                        ? "border-line bg-surface"
                        : "border-line bg-paper"
                  }`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-2 font-mono text-[11px] text-body">
                    {a.id}
                  </span>
                  <span className="flex-1 text-sm text-ink">{a.name}</span>
                  {notes[a.id] && (
                    <span className="font-mono text-[10px] text-warn">{notes[a.id]}</span>
                  )}
                  <StatusDot s={s} />
                </li>
              );
            })}
          </ol>
        )}

        {sheetUrl ? (
          <a
            href={sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="mb-4 flex items-center justify-center gap-2 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-sm font-medium text-accent-ink hover:bg-accent-soft/70"
          >
            📄 Open in Google Sheets →
          </a>
        ) : (
          lines.length > 0 && (
            <button
              onClick={onExportClick}
              disabled={pushing}
              className="btn-ghost mb-4 w-full text-sm disabled:opacity-50"
            >
              {pushing
                ? "Exporting…"
                : settings?.sheet_id
                  ? "Export to Google Sheets"
                  : "Export to Google Sheets…"}
            </button>
          )
        )}

        {/* BOQ */}
        {lines.length > 0 && (
          <div>
            <div className="eyebrow mb-2">Bill of Quantities</div>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface text-muted">
                  <tr>
                    <th className="px-2 py-1 font-medium">Item</th>
                    <th className="px-2 py-1 text-right font-medium">Qty</th>
                    <th className="px-2 py-1 text-right font-medium">Amount</th>
                    <th className="px-2 py-1 text-right font-medium">+Buffer</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-t border-line align-top" title={l.source || ""}>
                      <td className="px-2 py-1 text-ink">
                        {l.item}
                        {l.risk_buffer_pct != null && (
                          <span className="ml-1 font-mono text-[10px] text-muted">
                            +{l.risk_buffer_pct}%
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 text-right text-body">
                        {l.quantity} {l.unit}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 text-right text-body">
                        {inr(l.amount_inr)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1 text-right text-ink">
                        {inr(l.buffered_amount_inr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-surface font-semibold">
                    <td className="px-2 py-1.5 text-ink" colSpan={2}>
                      Total
                    </td>
                    <td
                      className="whitespace-nowrap px-2 py-1.5 text-right text-ink"
                      title={inr(totals.total)}
                    >
                      {inrCompact(totals.total)}
                    </td>
                    <td
                      className="whitespace-nowrap px-2 py-1.5 text-right text-accent-ink"
                      title={inr(totals.buffered)}
                    >
                      {inrCompact(totals.buffered)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>

      {showModal && settings && (
        <ConnectSheetModal
          settings={settings}
          onClose={() => setShowModal(false)}
          onConnected={() => {
            setShowModal(false);
            getSettings().then(setSettings).catch(() => {});
            if (runId) pushToSheet(runId);
          }}
        />
      )}
    </div>
  );
}
