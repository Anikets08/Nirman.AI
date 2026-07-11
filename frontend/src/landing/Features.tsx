import type { ReactNode } from "react";
import { BoqSheetMock, ElementDetectionMock, PlanChatMock } from "./mockups";

function FeatureRow({
  eyebrow,
  title,
  body,
  visual,
  flip = false,
}: {
  eyebrow: string;
  title: string;
  body: ReactNode;
  visual: ReactNode;
  flip?: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className={flip ? "lg:order-2" : ""}>
        <span className="font-mono text-xs uppercase tracking-[0.16em] text-accent">
          {eyebrow}
        </span>
        <h3 className="mt-3 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          {title}
        </h3>
        <p className="mt-4 max-w-md font-mono text-sm leading-relaxed text-body">{body}</p>
      </div>
      <div className={flip ? "lg:order-1" : ""}>{visual}</div>
    </div>
  );
}

export function Features() {
  return (
    <section id="features" className="border-t border-line bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-24">
        <div className="max-w-2xl">
          <span className="eyebrow">Core features</span>
          <h2 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-tight text-ink sm:text-5xl">
            Built around how Indian estimators actually work
          </h2>
          <p className="mt-5 max-w-lg font-mono text-sm leading-relaxed text-body">
            From plan upload to a costed BOQ in Google Sheets — Nirman.AI handles the most
            time-consuming parts of your estimating workflow.
          </p>
        </div>

        <div className="mt-20 space-y-24">
          <FeatureRow
            eyebrow="Detection"
            title="AI-powered element detection"
            body="Nirman.AI finds slabs, columns, walls, and footings on your tender drawings — then hands them over for you to review, adjust, and lock in before takeoff."
            visual={<ElementDetectionMock />}
          />
          <FeatureRow
            flip
            eyebrow="Grounded answers"
            title="Ask the plan set anything"
            body="Ask about any detail, dimension, or spec and get an answer in seconds with a direct link back to the source sheet — fast enough to use mid-takeoff, grounded enough to defend in a bid review."
            visual={<PlanChatMock />}
          />
          <FeatureRow
            eyebrow="Deliverable"
            title="From drawing to a costed BOQ"
            body="Quantities are computed, priced against live Indian material rates in ₹, buffered for risk, and written straight into your team's shared Google Sheet — sourced back to the drawing every step."
            visual={<BoqSheetMock />}
          />
        </div>
      </div>
    </section>
  );
}
