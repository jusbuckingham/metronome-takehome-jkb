// Load environment variables from .env into process.env
import "dotenv/config";

// Shape of a Metronome usage event
// Each event represents a unit of billable activity

type UsageEvent = {
  transaction_id: string;      // Unique ID for idempotent ingestion
  customer_id: string;         // Metronome customer identifier
  timestamp: string;           // ISO UTC timestamp
  event_type: string;          // Logical grouping of usage events
  properties: Record<string, unknown>; // Dimensions + numeric usage
};

// Base Metronome API URL (defaults to production)
const BASE_URL = process.env.METRONOME_BASE_URL || "https://api.metronome.com";

// Bearer token used to authenticate API requests
const TOKEN = process.env.METRONOME_BEARER_TOKEN;

if (!TOKEN) throw new Error("Missing METRONOME_BEARER_TOKEN");

// Example customers created in the UI
const CUSTOMERS = [
  "raindrop-cust-001",
  "raindrop-cust-002",
  "raindrop-cust-003"
];

// Format date as ISO string with trimmed milliseconds
function isoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// Simple random helper
function rand<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

// Send a batch of events to Metronome
// NOTE: Metronome expects 1–100 events per request
async function ingest(events: UsageEvent[]) {
  const res = await fetch(`${BASE_URL}/v1/ingest`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(events) // Raw JSON array
  });

  if (!res.ok) throw new Error(await res.text());
}

async function main() {
  const now = Date.now();

  // Generate usage from the last 5 days
  const start = now - 5 * 86_400_000;

  const events: UsageEvent[] = [];

  // -----------------------------------
  // Generate ~200 events per customer
  // Total ≈ 600 events
  // -----------------------------------
  for (const customerId of CUSTOMERS) {
    for (let i = 0; i < 200; i++) {
      const ts = new Date(start + Math.random() * (now - start));

      // Randomly assign AWS or GCP
      const cloud = rand(["aws", "gcp"]);

      events.push({
        transaction_id: crypto.randomUUID(),
        customer_id: customerId,
        timestamp: isoZ(ts),
        event_type: "warehouse_compute",
        properties: {
          cloud,                                   // Used for metric filtering
          warehouse_size: rand(["S", "M", "L", "XL"]),
          region: cloud === "aws" ? "us-west-2" : "us-central1",
          warehouse_id: `wh_${crypto.randomUUID().slice(0, 6)}`,
          compute_hours: +(0.1 + Math.random() * 3).toFixed(2) // 0.1–3.1 hrs
        }
      });
    }
  }

  // -----------------------------------
  // Ingest in batches of 100
  // (Safer and aligns with API limits)
  // -----------------------------------
  const batchSize = 100;

  for (let i = 0; i < events.length; i += batchSize) {
    await ingest(events.slice(i, i + batchSize));
  }

  console.log(`Random ingestion complete (~${events.length} events)`);
}

// Execute and surface errors clearly
main().catch((err) => {
  console.error("Random ingestion failed:", err);
  process.exit(1);
});
