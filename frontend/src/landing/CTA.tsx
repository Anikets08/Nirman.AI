import { Link } from "react-router-dom";

export function CTA() {
  return (
    <section id="contact" className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="relative overflow-hidden rounded-3xl border border-line bg-paper px-8 py-16 text-center sm:px-16">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent-soft blur-3xl" />
          <div className="relative">
            <span className="eyebrow">Get started</span>
            <h2 className="mx-auto mt-5 max-w-2xl text-4xl font-semibold leading-[1.05] tracking-tight text-ink sm:text-5xl">
              Turn your next tender into a bid in hours, not weeks.
            </h2>
            <p className="mx-auto mt-5 max-w-md font-mono text-sm leading-relaxed text-body">
              Upload a real drawing and watch the pipeline produce a source-grounded, costed BOQ —
              no setup required.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link to="/app" className="btn-primary px-6 py-3 text-[15px]">
                Open the workspace
              </Link>
              <a
                href="mailto:hello@nirman.ai"
                className="btn-ghost px-6 py-3 text-[15px]"
              >
                Book a demo
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
