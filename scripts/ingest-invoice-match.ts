import "dotenv/config";

type UsageEvent = {
  transaction_id: string;
  customer_id: string;
  timestamp: string;
  event_type: string;
  properties: Record<string, unknown>;
};

const BASE_URL = process.env.METRONOME_BASE_URL || "https://api.metronome.com"\;
const TOKEN = process.env.METRONOME_BEARER_TOKEN;
const CUSTOMER_ID = process.env.METRONOME_CUSTOMER_ID || "raindrop-cust-001";

if (!TOKEN) throw new Error("Missing METRONOME_BEARER_TOKEN");

function isoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function makeEvent(cloud: "aws" | "gcp", computeHours: number, ts: Date): UsageEvent {
  return {
    transaction_id: crypto.randomUUID(),
    customer_id: CUSTOMER_ID,
    timestamp: isoZ(ts),
    event_type: "warehouse_compute",
    properties: {
      cloud,
      warehouse_size: "L",
      region: cloud === "aws" ? "us-west-2" : "us-central1",
      warehouse_id: `wh_${crypto.randomUUID().slice(0,6)}`,
      compute_hours: computeHours
    }
  };
}

async function ingest(events: UsageEvent[]) {
  const res = await fetch(\`\${BASE_URL}/v1/usage/ingest\`, {
    method: "POST",
    headers: {
      Authorization: \`Bearer \${TOKEN}\`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ usage: events })
  });

  if (!res.ok) {
    throw new Error(await res.text());
  }
}

async function main() {
  const start = new Date(Date.UTC(2025, 2, 1));
  const days = 31;
  const events: UsageEvent[] = [];

  // AWS = 744 hours
  for (let i = 0; i < days; i++) {
    events.push(makeEvent("aws", 24, new Date(start.getTime() + i*86400000)));
  }

  // GCP = 1298 hours
  for (let i = 0; i < days; i++) {
    const hours = i === days - 1 ? 41.9 : 41.87;
    events.push(makeEvent("gcp", hours, new Date(start.getTime() + i*86400000)));
  }

  await ingest(events);
  console.log("Ingestion complete. Expected total = $1,037.78");
}

main().catch(console.error);
