# Metronome Technical Take‑Home
**Jus K. Buckingham**

---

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

# Talk Track (5–7 Minutes)

## 0:00–0:30 — Context + Goal
- “This is a small end-to-end example of usage-based billing in Metronome for a fictional company, Raindrop.”
- “The customer is billed on **compute hours** across **AWS** and **GCP**, with different unit prices per cloud.”

## 0:30–1:30 — The 6-Layer Mental Model
Show this flow:

```
Event → Billable Metric → Product → Rate Card → Contract → Invoice
```

Callout:
- “When invoices show $0, it’s almost always a break somewhere in this chain—most commonly metric mismatch, pricing not wired, or contract timing.”

## 1:30–2:30 — Event Design (Keep Ingestion Simple)
- “I used a single event type: `warehouse_compute`.”
- “Dimensions live in `properties` (cloud, region, size, warehouse_id) and the numeric measure is `compute_hours`.”
- “The idea is: ingestion emits **raw usage**, and pricing is handled declaratively.”

## 2:30–3:45 — Billable Metrics + Dimensional Pricing
- “Two streaming billable metrics aggregate the same numeric field but filter by `cloud`.”
  - AWS metric: `cloud = aws`, `SUM(compute_hours)`
  - GCP metric: `cloud = gcp`, `SUM(compute_hours)`
- “This cleanly supports differential pricing by cloud without changing ingestion.”

## 3:45–5:00 — Pricing + Contract Assignment
- “Products map 1:1 to billable metrics.”
- “The rate card sets unit prices: AWS $0.54/hr, GCP $0.49/hr.”
- “A customer contract attaches the rate card and defines the billing window.”

Key operational note:
- “In practice, **contract timing and assignment** matters. Usage must be ingested within the active contract window and mapped through product/rate card to bill.”

## 5:00–6:15 — Deterministic Validation (Reconcile the Math)
- “`scripts/ingest-invoice-match.ts` generates a predictable quantity so we can reconcile the invoice math.”

Expected totals from a single run:

```
AWS  744 × 0.54 = 401.76
GCP 1298 × 0.49 = 636.02
Total           = 1,037.78
```

- “If the invoice period doesn’t fully overlap the generated timestamps, Metronome correctly prorates to the billing window.”

## 6:15–7:00 — QBO Integration (Finalized Invoices)
- “For QBO, Metronome remains the source of truth for rating; QBO is downstream accounting/collections.”
- “Architecture: `invoice.finalized` webhook → queue → worker fetches invoice → transforms → idempotent create in QBO + reconciliation.”

---

# Demo Checklist (If Screen-Sharing)

1. **Connections → Events**: open a `warehouse_compute` event and show `cloud` + `compute_hours`.
2. **Offering → Billable metrics**: show AWS/GCP filters and `SUM(compute_hours)`.
3. **Offering → Rate cards**: show both products and unit prices.
4. **Customer → Usage**: filter “Assigned to contract” and show non-zero AWS/GCP usage.
5. **Customer → Invoices**: open draft invoice and sanity-check line totals.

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