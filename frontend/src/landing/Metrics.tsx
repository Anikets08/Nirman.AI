const STATS = [
  {
    value: "15 d → min",
    label: "per-tender takeoff",
    body: "The manual loop — reading every element, tallying 100+ BOQ lines, chasing rates — becomes one upload and a pipeline run.",
  },
  {
    value: "5",
    label: "agents, streamed live",
    body: "Vision reading, Python-sandbox arithmetic, live ₹ rate search, risk buffering, and a deterministic Sheets writer — you watch every handoff.",
  },
  {
    value: "0",
    label: "invented numbers",
    body: "Dimensions come only from figured values printed on the drawing; quantities are computed in code; anything missing is flagged — never guessed.",
  },
];

export function Metrics() {
  return (
    <section id="metrics" className="border-t border-line bg-paper">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-20 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)] lg:gap-16">
        <div>
          <span className="eyebrow">Metrics</span>
          <h2 className="mt-4 text-4xl font-semibold leading-tight tracking-tight text-ink">
            The numbers estimators care about.
          </h2>
          <p className="mt-6 max-w-sm font-mono text-sm leading-relaxed text-body">
            Nirman.AI compresses every slow part of the estimating workflow — so your team moves
            faster at every stage, from plan upload to a costed BOQ.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {STATS.map((s) => (
            <div
              key={s.label}
              className="flex flex-col rounded-2xl border border-line bg-surface p-6"
            >
              <div className="text-4xl font-semibold tracking-tight text-ink">{s.value}</div>
              <div className="mt-1 text-sm text-body">{s.label}</div>
              <p className="mt-8 font-mono text-xs leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
