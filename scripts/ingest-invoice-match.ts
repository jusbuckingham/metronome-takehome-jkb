// Load environment variables from .env into process.env
import "dotenv/config";

// Shape of a Metronome usage event
// Each event represents one unit of billable activity
// In this case: warehouse compute usage

type UsageEvent = {
  transaction_id: string;   // Unique ID for idempotency (prevents duplicate ingestion)
  customer_id: string;      // Metronome customer ID
  timestamp: string;        // ISO timestamp in UTC
  event_type: string;       // Logical grouping of event ("warehouse_compute")
  properties: Record<string, unknown>; // Dimensional properties + usage value
};

// Base API URL (defaults to production Metronome endpoint)
const BASE_URL = process.env.METRONOME_BASE_URL || "https://api.metronome.com";

// Bearer token used for authenticating API requests
const TOKEN = process.env.METRONOME_BEARER_TOKEN;

// Customer ID this invoice will be generated for
const CUSTOMER_ID = process.env.METRONOME_CUSTOMER_ID || "raindrop-cust-001";

// Fail fast if token is missing
if (!TOKEN) throw new Error("Missing METRONOME_BEARER_TOKEN");

// Helper: Format date as ISO string with trimmed milliseconds
// Metronome expects ISO timestamps in UTC
function isoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// Helper: Create a properly shaped warehouse_compute event
// This keeps event construction consistent
function makeEvent(
  cloud: "aws" | "gcp",
  computeHours: number,
  ts: Date
): UsageEvent {
  return {
    transaction_id: crypto.randomUUID(), // Ensures idempotent ingestion
    customer_id: CUSTOMER_ID,
    timestamp: isoZ(ts),
    event_type: "warehouse_compute",
    properties: {
      cloud,                     // Used for billable metric filtering
      warehouse_size: "L",      // Example dimension (not priced here)
      region: cloud === "aws" ? "us-west-2" : "us-central1",
      warehouse_id: `wh_${crypto.randomUUID().slice(0, 6)}`,
      compute_hours: computeHours // The actual billable numeric value
    }
  };
}

// Sends events to Metronome using the official ingestion endpoint
async function ingest(events: UsageEvent[]) {
  const res = await fetch(`${BASE_URL}/v1/ingest`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json"
    },
    // IMPORTANT: Metronome expects a raw JSON array of events (1–100 per request)
    body: JSON.stringify(events)
  });

  // Throw error if ingestion fails
  if (!res.ok) {
    throw new Error(await res.text());
  }
}

// Main execution flow
async function main() {
  // Invoice window: March 1 – April 1, 2025 (UTC)
  const start = new Date(Date.UTC(2025, 2, 1));
  const days = 31; // 31-day billing period

  const events: UsageEvent[] = [];

  // ----------------------------
  // Generate AWS Usage
  // ----------------------------
  // 31 days × 24 hours = 744 total hours
  for (let i = 0; i < days; i++) {
    events.push(
      makeEvent(
        "aws",
        24,
        new Date(start.getTime() + i * 86_400_000) // advance by 1 day
      )
    );
  }

  // ----------------------------
  // Generate GCP Usage
  // ----------------------------
  // We target exactly 1298 total hours
  // 30 days × 41.87 + 1 day × 41.9 = 1298.00
  for (let i = 0; i < days; i++) {
    const hours = i === days - 1 ? 41.9 : 41.87;

    events.push(
      makeEvent(
        "gcp",
        hours,
        new Date(start.getTime() + i * 86_400_000)
      )
    );
  }

  // Send events to Metronome
  await ingest(events);

  // Expected invoice result:
  // AWS 744 × 0.54 = 401.76
  // GCP 1298 × 0.49 = 636.02
  // Total = 1037.78
  console.log("Ingestion complete. Expected total = $1,037.78");
}

// Execute and surface errors clearly
main().catch((err) => {
  console.error("Ingestion failed:", err);
  process.exit(1);
});
