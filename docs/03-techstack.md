# 03 · Tech Stack

**Principle:** Google-native for all AI. Python backend managed with `uv`. Everything optimized to ship a working live demo in ~6.5 hours.

---

## Verdict

| Layer | Choice | Notes |
|-------|--------|-------|
| **Frontend** | React 18 + Vite + TypeScript + Tailwind | Lean, no heavy component library |
| **PDF rendering** | `pdfjs-dist` (pdf.js) on `<canvas>` | CSS-transform pan/zoom; client-side high-res region crop |
| **Backend** | Python 3.12, **FastAPI + uvicorn** | Single local process |
| **Package manager** | **uv** (astral) | `uv init` / `uv add` / `uv run` |
| **PDF ingestion (server)** | **PyMuPDF (`pymupdf`/fitz)** | One-time processing on upload: render sheets, build index |
| **AI SDK** | **`google-genai`** | The current Gemini SDK (NOT the deprecated `google-generativeai`) |
| **Orchestration** | **Hand-rolled asyncio pipeline** over `google-genai` | ADK evaluated and rejected for this scope — see below |
| **Persistence** | **SQLite** (stdlib `sqlite3`) | Cross-session storage of projects, sheets, Q&A, comments, BOQs |
| **Sheets** | **gspread** + **service account** | Zero OAuth in the demo |
| **Voice (stretch)** | Gemini Live API over FastAPI WebSocket | `gemini-3.1-flash-live-preview` |
| **Hosting** | None — run locally on the demo laptop | Deployment buys no judging points |

---

## Models (Google Gemini Models)

| Task | Model |
|------|-------|
| Vision extraction, arithmetic, grounding, reasoning (A1–A4) | `gemini-3.5-flash` |
| Voice Q&A (stretch) | `gemini-3.1-flash-live-preview` |
| Non-realtime "read summary aloud" fallback | `gemini-3.1-flash-tts-preview` |
| Optional managed-agent garnish (post-MVP only) | `antigravity-preview-05-2026` (Interactions API) |

### Built-in Gemini tools we use
- **Google Search grounding** — live ₹ market rates (A3)
- **Code execution** — exact takeoff arithmetic (A2)
- **Function calling / structured output** — JSON contracts between agents

> ⚠️ **Gotcha:** Gemini can't combine a built-in tool (Search / code exec) with `response_schema` JSON in the *same* call. So A2 and A3 are each **two calls**: (1) tool-using call → free text, (2) a cheap "coerce to this schema" call.

---

## Why NOT ADK (Agent Development Kit)

ADK (https://adk.dev/) is Google's real, production-grade, Python-first agent framework — graph workflows, sequential/parallel runners, A2A protocol, sessions & memory.

**We evaluated it and chose hand-rolled orchestration instead**, because:

- Our pipeline is a **deterministic linear DAG** (A1→A5) — no dynamic routing, no agent negotiation, no loops. ADK's value shows up for open-ended, self-directing agents; here it's abstraction tax.
- Every ADK benefit we'd use (code execution, Search grounding, structured output) is **native to the `google-genai` SDK** — the whole pipeline is ~150 lines of asyncio.
- The team is new to *both* ADK and the Gemini SDK. On a 6.5h clock: **learn one thing, not two.**

**Track mitigation:** we still present five autonomous agents with visible handoffs and per-agent tool use, and *optionally* fire an Antigravity managed agent (iAPI) as a 30-min garnish if we're ahead — never on the critical path.

---

## Dependencies (`pyproject.toml`)

```toml
[project]
name = "construct-ai"
requires-python = ">=3.12"
dependencies = [
    "google-genai>=1.0",        # Gemini SDK
    "fastapi>=0.115",
    "uvicorn[standard]>=0.30",
    "pymupdf>=1.24",            # server-side PDF ingestion
    "gspread>=6.1",             # Google Sheets
    "pydantic>=2.7",            # schemas / structured output
    "python-dotenv>=1.0",
    "websockets>=13.0",        # Live API proxy (stretch)
]
```

`.env`: `GEMINI_API_KEY`, `GOOGLE_SHEET_ID`; service-account JSON at `./sa.json`.
