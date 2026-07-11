# 02 · Solution

## The idea in one line

A **drawing-first workspace** where you upload a construction PDF, select any region, and a pipeline of AI agents reads it, measures it, prices it in ₹, and files the BOQ into your Google Sheet.

The blueprint itself is the home screen. Every answer is **anchored to a position on the sheet** — never a detached chat window or dashboard.

---

## Core experience

1. **Upload** a tender drawing PDF. The backend processes it once — renders each sheet, runs an initial "understanding" pass, and stores a structured index so the system (and the LLM) knows what each sheet is.
2. **Explore** on a pan/zoom canvas. The drawing is the surface.
3. **Ask** — draw a box over a region (a footing, a rebar schedule, a section) and ask in plain language: *"explain this,"* *"what's the concrete volume here."*
4. **Estimate** — "cost this element" fires the agent pipeline: read → measure → price → risk-check → write.
5. **Deliver** — the finished BOQ writes itself into a live Google Sheet the team already uses.
6. **Collaborate** — pinned comments at exact coordinates; an "Ask AI" reply answers with the pinned region as context.

---

## The agent pipeline (the orchestration story)

A single agent would fail — reading a drawing, doing exact arithmetic, browsing for rates, and filing a deliverable are different jobs. We orchestrate a **visible 5-agent pipeline** with handoffs streamed to the UI:

| # | Agent | Job | Model / tool |
|---|-------|-----|--------------|
| A1 | **Drawing Reader** | Extract figured dimensions, rebar schedule, concrete grade from the selected region | `gemini-3.5-flash` (vision) |
| A2 | **Quantity Surveyor** | Compute exact concrete/steel/formwork quantities | Flash + code execution |
| A3 | **Rate Analyst** | Ground current ₹ market rates from public Indian sources | Flash + Google Search |
| A4 | **Bid Risk Analyzer** | Add price-volatility buffer, read escalation clause | Flash (reasoning) |
| A5 | **Sheets Writer** | Write the BOQ into Google Sheets | gspread (deterministic, no LLM) |

The pipeline **ends by acting** — it doesn't just answer, it files the deliverable where the team works. That's the bar the "Autonomous Orchestration" track set: agents that safely use external tools to achieve a larger goal.

---

## Why it wins the rubric

- **Creativity (35%):** AI that reads real engineering blueprints and prices them — genuinely novel.
- **Live demo (25%):** a real government drawing → a costed BOQ appearing in a live sheet, in three minutes.
- **Impact in India (25%):** ₹ rates, EPC tendering, Maharashtra PWD drawings, Hindi/Kannada voice.
- **Technical depth (15%):** high-res region cropping, multimodal extraction, multi-agent orchestration with tool use.

---

## Stretch: multilingual voice

If the MVP lands early, a site engineer asks about a region **by voice in Hindi/Kannada** via the Gemini Live API and hears the answer back — a memorable closer that doubles down on Impact-in-India. Hard cut-line if it isn't working in rehearsal (see implementation plan).

---

## Persistence & sessions

Everything a user does — the uploaded drawing, the per-sheet index, their questions and answers, pinned comments, and every BOQ run — is stored in a **local SQLite database** so work survives across sessions. Re-open the app and the project, its sheets, and its history are still there. (See implementation plan, Phase 0.)
