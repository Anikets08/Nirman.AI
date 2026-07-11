# 01 · Problem Statement

**Project:** construct.ai — a blueprint intelligence workspace for Indian construction & EPC teams
**Track:** Autonomous Orchestration with Managed Agents

---

## The problem

Turning a construction drawing into a **costed bid is still a slow, manual, error-prone job**.

Every EPC (Engineering-Procurement-Construction) contractor in India runs the same loop for every tender:

1. An engineer opens a dense tender drawing — A2 sheets full of plans, sections, reinforcement schedules, and figured dimensions.
2. They **read every element by hand** and measure it off the cross-sections.
3. They tally **100+ line items** into a Bill of Quantities (BOQ) — concrete volumes, steel weights, formwork areas.
4. They **chase current market rates** (cement, TMT steel, RMC) from scattered sources to price each line.
5. They add risk buffers and escalation assumptions, then assemble the financial proposal.

### Why it hurts

- **Slow:** manual BOQ takeoff takes ~15 days per tender.
- **Error-prone:** manual accuracy sits around 85% → the remaining 15% drives cost overruns *after* the bid is won.
- **A capacity ceiling:** the takeoff bottleneck caps how many tenders a firm can even bid on (≈40/year), directly limiting order-book growth.
- **Knowledge-locked:** the ability to read a drawing and price it lives in a few senior engineers' heads.

### This is validated, not hypothetical

PNC Infratech — a listed ₹6,769 Cr-revenue highway builder — commissioned a formal AI roadmap (SGN, Mar 2026) that names a **"BOQ Builder Agent"** doing exactly this workflow, sitting inside a **₹207.5 Cr/year** bid-management value pool, with **₹40 Cr/year** of cost-overrun avoidance from lifting BOQ accuracy 85% → 95%.

We are shipping that load-bearing agent.

---

## Who it's for

- **EPC contractors & civil engineers** preparing tenders for NHAI / MSRDC / state PWD projects.
- **Site engineers** who need to interrogate a drawing quickly, in the field, in their own language.
- **Estimators / QS teams** who live in spreadsheets and need the BOQ delivered where they already work.

## The single job of the product

> Let a user upload a real construction drawing, ask questions about any element on it, and get an accurate, source-grounded Bill of Quantities in ₹ — filed straight into their Google Sheet.

## Project success criteria

- Reads a **real Maharashtra PWD drawing** (bridge GAD/RCC, 50 KL OHT) — not a toy.
- Produces a **numerically defensible** takeoff (we can hand-verify the concrete volume live).
- Shows a **visible multi-agent orchestration** (fits the track).
- Lands the **Impact-in-India** story: ₹ rates, EPC tendering, local languages.

## What we explicitly do NOT build

- ❌ A dashboard as the main feature (banned category; also weak demo).
- ❌ A basic PDF chatbot / RAG demo (banned; and undifferentiated).
- ❌ Anything requiring IoT sensor data, ERP integration, or offline Gemma (out of scope / wrong track).
