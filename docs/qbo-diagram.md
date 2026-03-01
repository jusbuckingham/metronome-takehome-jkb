flowchart LR
  %% Metronome -> QBO integration (finalized invoices)

  M[Metronome] -->|invoice.finalized webhook| W[Webhook Receiver / API]

  %% validation + enqueue
  W -->|Validate payload; optional signature verify| Q[(Message Queue)]

  %% async processing
  Q -->|Job: invoice_id| P[Invoice Processor / Worker]

  %% fetch source-of-truth invoice
  P -->|Fetch invoice details| MA[Metronome API]
  MA --> P

  %% idempotency + state
  P -->|Idempotency check: already mapped| DB[(Mapping DB / Logs)]
  DB --> P

  %% create invoice downstream
  P -->|Create / Upsert invoice| QBO[QuickBooks Online API]
  QBO -->|QBO invoice id + status| P

  %% persist mapping + status
  P -->|Persist mapping: Metronome invoice_id -> QBO invoice_id| DB

  %% fallback / ops
  subgraph Ops[Operations & Reliability]
    POLL[Polling fallback (scheduled)] -->|List finalized invoices since last cursor| MA
    DLQ[(Dead-letter Queue)]
    MON[Monitoring / Alerting]
  end

  P -->|Persistent failure| DLQ
  W --> MON
  P --> MON

  %% reconciliation
  REC[Nightly reconciliation job] -->|Compare Metronome vs QBO| MA
  REC -->|Compare Metronome vs QBO| QBO
  REC -->|Write audit results| DB

# Metronome → QuickBooks Online (QBO) integration (finalized invoices)

This diagram is intentionally “Figma-friendly”: it uses a small set of components and clear boundaries so it’s easy to recreate visually.

```mermaid
flowchart LR
  %% =====================
  %% System boundaries
  %% =====================

  subgraph MET[Metronome]
    M[Invoice finalized event]
    MA[Metronome API]
  end

  subgraph INT[Customer integration service]
    W[Webhook receiver]
    Q[Queue]
    P[Worker]
    DB[Mapping store]
  end

  subgraph QBO_SYS[QuickBooks Online]
    QBO[QBO Invoices API]
  end

  %% =====================
  %% Primary (event-driven) path
  %% =====================

  M -->|1. invoice.finalized webhook| W
  W -->|2. validate + enqueue invoice_id| Q
  Q -->|3. dequeue job| P

  P -->|4. fetch invoice (source of truth)| MA
  P -->|5. idempotency check (metronome_invoice_id)| DB
  P -->|6. create or update invoice| QBO
  QBO -->|7. qbo_invoice_id + status| P
  P -->|8. persist mapping + status| DB

  %% =====================
  %% Reliability + fallbacks
  %% =====================

  subgraph OPS[Ops & reliability]
    MON[Monitoring + alerting]
    DLQ[Dead-letter queue]
    POLL[Scheduled poll fallback]
  end

  W --> MON
  P --> MON
  P -->|retry exhaustion| DLQ

  %% Polling fallback replays missed events or webhook outages
  POLL -->|list finalized since cursor| MA
  POLL -->|enqueue missing invoice_id| Q

  %% =====================
  %% Reconciliation
  %% =====================

  REC[Nightly reconciliation job]
  REC -->|compare (Metronome vs QBO)| MA
  REC -->|compare (Metronome vs QBO)| QBO
  REC -->|write audit results| DB
```

## Notes

- **Idempotency:** the mapping store is keyed by `metronome_invoice_id` to prevent duplicate QBO invoices.
- **Source of truth:** invoice details are fetched from the Metronome API (not reconstructed from the webhook payload).
- **Operational safety:** polling fallback + reconciliation protect against webhook delivery issues and downstream outages.