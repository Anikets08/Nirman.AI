import type { ReactNode } from "react";
import {
  BoqSheetMock,
  PlanChatMock,
  SheetIndexMock,
  StructureFusionMock,
  Truth3DMock,
} from "./mockups";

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
            From tender-PDF upload to a costed BOQ in Google Sheets — every answer anchored to an
            element on the drawing, never a detached chat window.
          </p>
        </div>

        <div className="mt-20 space-y-24">
          <FeatureRow
            eyebrow="Sheet intelligence"
            title="Every sheet indexed the moment you upload"
            body="One understanding pass at ingest reads the title block, general notes, and material grades — and maps every titled view with its bounding box. Rebar schedules arrive already transcribed, row by row. Select an element and it highlights on the drawing, ready to interrogate."
            visual={<SheetIndexMock />}
          />
          <FeatureRow
            flip
            eyebrow="Grounded answers"
            title="Ask any element, get a defensible answer"
            body="Element-scoped chat, grounded in the whole drawing set. Ask for steel, concrete, or grades and it computes — formula shown, sources cited. If a dimension isn't on the drawings, it tells you what's missing instead of inventing it."
            visual={<PlanChatMock />}
          />
          <FeatureRow
            eyebrow="Cross-sheet fusion"
            title="One element, four sheets — fused into one index"
            body="A tank wall has its plan on one sheet, levels on the GAD, grade in the notes, rebar in a schedule. The Structure Mapper fuses the set into a single bill of elements — each traced to its sources and flagged ready, missing dims, or out of scope. So a layout sheet can never fabricate a BOQ."
            visual={<StructureFusionMock />}
          />
          <FeatureRow
            flip
            eyebrow="Truth-3D"
            title="The drawing set, rebuilt in measurable 3D"
            body="Every solid is sized only from figured dimensions read off the sheets — grades colour-coded, water filled to its FSL, live section cut, a human figure for scale. Click any part and jump to the exact sheet it was read from. Nothing generated; everything traceable."
            visual={<Truth3DMock />}
          />
          <FeatureRow
            eyebrow="Deliverable"
            title="Five agents. One costed BOQ, filed where you work"
            body="Quantities computed in a Python sandbox — never LLM arithmetic — priced against the project state's Schedule of Rates via live search, buffered for risk, and written as a fresh tab into your team's Google Sheet. Formula and source on every line."
            visual={<BoqSheetMock />}
          />
        </div>
      </div>
    </section>
  );
}
