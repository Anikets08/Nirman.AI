import { Link } from "react-router-dom";
import { BlueprintBackdrop } from "./mockups";

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-paper">
      {/* faint blueprint wireframe, right side */}
      <BlueprintBackdrop className="pointer-events-none absolute -right-10 top-10 hidden h-[520px] w-[820px] text-line-strong opacity-70 lg:block" />
      {/* soft accent wash */}
      <div className="pointer-events-none absolute -left-40 -top-40 h-96 w-96 rounded-full bg-accent-soft blur-3xl" />

      <div className="relative mx-auto max-w-6xl px-6 pb-24 pt-16 sm:pt-24">
        <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-xs text-body">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          Built for Indian EPC &amp; contracting teams
        </span>

        <h1 className="mt-7 max-w-3xl text-5xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-7xl">
          Faster takeoffs.
          <br />
          Sharper estimates.
          <br />
          More bids.
        </h1>

        <p className="mt-6 max-w-xl font-mono text-sm leading-relaxed text-body sm:text-[15px]">
          Upload a tender drawing. Nirman.AI indexes every sheet, answers questions about any
          element, rebuilds the structure in measurable 3D, and runs a five-agent pipeline that
          files a costed, source-grounded BOQ into your Google Sheet.
        </p>

        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link to="/app" className="btn-primary px-6 py-3 text-[15px]">
            See the demo
          </Link>
          <a href="#pipeline" className="btn-ghost px-6 py-3 text-[15px]">
            How it works
          </a>
        </div>

        <div className="mt-8 flex flex-wrap gap-2">
          {[
            "Element-anchored Q&A",
            "Truth-3D model",
            "Python-exact quantities",
            "Live ₹ rates",
            "Writes to Google Sheets",
          ].map((c) => (
            <span
              key={c}
              className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-muted"
            >
              {c}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
