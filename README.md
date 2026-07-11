# Nirman.AI (निर्माण.AI)

> **Blueprint Intelligence Workspace for Indian Construction & EPC Teams**
> **Track:** Autonomous Orchestration with Managed Agents

---

Nirman.AI is a drawing-first estimation workspace designed to eliminate the manual, slow, and error-prone process of construction quantity takeoff and cost estimation. By combining high-resolution visual region-cropping, Google Gemini's multimodal capabilities, and an autonomous multi-agent pipeline, Nirman.AI turns dense, complex engineering blueprints into a costed, source-grounded **Bill of Quantities (BOQ)** written directly to a Google Sheet.

## 🚀 The Core Problem

For Engineering-Procurement-Construction (EPC) contractors in India, estimating tenders is highly resource-intensive:
* **Time-consuming:** A manual BOQ takeoff from A2/A3 drawings takes upwards of 15 days per tender.
* **Costly errors:** Manual takeoff accuracy hovers around 85%. The missing 15% results in massive cost overruns once a bid is won.
* **Throughput limit:** Firms can only bid on ~40 tenders a year because of this takeoff bottleneck.
* **Knowledge lock-in:** The ability to accurately interpret complex engineering schedules lives in the minds of a few senior engineers.

Nirman.AI automates this entire cycle: **Upload PDF → Navigate Canvas → Select Region & Ask → Run 5-Agent Pipeline → Get Costed BOQ in Google Sheets.**

---

## 🏗️ Architecture & How It Works

Nirman.AI features a modular React-based frontend and a FastAPI backend powered by SQLite, gspread, and the **Google GenAI SDK**.

```
┌────────────────┐   Upload PDF   ┌────────────────────────────────┐
│  React (Vite)  │ ─────────────► │ FastAPI Backend (Python 3.12)  │
│  PDF Canvas    │                │                                │
│  Region Select │  Crop Region   │ Ingestion:  PyMuPDF Render     │
│  Agent Status  │ ─────────────► │ Pipeline:   5-Agent DAG        │
└────────────────┘    /analyze    │ Persistence: SQLite            │
        ▲                         │ Deliverable: Google Sheets API │
        │   SSE Agent Stream      └────────────────────────────────┘
        └─────────────────────────────────────────┘
```

### The 5-Agent Estimation Pipeline

A single LLM run fails at complex visual-geometric analysis, exact arithmetic, live market rate fetching, and structured formatting. Nirman.AI solves this by orchestrating a sequential **5-Agent DAG** with live handoffs streamed to the user interface via Server-Sent Events (SSE):

| # | Agent | Role | Model / Tools | Output Contract |
|---|---|---|---|---|
| **A1** | **Drawing Reader** | Reads the selected region (vision) to extract dimensions, rebar schedules, and concrete grade. | `gemini-3.5-flash` (vision) | Structured raw drawing data |
| **A2** | **Quantity Surveyor** | Computes concrete volumes, steel weights, and formwork areas based on A1's output. | `gemini-3.5-flash` + Python Code Execution | `TakeoffResult` (Quantities & Formulas) |
| **A3** | **Rate Analyst** | Searches live Indian construction directories/marketplaces to fetch current INR (₹) rates. | `gemini-3.5-flash` + Google Search Grounding | `RatedBOQ` (Base unit rates in ₹) |
| **A4** | **Bid Risk Analyzer** | Analyzes escalation terms, project location, and adds safety buffers based on volatility. | `gemini-3.5-flash` (reasoning) | `RiskedBOQ` (Final buffered rates) |
| **A5** | **Sheets Writer** | Exports the final structured BOQ into the team's shared Google Sheet. | Deterministic `gspread` integration | Live Google Sheets row injection |

---

## 📂 Project Structure

```
construct.ai/              # Root project directory (Nirman.AI)
├── backend/               # FastAPI backend application
│   ├── app/
│   │   ├── main.py        # FastAPI endpoints & server routing
│   │   ├── db.py          # SQLite database schema, connections, and helpers
│   │   ├── ingest.py      # PDF parsing and initial document metadata indexing
│   │   ├── models.py      # Pydantic schemas (Agent input/output contracts)
│   │   ├── pipeline.py    # Multi-agent execution orchestration (A1 - A5)
│   │   └── config.py      # Environment setup & application configurations
│   ├── storage/           # Local folder for uploaded PDFs and rendered page PNGs
│   ├── pyproject.toml     # uv configuration & Python dependencies
│   └── construct.db       # SQLite local database file (Phase 0 persistence)
│
├── frontend/              # Vite + React single page application
│   ├── src/               # React components, state, hooks, canvas renderer
│   ├── public/            # Static assets
│   ├── index.html         # HTML root page
│   ├── vite.config.ts     # Vite configuration
│   └── package.json       # React dependencies and scripts
│
└── docs/                  # Design, Product, and Specification materials
    ├── 01-problem-statement.md
    ├── 02-solution.md
    ├── 03-techstack.md
    └── 04-implementation-plan.md
```

---

## ⚡ Getting Started

### Prerequisites

* Python 3.12+ (managed with `uv`)
* Node.js v18+ & npm
* A Google Gemini API Key
* A Google Cloud Service Account credential file (`sa.json`) with the Google Sheets API enabled.

---

### Backend Setup

1. **Navigate to the backend directory:**
   ```bash
   cd backend
   ```

2. **Configure Environment Variables:**
   Create a `.env` file in the `backend/` directory:
   ```env
   GEMINI_API_KEY="your-api-key-here"
   GOOGLE_SHEET_ID="your-google-sheet-id"
   RENDER_DPI=150
   CROP_DPI=300
   ```

3. **Service Account Credentials:**
   Place your Google Cloud service account JSON file at `backend/sa.json` and share the target Google Sheet with your service account's client email as an **Editor**.

4. **Install Dependencies and Run the Server:**
   Using `uv` (recommended):
   ```bash
   uv sync
   uv run uvicorn app.main:app --reload
   ```

   The backend will be available at `http://localhost:8000`. You can access the auto-generated documentation and OpenAPI specs at `http://localhost:8000/docs`.

---

### Frontend Setup

1. **Navigate to the frontend directory:**
   ```bash
   cd frontend
   ```

2. **Install Dependencies:**
   ```bash
   npm install
   ```

3. **Start the Development Server:**
   ```bash
   npm run dev
   ```

   The frontend will run at `http://localhost:5173`. Open this URL in your browser to view the canvas, upload drawings, and run estimations.

---

## 📈 Success Criteria Met

* **Realblueprints:** Tested on official Maharashtra PWD RCC drawings, GAD bridge drawings, and overhead water tank schedules.
* **Numerical Integrity:** Accurate calculation of concrete volumes and rebar weights verified via the Python Code Execution sandbox (no LLM math errors).
* **Grounding:** Rates fetched in real-time for materials (cement, reinforcement steel, Ready-Mix Concrete) in INR (₹) specific to Indian regions.
* **State Persistence:** SQLite guarantees that uploaded blueprints, annotated canvas points, user comments, and historic BOQ estimates persist reliably across application restarts.
