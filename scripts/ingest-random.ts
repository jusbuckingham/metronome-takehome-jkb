// Load environment variables from .env into process.env
import "dotenv/config";

/**
 * Random usage ingester
 * --------------------
 * Generates a small volume of plausible `warehouse_compute` usage events and ingests them into Metronome.
 *
 * Primary use:
 * - Quickly validate that event ingestion works end-to-end
 * - Sanity-check that billable metrics match events (event_type + properties)
 *
 * Defaults:
 * - Last 5 days of timestamps
 * - ~200 events per customer
 * - Batches of 100 events per /v1/ingest request
 *
 * Optional overrides (CLI flags):
 *   --days=5
 *   --events=200
 *   --batch=100
 *   --dry-run
 */

type UsageEvent = {
  transaction_id: string; // Unique ID for idempotent ingestion
  customer_id: string; // Metronome customer identifier
  timestamp: string; // ISO-8601 UTC timestamp
  event_type: string; // Logical grouping of usage events
  properties: Record<string, unknown>; // Dimensions + numeric usage
};

function getFlag(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function parseIntFlag(name: string, fallback: number, min: number, max: number) {
  const raw = getFlag(name);
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

// Base Metronome API URL (defaults to production)
const BASE_URL = process.env.METRONOME_BASE_URL || "https://api.metronome.com";

// Bearer token used to authenticate API requests
const TOKEN = process.env.METRONOME_BEARER_TOKEN;

if (!TOKEN) {
  throw new Error(
    "Missing METRONOME_BEARER_TOKEN. Create an API token in Metronome and set it in your .env"
  );
}

// Customers to ingest for.
// Prefer a comma-separated list in METRONOME_CUSTOMER_IDS (e.g. "cus_a,cus_b,cus_c").
// Fallback to a single METRONOME_CUSTOMER_ID if provided.
const CUSTOMER_IDS_RAW =
  process.env.METRONOME_CUSTOMER_IDS || process.env.METRONOME_CUSTOMER_ID || "";

const CUSTOMER_IDS = CUSTOMER_IDS_RAW.split(",").map((s) => s.trim()).filter(Boolean);

if (CUSTOMER_IDS.length === 0) {
  throw new Error(
    "Missing customer ids. Set METRONOME_CUSTOMER_IDS (comma-separated) or METRONOME_CUSTOMER_ID in .env"
  );
}

// Metronome accepts ISO timestamps; trimming ms keeps payloads visually consistent.
function toIsoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function maskId(id: string) {
  if (id.length <= 8) return id;
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

function fmtHours(n: number) {
  return n.toFixed(2);
}

async function ingest(events: UsageEvent[]) {
  const url = `${BASE_URL}/v1/ingest`;

  // Small retry for transient errors (network blips / occasional 5xx)
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(events),
    });

    if (res.ok) return;

    const text = await res.text();

    // Retry on 429/5xx only
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const backoffMs = 250 * attempt;
      await new Promise((r) => setTimeout(r, backoffMs));
      continue;
    }

    throw new Error(`Ingest failed (${res.status}): ${text}`);
  }
}

async function main() {
  const days = parseIntFlag("days", 5, 1, 30);
  const eventsPerCustomer = parseIntFlag("events", 200, 1, 10_000);
  const batchSize = parseIntFlag("batch", 100, 1, 100);
  const dryRun = hasFlag("dry-run");

  const now = Date.now();

  // Generate usage over a trailing window ending “now”
  const start = now - days * 86_400_000;

  const events: UsageEvent[] = [];

  let awsEvents = 0;
  let gcpEvents = 0;
  let awsHours = 0;
  let gcpHours = 0;

  // -----------------------------------
  // Generate events per customer
  // -----------------------------------
  for (const customerId of CUSTOMER_IDS) {
    for (let i = 0; i < eventsPerCustomer; i++) {
      const ts = new Date(start + Math.random() * (now - start));

      // Randomly assign AWS or GCP
      const cloud = rand(["aws", "gcp"]);
      const computeHours = Number((0.1 + Math.random() * 3).toFixed(2));

      if (cloud === "aws") {
        awsEvents += 1;
        awsHours += computeHours;
      } else {
        gcpEvents += 1;
        gcpHours += computeHours;
      }

      events.push({
        transaction_id: crypto.randomUUID(),
        customer_id: customerId,
        timestamp: toIsoZ(ts),
        event_type: "warehouse_compute",
        properties: {
          cloud,                                   // Used for metric filtering
          warehouse_size: rand(["S", "M", "L", "XL"]),
          region: cloud === "aws" ? "us-west-2" : "us-central1",
          warehouse_id: `wh_${crypto.randomUUID().slice(0, 6)}`,
          // Numeric usage value (keep as number for SUM aggregations)
          compute_hours: computeHours, // 0.10–3.10 hrs
          // Convenience alias (some UI paths surface camelCase keys more readily)
          computeHours,
        }
      });
    }
  }

  const maskedCustomers = CUSTOMER_IDS.map(maskId).join(", ");

  console.log("Prepared random ingestion");
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`Customers: ${maskedCustomers} (from METRONOME_CUSTOMER_IDS / METRONOME_CUSTOMER_ID)`);
  console.log(
    `Config: days=${days}, events/customer=${eventsPerCustomer}, batch=${batchSize}, dryRun=${dryRun}`
  );
  console.log(
    `Breakdown (approx): AWS ${awsEvents} events / ${fmtHours(awsHours)} hrs, ` +
      `GCP ${gcpEvents} events / ${fmtHours(gcpHours)} hrs`
  );

  if (dryRun) {
    console.log("Dry run enabled; skipping /v1/ingest calls.");
    return;
  }

  for (let i = 0; i < events.length; i += batchSize) {
    await ingest(events.slice(i, i + batchSize));
  }

  console.log(
    `Random ingestion complete: ${events.length} events ingested ` +
      `(AWS ${awsEvents}, GCP ${gcpEvents})`
  );
}

// Execute and surface errors clearly
main().catch((err) => {
  console.error("Random ingestion failed:", err);
  process.exit(1);
});

function rand<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}
