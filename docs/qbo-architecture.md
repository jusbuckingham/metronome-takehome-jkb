# Metronome → QuickBooks Online Integration

## Data Flow
1. Metronome emits webhook when invoice is finalized.
2. Integration service fetches invoice via API.
3. Transform Metronome invoice → QBO invoice format.
4. Call QBO Create Invoice API.
5. Store mapping for idempotency.

## Stored State
- Metronome invoice ID → QBO invoice ID
- Customer mapping
- Sync cursor
- Error logs

## Scaling
- Queue between webhook and processor
- Retry with exponential backoff
- Nightly reconciliation
