# Metronome Technical Take‑Home
**Jus K. Buckingham**

---

# Assignment Checklist Mapping

## Part One

1. **Sample event payload** → See "Usage Event Design" section (JSON example included)
2. **Billable metrics created** → See "Billable Metrics" section
3. **Three example customers** → Created in Metronome UI (used in `ingest-random.ts`)
4. **Usage generation script (hundreds of events)** → `scripts/ingest-random.ts`
5. **Products created per billable metric** → See "Pricing Model" + Product mapping notes
6. **Rate card ($0.54 AWS / $0.49 GCP) + Contract + Sample invoice** → See "Pricing Model" and "Deterministic Invoice Validation"
7. **API/UI feedback** → Included in "Feedback" discussion during presentation (diagnostics, contract visibility, invoice refresh clarity)

## Part Two

- **System architecture diagram** → `docs/qbo-diagram.mmd`
- **Field mapping explanation + integration design** → See "QBO Integration Design" section

# Objective

Model a realistic consumption-based billing workflow in Metronome for a fictional data infrastructure company (“Raindrop”) charging for warehouse compute hours across AWS and GCP.

Demonstrate:

- Clean usage event design
- Streaming billable metrics
- Product + rate card configuration
- Contract-driven billing
- Deterministic invoice validation
- Scalable export architecture (QuickBooks Online)

---

# End-to-End Billing Flow

```
Event → Billable Metric → Product → Rate Card → Contract → Invoice
```

**Key insight:**
Usage only becomes billable after flowing through *all six layers*.

Common failure points:

- Numeric vs string property typing
- Metric filters not matching events
- Product not wired to correct metric
- Rate card not attached to contract
- Events ingested before contract activation

---

# Usage Event Design

Single event type:

`warehouse_compute`

Properties:

- `cloud` (aws | gcp)
- `warehouse_size`
- `region`
- `warehouse_id`
- `compute_hours` (numeric, fractional supported)

Design principle:
Keep ingestion simple. Push pricing logic into declarative Metronome layers.

---

# Billable Metrics

Two streaming metrics using Basic Filters.

**AWS Warehouse Hours**
- Filter: `event_type = warehouse_compute`
- Filter: `cloud = aws`
- Aggregation: `SUM(compute_hours)`

**GCP Warehouse Hours**
- Filter: `event_type = warehouse_compute`
- Filter: `cloud = gcp`
- Aggregation: `SUM(compute_hours)`

This enables dimensional pricing with a single ingestion pipeline.

---

# Pricing Model

Rate Card:

- AWS → $0.54 / hour
- GCP → $0.49 / hour

Attached to an active contract with billing windows aligned to event timestamps.

---

# Deterministic Invoice Validation

`scripts/ingest-invoice-match.ts`

Generates usage to match a known invoice total.

Expected usage:

- AWS: 744 hours
- GCP: 1,298 hours

Expected total:

```
AWS  744 × 0.54 = 401.76
GCP 1298 × 0.49 = 636.02
Total           = 1,037.78
```

Purpose:

- Validate numeric aggregation
- Confirm contract window enforcement
- Prove invoice math reconciliation

---

# Load Simulation

`scripts/ingest-random.ts`

Generates configurable random usage across customers.

Validates:

- Multi-tenant isolation
- Contract assignment behavior
- Metric scalability
- Batch ingestion behavior

---

# QBO Integration Design (High-Level)

Goal: Export finalized invoices to QuickBooks Online.

Proposed architecture:

1. Webhook on `invoice.finalized`
2. Polling fallback
3. Transformation layer (Metronome → QBO schema)
4. Idempotent mapping storage
5. Retry queue with backoff
6. Reconciliation job

Principle:

Metronome = source of truth for usage + rating  
QBO = accounting + collections layer

---

# Setup

```
npm install
cp .env.example .env
```

Add:

```
METRONOME_BEARER_TOKEN=<token>
METRONOME_CUSTOMER_ID=<customer_uuid>
```

Run deterministic invoice:

```
npm run ingest:match
```

Run random simulation:

```
npm run ingest:random
```

---

# Quick Commands

```bash
npm install
cp .env.example .env
```

Add to `.env`:

```bash
METRONOME_BEARER_TOKEN=<token>
METRONOME_CUSTOMER_ID=<customer_uuid>
```

---

## Deterministic Invoice Ingestion

Dry run (recommended before ingesting):

```bash
npm run ingest:match:dry
```

Full ingest:

```bash
npm run ingest:match
```

Optional flags:

```bash
npm run ingest:match -- --days=31
npm run ingest:match -- --start=2026-02-01 --days=31
npm run ingest:match -- --batch=50
```

---

## Random Usage Simulation (Multi‑Customer)

Dry run:

```bash
npm run ingest:random:dry
```

Full ingest:

```bash
npm run ingest:random
```

Optional flags:

```bash
npm run ingest:random -- --days=5
npm run ingest:random -- --events=300
npm run ingest:random -- --batch=100
```

---

## Type Checking

```bash
npm run typecheck
```

---

This repo is intentionally minimal and focused on:

- Clean usage event modeling
- Declarative pricing configuration
- Deterministic invoice validation
- Operational debugging clarity

It mirrors how I would implement and validate a real Metronome onboarding engagement.