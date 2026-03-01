# Metronome → QuickBooks Online (QBO) Integration Architecture

## Objective
Export finalized invoices from Metronome into QuickBooks Online (QBO) for collections and accounting, while ensuring idempotency, reliability, and scalability.

Metronome remains the source of truth for usage and rating.
QBO acts as the collections + accounting layer.

---

# High-Level Architecture

![Metronome to QBO Architecture](../screenshots/qbo-architecture.png)

```
Metronome
   │
   │  invoice.finalized webhook
   ▼
Webhook Receiver (API Layer)
   │
   ▼
Message Queue
   │
   ▼
Invoice Processor Service
   │
   ├── Fetch full invoice via Metronome API
   ├── Transform → QBO schema
   ├── Idempotency check
   └── Create Invoice via QBO API
   │
   ▼
Persistence Layer (Mapping + Logs)
```

---

# Detailed Data Flow

1. **Webhook Trigger**  
   Metronome sends `invoice.finalized` webhook.

2. **Webhook Validation**  
   - Verify signature (if configured)
   - Validate payload structure
   - Immediately enqueue job (do not process inline)

3. **Queue Processing**  
   Worker consumes job from queue.

4. **Invoice Fetch**  
   Retrieve full invoice details via Metronome API to ensure complete line-item data.

5. **Transformation Layer**  
   Map:
   - Customer
   - Invoice metadata (dates, invoice number)
   - Line items (quantity, unit price, total)
   - Optional dimensions (cloud, region, size) into description or custom fields

6. **Idempotency Check**  
   If Metronome invoice ID already mapped → skip creation.

7. **QBO Invoice Creation**  
   Call QBO `Create Invoice` API.

8. **Persistence**  
   Store:
   - Metronome invoice ID
   - QBO invoice ID
   - Sync timestamp
   - Processing status

---

# Field Mapping (Core Fields)

| Metronome | QBO |
|------------|------|
| invoice.id | DocNumber |
| customer_id | CustomerRef |
| finalized_at | TxnDate |
| due_date | DueDate |
| line.quantity | Qty |
| line.unit_price | UnitPrice |
| line.amount | Amount |

Dimensional metadata may be appended to line descriptions or mapped to QBO custom fields.

---

# Stored State

To guarantee reliability and idempotency, persist:

- Metronome invoice ID → QBO invoice ID
- Customer ID mapping
- Processing status
- Retry count
- Error logs

This prevents duplicate invoice creation and enables safe retries.

---

# Failure Handling

Common failure modes:

- Webhook delivery failure
- QBO API timeout or rate limiting
- Customer mapping mismatch
- Partial invoice creation

Mitigations:

- Message queue decoupling
- Exponential backoff retries
- Dead-letter queue for persistent failures
- Nightly reconciliation job (Metronome vs QBO comparison)

---

# Ops & Reliability Layer

Beyond the primary happy-path flow, this integration includes operational safeguards to ensure correctness under failure conditions.

## Monitoring & Alerting

- Track webhook delivery failures
- Monitor queue backlog depth
- Monitor worker retry rates
- Alert on dead-letter queue growth

This ensures issues are detected quickly rather than silently failing.

## Dead-Letter Queue (DLQ)

If a job repeatedly fails (e.g., persistent QBO API errors or malformed data), it is moved to a DLQ for inspection and manual replay.

This prevents infinite retry loops and protects overall system stability.

## Scheduled Poll Fallback

Because webhooks are not guaranteed delivery, a scheduled job periodically:

- Lists finalized invoices from Metronome since the last successful cursor
- Enqueues any missing invoice IDs

This provides a secondary safety net in case webhook delivery fails.

## Nightly Reconciliation

A reconciliation job compares:

- Metronome finalized invoices
- QBO invoices
- Local mapping records

It detects missing invoices, duplicates, or mismatched totals and logs discrepancies for review.

This ensures long-term financial accuracy and accounting integrity.

---

# Scaling Considerations

As invoice volume grows:

- Horizontally scale workers
- Batch queue consumption
- Monitor webhook latency
- Implement rate limiting for QBO API
- Add observability (metrics + structured logs)

This design supports high-volume SaaS billing without tight coupling between systems.

---

# Design Principles

- Asynchronous processing
- Idempotent writes
- Clear system ownership boundaries
- Metronome as financial source of truth
- QBO as downstream accounting system

---

# Summary

This integration design ensures:

- Reliable invoice export
- Duplicate prevention
- Operational resiliency
- Clean separation of rating vs accounting responsibilities

Happy to walk through the sequence diagram live.