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

if (!TOKEN) throw new Error("Missing METRONOME_BEARER_TOKEN");

const CUSTOMERS = ["raindrop-cust-001","raindrop-cust-002","raindrop-cust-003"];

function isoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function rand<T>(arr: T[]): T {
  return arr[Math.floor(Math.random()*arr.length)];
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

  if (!res.ok) throw new Error(await res.text());
}

async function main() {
  const now = Date.now();
  const start = now - 5*86400000;
  const events: UsageEvent[] = [];

  for (const c of CUSTOMERS) {
    for (let i=0;i<200;i++) {
      const ts = new Date(start + Math.random()*(now-start));
      const cloud = rand(["aws","gcp"]);
      events.push({
        transaction_id: crypto.randomUUID(),
        customer_id: c,
        timestamp: isoZ(ts),
        event_type: "warehouse_compute",
        properties: {
          cloud,
          warehouse_size: rand(["S","M","L","XL"]),
          region: cloud==="aws"?"us-west-2":"us-central1",
          warehouse_id: crypto.randomUUID().slice(0,6),
          compute_hours: +(0.1 + Math.random()*3).toFixed(2)
        }
      });
    }
  }

  await ingest(events);
  console.log("Random ingestion complete (~600 events)");
}

main().catch(console.error);
