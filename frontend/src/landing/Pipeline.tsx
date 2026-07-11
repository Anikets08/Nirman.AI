const AGENTS = [
  {
    id: "A1",
    name: "Drawing Reader",
    body: "Reads the selected region with vision to extract dimensions, rebar schedules, and concrete grade.",
    tag: "Gemini · vision",
  },
  {
    id: "A2",
    name: "Quantity Surveyor",
    body: "Computes concrete volumes, steel weights, and formwork areas — in a Python sandbox, not by guesswork.",
    tag: "Code execution",
  },
  {
    id: "A3",
    name: "Rate Analyst",
    body: "Searches live Indian material directories to fetch current INR rates for cement, steel, and RMC.",
    tag: "Search grounding",
  },
  {
    id: "A4",
    name: "Bid Risk Analyzer",
    body: "Weighs escalation terms, location, and volatility, then adds the right safety buffer to each rate.",
    tag: "Reasoning",
  },
  {
    id: "A5",
    name: "Sheets Writer",
    body: "Exports the final structured BOQ straight into your team's shared Google Sheet.",
    tag: "gspread",
  },
];

export function Pipeline() {
  return (
    <section id="pipeline" className="border-t border-line bg-paper">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="max-w-2xl">
          <span className="eyebrow">How it works</span>
          <h2 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-tight text-ink sm:text-5xl">
            Five agents. One costed BOQ.
          </h2>
          <p className="mt-5 max-w-xl font-mono text-sm leading-relaxed text-body">
            A single model fails at visual geometry, exact arithmetic, live pricing, and structured
            output all at once. Nirman.AI runs a sequential 5-agent pipeline, streamed live so you
            watch each handoff happen.
          </p>
        </div>

        <ol className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {AGENTS.map((a, i) => (
            <li
              key={a.id}
              className="relative flex flex-col rounded-2xl border border-line bg-surface p-5"
            >
              <div className="flex items-center justify-between">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent font-mono text-xs font-semibold text-on-accent">
                  {a.id}
                </span>
                {i < AGENTS.length - 1 && (
                  <span className="font-mono text-line-strong" aria-hidden="true">
                    →
                  </span>
                )}
              </div>
              <h3 className="mt-4 text-base font-semibold tracking-tight text-ink">{a.name}</h3>
              <p className="mt-2 flex-1 font-mono text-xs leading-relaxed text-muted">{a.body}</p>
              <span className="mt-4 inline-flex w-fit rounded-full bg-accent-soft px-2.5 py-1 font-mono text-[10px] uppercase tracking-wide text-accent-ink">
                {a.tag}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
