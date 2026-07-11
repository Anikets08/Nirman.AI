// Self-contained product mockups for the landing page. These are built from
// divs/SVG (no screenshots) so they stay crisp, themeable, and truthful to what
// Nirman.AI actually does: detect elements, answer plan-set questions, and write
// a costed Bill of Quantities into Google Sheets.

/* Faint blueprint grid used behind the plan mockups. */
function PlanGrid({ className = "" }: { className?: string }) {
  return (
    <div
      className={`absolute inset-0 ${className}`}
      style={{
        backgroundImage:
          "linear-gradient(var(--color-line) 1px, transparent 1px), linear-gradient(90deg, var(--color-line) 1px, transparent 1px)",
        backgroundSize: "26px 26px",
      }}
    />
  );
}

/* ── AI-powered element detection ─────────────────────────────────────────── */
export function ElementDetectionMock() {
  const dots = [
    { x: "18%", y: "30%", c: "bg-accent" },
    { x: "38%", y: "22%", c: "bg-sky-400" },
    { x: "58%", y: "34%", c: "bg-rose-400" },
    { x: "72%", y: "24%", c: "bg-accent" },
    { x: "30%", y: "62%", c: "bg-sky-400" },
    { x: "52%", y: "70%", c: "bg-accent" },
    { x: "80%", y: "60%", c: "bg-rose-400" },
    { x: "66%", y: "78%", c: "bg-sky-400" },
  ];
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-surface">
      <PlanGrid />
      {/* a highlighted detected slab region */}
      <div className="absolute left-[10%] top-[16%] h-[30%] w-[42%] rounded-sm border border-accent/50 bg-accent/10" />
      <div className="absolute bottom-[14%] right-[12%] h-[34%] w-[30%] rounded-sm border border-warn/40 bg-warn/10" />
      {dots.map((d, i) => (
        <span
          key={i}
          className={`absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ${d.c} ring-4 ring-paper/70`}
          style={{ left: d.x, top: d.y }}
        />
      ))}

      {/* floating AI Scan control */}
      <div className="absolute left-4 top-4 w-56">
        <div className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent shadow-sm">
          AI Scan
          <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none">
            <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </div>
        <div className="mt-1.5 rounded-lg border border-line bg-paper p-1 shadow-lg">
          {[
            ["All elements", "57"],
            ["Suspended Slabs", "24"],
            ["Conc Walls", "7"],
            ["Conc Columns & Pilasters", "26"],
          ].map(([label, n], i) => (
            <div
              key={label}
              className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-xs ${
                i === 1 ? "bg-surface text-ink" : "text-body"
              }`}
            >
              <span>{label}</span>
              <span className="font-mono text-muted">{n}</span>
            </div>
          ))}
          <div className="mt-0.5 border-t border-line px-2.5 py-1.5 text-xs text-faint">
            Clear AI annotations
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Ask the plan set anything ────────────────────────────────────────────── */
export function PlanChatMock() {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-paper shadow-sm">
      <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <span className="h-2 w-2 rounded-full bg-accent" />
        <span className="text-xs font-medium text-ink">AI Chat</span>
      </div>
      <div className="space-y-3 p-4">
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-surface px-3.5 py-2.5 text-sm text-body">
          Ask me anything about this project's structural drawings — I can look up rebar specs,
          dimensions, schedules, and details across all sheets.
        </div>
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-accent px-3.5 py-2.5 text-sm text-on-accent">
          Find all references of detail 1 on sheet S10.0
        </div>
        <div className="max-w-[90%] rounded-2xl rounded-tl-sm bg-surface px-3.5 py-2.5 text-sm text-body">
          Detail 1 from S10.0 is referenced 6 times — all on sheet S2.0:
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["S2.0", "S2.0", "S2.0", "S2.0", "S2.0", "S2.0"].map((s, i) => (
              <span
                key={i}
                className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent-ink"
              >
                {i + 1}. {s}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
        <div className="flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-faint">
          Ask about this plan set…
        </div>
        <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-on-accent">
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
            <path d="M2 8h10M8 4l4 4-4 4" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </span>
      </div>
    </div>
  );
}

/* ── Costed BOQ written to Google Sheets ──────────────────────────────────── */
export function BoqSheetMock() {
  const rows = [
    ["1", "RCC M30 — Suspended slab", "m³", "142.6", "8,450", "12,04,970"],
    ["2", "Reinforcement steel (Fe500D)", "MT", "18.4", "68,200", "12,54,880"],
    ["3", "Formwork — soffit & edges", "m²", "1,180", "540", "6,37,200"],
    ["4", "RCC M30 — Columns & pilasters", "m³", "46.2", "8,900", "4,11,180"],
  ];
  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-paper shadow-sm">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="grid h-5 w-5 place-items-center rounded bg-accent text-[10px] font-bold text-on-accent">
            ▦
          </span>
          <span className="text-xs font-medium text-ink">
            Bill of Quantities — Tender_047
          </span>
        </div>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[10px] text-accent-ink">
          live · synced
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-surface text-muted">
            <tr>
              {["#", "Description", "Unit", "Qty", "Rate ₹", "Amount ₹"].map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-t border-line">
                <td className="px-3 py-2 font-mono text-faint">{r[0]}</td>
                <td className="whitespace-nowrap px-3 py-2 text-body">{r[1]}</td>
                <td className="px-3 py-2 text-muted">{r[2]}</td>
                <td className="px-3 py-2 font-mono text-ink">{r[3]}</td>
                <td className="px-3 py-2 font-mono text-ink">{r[4]}</td>
                <td className="px-3 py-2 font-mono font-medium text-ink">{r[5]}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-line-strong bg-surface">
              <td className="px-3 py-2" colSpan={5}>
                <span className="font-medium text-ink">Subtotal (incl. risk buffer)</span>
              </td>
              <td className="px-3 py-2 font-mono font-semibold text-accent-ink">35,08,230</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Blueprint wireframe backdrop for the hero ────────────────────────────── */
export function BlueprintBackdrop({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 420"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
    >
      {/* ground line */}
      <path d="M20 360H620" strokeWidth="1.25" />
      {/* main structural frame (3 storeys) */}
      <g strokeLinejoin="round">
        <rect x="150" y="120" width="300" height="240" />
        <path d="M150 200H450M150 280H450" />
        <path d="M250 120V360M350 120V360" />
        {/* roof / setback volume */}
        <path d="M150 120L230 70H520L450 120" />
        <path d="M520 70V300L450 360" />
        <path d="M450 200L520 160M450 280L520 240" />
      </g>
      {/* columns / stilts */}
      <path d="M180 360V330M320 360V330M420 360V330" />
      {/* dimension ticks */}
      <g strokeWidth="0.75">
        <path d="M150 380H450" />
        <path d="M150 375V385M450 375V385M300 375V385" />
      </g>
      {/* setting-out grid marks */}
      <g strokeDasharray="3 5" strokeWidth="0.75" opacity="0.7">
        <path d="M60 40V400M110 40V400" />
        <path d="M40 100H600M40 160H600" />
      </g>
    </svg>
  );
}
