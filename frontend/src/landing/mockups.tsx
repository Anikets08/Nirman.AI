// Self-contained product mockups for the landing page. These are built from
// divs/SVG (no screenshots) so they stay crisp, themeable, and truthful to what
// Nirman.AI actually does: index every sheet at upload, answer element-anchored
// questions, fuse elements across sheets, rebuild the structure in 3D, and write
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

/* ── Per-sheet element index (built once at upload) ───────────────────────── */
export function SheetIndexMock() {
  const elements = [
    { kind: "section", label: "SECTION A-A", meta: "1:75", active: true },
    { kind: "schedule", label: "SCHEDULE OF REINFORCEMENT", meta: "28 rows transcribed" },
    { kind: "plan", label: "FOUNDATION PLAN", meta: "1:100" },
    { kind: "notes", label: "GENERAL NOTES", meta: "M30 · M25 · Fe-500" },
  ];
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-surface">
      <PlanGrid />
      {/* the selected element's stored bbox, highlighted on the drawing */}
      <div className="absolute left-[8%] top-[18%] h-[46%] w-[38%] rounded-sm border-2 border-accent bg-accent/10">
        <span className="absolute -top-5 left-0 whitespace-nowrap font-mono text-[10px] text-accent">
          SECTION A-A · bbox from index
        </span>
      </div>
      <div className="absolute bottom-[12%] left-[14%] h-[18%] w-[26%] rounded-sm border border-line-strong/60" />

      {/* the sheet's element index panel */}
      <div className="absolute right-3 top-3 w-60 rounded-lg border border-line bg-paper p-1 shadow-lg">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <span className="font-mono text-[10px] uppercase tracking-wide text-muted">
            Sheet index
          </span>
          <span className="font-mono text-[10px] text-faint">indexed at upload</span>
        </div>
        {elements.map((e) => (
          <div
            key={e.label}
            className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs ${
              e.active ? "bg-accent-soft text-accent-ink" : "text-body"
            }`}
          >
            <span className="min-w-0">
              <span className="mr-1.5 rounded bg-surface-2 px-1 py-px font-mono text-[9px] uppercase text-muted">
                {e.kind}
              </span>
              <span className="truncate">{e.label}</span>
            </span>
            <span className="shrink-0 font-mono text-[9px] text-muted">{e.meta}</span>
          </div>
        ))}
        <div className="mt-0.5 flex items-center justify-between border-t border-line px-2.5 py-1.5">
          <span className="text-xs text-faint">Selected: SECTION A-A</span>
          <span className="rounded-md bg-accent px-2 py-0.5 text-[10px] font-medium text-on-accent">
            Ask AI →
          </span>
        </div>
      </div>
    </div>
  );
}

/* ── Element-anchored Q&A (grounded, formula shown, honest about gaps) ────── */
export function PlanChatMock() {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-paper shadow-sm">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-accent" />
          <span className="text-xs font-medium text-ink">Ask AI · Container Wall</span>
        </div>
        <span className="font-mono text-[10px] text-muted">grounded in the whole set</span>
      </div>
      <div className="space-y-3 p-4">
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-accent px-3.5 py-2.5 text-sm text-on-accent">
          How much reinforcement steel does this wall use?
        </div>
        <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-surface px-3.5 py-2.5 text-sm text-body">
          <span className="font-semibold text-ink">≈ 1,175 kg Fe-500</span> for the container wall
          (Ø4650 i/d, 200 thk, H 3500):
          <div className="mt-2 rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono text-[11px] text-muted">
            8Ø @ 150 c/c both ways · kg/m = d²/162 × cut length × nos
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[10px] text-accent-ink">
              schedule · sheet 4
            </span>
            <span className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[10px] text-accent-ink">
              height · GAD sheet 2
            </span>
            <span className="rounded-md bg-warn/15 px-2 py-0.5 font-mono text-[10px] text-warn">
              cover assumed per IS 3370 note
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
        <div className="flex-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-faint">
          Ask about this element…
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

/* ── Structure Mapper: elements fused across sheets, with honest statuses ─── */
export function StructureFusionMock() {
  const rows = [
    {
      icon: "✅",
      name: "Container Wall",
      grade: "M30",
      status: "ready",
      cls: "text-accent",
      note: "Ø4650 + 200 thk (p3) · height (GAD p1) · rebar (p3)",
    },
    {
      icon: "✅",
      name: "Staging Column ×4",
      grade: "M25",
      status: "ready",
      cls: "text-accent",
      note: "Ø400 (p2) · staging height 14 m (p1)",
    },
    {
      icon: "🟡",
      name: "Plinth Beam",
      grade: "M25",
      status: "needs dims",
      cls: "text-warn",
      note: "missing: beam depth — surfaced, not invented",
    },
    {
      icon: "⛔",
      name: "Chain-link fencing",
      grade: null,
      status: "out of scope",
      cls: "text-muted",
      note: "layout note: approved separately",
    },
  ];
  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-paper shadow-sm">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-xs font-medium text-ink">Project elements</span>
        <span className="font-mono text-[10px] text-muted">fused across 4 sheets</span>
      </div>
      <ul className="space-y-1.5 p-3">
        {rows.map((r) => (
          <li key={r.name} className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs">
            <div className="flex items-center gap-2">
              <span>{r.icon}</span>
              <span className="flex-1 text-ink">{r.name}</span>
              {r.grade && (
                <span className="rounded bg-surface-2 px-1 font-mono text-[10px] text-body">
                  {r.grade}
                </span>
              )}
              <span className={`font-mono text-[10px] ${r.cls}`}>{r.status}</span>
            </div>
            <p className="mt-0.5 pl-6 font-mono text-[10px] text-muted">{r.note}</p>
          </li>
        ))}
      </ul>
      <div className="border-t border-line px-4 py-2 font-mono text-[10px] text-faint">
        layout &amp; key-plan sheets contribute 0 line items — no confabulated BOQ
      </div>
    </div>
  );
}

/* ── Truth-3D viewer (mirrors the real workspace 3D tab) ──────────────────── */
export function Truth3DMock() {
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-line bg-[#0b1120]">
      {/* isometric-ish OHT drawn to the mapper's real numbers */}
      <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
        {/* ground + grid */}
        <line x1="10" y1="182" x2="190" y2="182" stroke="#334155" strokeWidth="1" />
        <line x1="30" y1="190" x2="170" y2="190" stroke="#1e293b" strokeWidth="0.75" />
        {/* footings + PCC (M25 / M15) */}
        {[52, 136].map((x) => (
          <g key={x}>
            <rect x={x - 4} y={176} width={20} height={6} fill="#94a3b8" opacity="0.9" />
            <rect x={x - 7} y={182} width={26} height={3} fill="#64748b" opacity="0.7" />
          </g>
        ))}
        {/* columns (M25) */}
        <rect x="58" y="86" width="5" height="90" fill="#f59e0b" opacity="0.95" />
        <rect x="138" y="86" width="5" height="90" fill="#f59e0b" opacity="0.95" />
        <rect x="76" y="82" width="4" height="94" fill="#b45309" opacity="0.55" />
        <rect x="120" y="82" width="4" height="94" fill="#b45309" opacity="0.55" />
        {/* bracing rings */}
        {[100, 128, 156].map((y) => (
          <line key={y} x1="58" y1={y} x2="143" y2={y} stroke="#f59e0b" strokeWidth="2.5" opacity="0.8" />
        ))}
        {/* container (M30): bottom ellipse, wall, top ellipse */}
        <ellipse cx="100" cy="84" rx="56" ry="10" fill="#0f2e2b" stroke="#2dd4bf" strokeWidth="1.5" />
        <rect x="44" y="38" width="112" height="46" fill="#123f3a" stroke="#2dd4bf" strokeWidth="1.5" />
        {/* water to FSL (free board left empty) */}
        <rect x="46" y="50" width="108" height="32" fill="#38bdf8" opacity="0.4" />
        <ellipse cx="100" cy="50" rx="54" ry="8" fill="#38bdf8" opacity="0.55" />
        <ellipse cx="100" cy="38" rx="56" ry="10" fill="#134e4a" stroke="#2dd4bf" strokeWidth="1.5" />
        {/* section-cut line */}
        <line x1="100" y1="20" x2="100" y2="196" stroke="#38bdf8" strokeWidth="0.75" strokeDasharray="4 4" opacity="0.5" />
        {/* 1.7 m scale figure */}
        <circle cx="176" cy="171" r="2.2" fill="#94a3b8" />
        <rect x="174.4" y="173.5" width="3.2" height="8.5" rx="1.6" fill="#94a3b8" />
      </svg>

      {/* meta overlay — same content as the real viewer */}
      <div className="absolute left-3 top-3 rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white/90 backdrop-blur">
        <div className="font-semibold">Truth-3D · overhead water tank</div>
        <div className="mt-0.5 text-white/60">50 KL · 14 m staging · 4 columns</div>
        <div className="mt-0.5 text-[#38bdf8]">computed water volume ≈ 50.9 KL</div>
      </div>

      {/* grade legend — colours match the workspace */}
      <div className="absolute bottom-3 left-3 rounded-lg border border-white/10 bg-black/40 p-2 text-[10px] text-white/80 backdrop-blur">
        {[
          ["#2dd4bf", "M30 · water-retaining"],
          ["#f59e0b", "M25 · staging"],
          ["#94a3b8", "M15 · PCC"],
          ["#38bdf8", "Water body"],
        ].map(([c, l]) => (
          <div key={l} className="flex items-center gap-1.5 py-px">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />
            <span>{l}</span>
          </div>
        ))}
      </div>

      {/* provenance card — click any part → its source sheet */}
      <div className="absolute bottom-3 right-3 w-44 rounded-lg border border-white/10 bg-black/60 p-2.5 text-[10px] text-white/85 backdrop-blur">
        <div className="text-xs font-semibold">Container wall</div>
        <div className="mt-1 flex gap-1">
          <span className="rounded bg-[#2dd4bf] px-1 py-px font-medium text-black">M30</span>
          <span className="rounded bg-white/10 px-1 py-px uppercase text-white/70">wall</span>
        </div>
        <div className="mt-1.5 text-white/60">Ø4650 i/d · 200 wall · 3500 H</div>
        <span className="mt-1.5 inline-block rounded border border-sky-400/40 bg-sky-400/10 px-1.5 py-0.5 text-sky-300">
          View on sheet 3 →
        </span>
      </div>
    </div>
  );
}

/* ── Costed BOQ written to Google Sheets ──────────────────────────────────── */
export function BoqSheetMock() {
  const rows = [
    ["1", "RCC M30 — Container wall", "cum", "10.67", "8,450", "90,161"],
    ["2", "RCC M25 — Staging columns ×4", "cum", "8.17", "7,100", "58,007"],
    ["3", "Reinforcement steel (Fe-500)", "kg", "2,180", "72", "1,56,960"],
    ["4", "Formwork — walls & soffits", "sqm", "128", "540", "69,120"],
  ];
  return (
    <div className="w-full overflow-hidden rounded-xl border border-line bg-paper shadow-sm">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="grid h-5 w-5 place-items-center rounded bg-accent text-[10px] font-bold text-on-accent">
            ▦
          </span>
          <span className="text-xs font-medium text-ink">
            Bill of Quantities — 50 KL OHT
          </span>
        </div>
        <span className="rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[10px] text-accent-ink">
          fresh tab per run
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
                <span className="font-medium text-ink">Total incl. risk buffer</span>
                <span className="ml-2 font-mono text-[10px] text-muted">
                  rates: state SSR via live search
                </span>
              </td>
              <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-accent-ink">
                ₹6.09 L
              </td>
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
