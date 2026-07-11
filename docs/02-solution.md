# 02 · Solution

## The idea in one line

A **drawing-first workspace** where you upload a construction PDF, select any element on it, and a pipeline of AI agents reads it, measures it, prices it in ₹, and files the BOQ into your Google Sheet.

The blueprint itself is the home screen. Every answer is **anchored to an element on the sheet** — never a detached chat window or dashboard.

---

## Core experience

1. **Upload** a tender drawing PDF. The backend processes it once — renders each sheet, runs an initial "understanding" pass, and stores a structured **element index** (footings, walls, columns, rebar schedules, notes) so the system (and the LLM) already knows what's on each sheet.
2. **Explore** on a pan/zoom canvas. The drawing is the surface.
3. **Ask** — pick an element from the sheet's index; it **highlights on the canvas**, and an *"Ask AI"* chat opens **scoped to that element but with the whole sheet as context**: *"how much steel does this use,"* *"what's the concrete volume,"* *"what grade is this,"* *"explain this detail."* No re-processing — the answer is grounded in what we stored at upload.
4. **Estimate** — the project-level pipeline costs every ready element: read → measure → price → risk-check → write.
5. **Deliver** — the finished BOQ lives in the app and writes itself into a live Google Sheet the team already uses.

---

## The agent pipeline (the orchestration story)

A single agent would fail — reading a drawing, doing exact arithmetic, browsing for rates, and filing a deliverable are different jobs. We orchestrate a **visible 5-agent pipeline** with handoffs streamed to the UI:

| # | Agent | Job | Model / tool |
|---|-------|-----|--------------|
| A1 | **Drawing Reader** | Extract figured dimensions, rebar schedule, concrete grade from each drawing element | `gemini-3.5-flash` (vision) |
| A2 | **Quantity Surveyor** | Compute exact concrete/steel/formwork quantities | Flash + code execution |
| A3 | **Rate Analyst** | Ground current ₹ market rates from public Indian sources | Flash + Google Search |
| A4 | **Bid Risk Analyzer** | Add price-volatility buffer, read escalation clause | Flash (reasoning) |
| A5 | **Sheets Writer** | Write the BOQ into Google Sheets | gspread (deterministic, no LLM) |

The pipeline **ends by acting** — it doesn't just answer, it files the deliverable where the team works. That's the bar the "Autonomous Orchestration" track set: agents that safely use external tools to achieve a larger goal.

---

## Why it wins the rubric

- **Creativity (35%):** AI that reads real engineering blueprints and prices them — genuinely novel.
- **Live demo (25%):** a real government drawing → a costed BOQ appearing in a live sheet, in three minutes.
- **Impact in India (25%):** ₹ rates, EPC tendering, real government PWD drawings, rates grounded to the project's state SOR.
- **Technical depth (15%):** element-anchored multimodal extraction, cross-sheet element fusion, multi-agent orchestration with tool use.

---

## Persistence & sessions

Everything a user does — the uploaded drawing, the per-sheet element index, their element chats (questions and answers), and every BOQ run — is stored in a **local SQLite database** so work survives across sessions. Re-open the app and the project, its sheets, and its history are still there. (See implementation plan, Phase 0.)
