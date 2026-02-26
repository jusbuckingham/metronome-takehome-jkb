# Metronome Technical Take‑Home
**Candidate:** Jus K. Buckingham

---

# Overview
This repository contains my submission for Metronome’s technical take‑home exercise.

It demonstrates:
- Usage event design
- Billable metric modeling
- Product + rate card configuration
- Contract-driven invoicing
- Deterministic and random usage ingestion scripts
- A scalable integration architecture from Metronome → QuickBooks Online (QBO)

---

# Part One — Usage-Based Billing

## Event Model
A single event type (`warehouse_compute`) is used with dimensional properties:

- `cloud` (aws | gcp)
- `warehouse_size`
- `region`
- `warehouse_id`
- `compute_hours` (numeric, supports fractional billing)

This keeps ingestion simple while allowing dimensional pricing flexibility.

---

## Billable Metrics
Two streaming billable metrics are derived using Basic Filters:

- **AWS Warehouse Hours**
  - Filter: `cloud = aws`
  - Aggregation: SUM(`compute_hours`)

- **GCP Warehouse Hours**
  - Filter: `cloud = gcp`
  - Aggregation: SUM(`compute_hours`)

This separates pricing logic from ingestion logic.

---

## Rate Card

- AWS Warehouse Hours → **$0.54 / hour**
- GCP Warehouse Hours → **$0.49 / hour**

---

## Deterministic Invoice Validation

The script `ingest-invoice-match.ts` generates usage that matches the sample invoice exactly:

- AWS = **744 hours**
- GCP = **1298 hours**
- Billing Window = Mar 1 – Apr 1, 2025 (UTC)
- Total = **$1,037.78**

This validates:
- Metric aggregation
- Contract window alignment
- Rate card pricing
- Invoice math correctness

---

## Scripts

### Install
```bash
npm install
```

### Configure Environment
```bash
cp .env.example .env
# Add your METRONOME_BEARER_TOKEN
```

### Generate Invoice-Matching Usage
```bash
npm run ingest:match
```

### Generate Random Usage Across 3 Customers (~600 events)
```bash
npm run ingest:random
```

**Note:** Ingestion uses `POST /v1/ingest` and sends a JSON array of 1–100 events.

If an API token is not provisioned, the script will return `Unauthorized`. Once a valid token is supplied, the scripts run without modification.

---

# Part Two — Metronome → QuickBooks Online Integration

## Architecture

See:
- `docs/qbo-diagram.mmd`
- `docs/qbo-architecture.md`

The proposed solution uses:

1. Webhook trigger on `invoice.finalized`
2. Polling fallback for resiliency
3. Transformation layer (Metronome → QBO schema)
4. Idempotent invoice mapping storage
5. Queue-based retry strategy
6. Nightly reconciliation job

---

## Field Mapping (High-Level)

| Metronome | QBO |
|------------|------|
| customer_id | CustomerRef |
| invoice number | DocNumber |
| finalized date | TxnDate |
| due date | DueDate |
| line quantity | Qty |
| unit price | UnitPrice |
| line total | Amount |

Dimensions such as `cloud`, `warehouse_size`, and `region` can be included in QBO line descriptions or custom fields.

---

# Repository Structure

```
scripts/
  ingest-invoice-match.ts
  ingest-random.ts

docs/
  qbo-architecture.md
  qbo-diagram.mmd

screenshots/
  invoice.png
```

---

# Closing Notes

This implementation demonstrates how Metronome cleanly separates:

- Event ingestion
- Metric aggregation
- Pricing configuration
- Contract-based billing

The dimensional pricing model makes it well-suited for infrastructure and AI-native companies requiring flexible consumption-based billing.

---

Thank you for the opportunity to complete this exercise.
