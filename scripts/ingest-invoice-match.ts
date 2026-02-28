import "dotenv/config";

/**
 * Deterministic-ish invoice ingester (demo-friendly)
 * -----------------------------------------------
 * Generates `warehouse_compute` usage that is easy to reconcile.
 *
 * Default window:
 * - last 31 full days (UTC), ending at today 00:00:00Z
 * - ensures timestamps are never > 24 hours in the future (Metronome rejects those)
 *
 * Optional CLI flags:
 *   --days=31               (1–60)
 *   --start=YYYY-MM-DD      (UTC start; end is start + days; capped to today 00:00Z)
 *   --batch=100             (1–100)
 *   --dry-run               (print summary, do not call /v1/ingest)
 *
 * Expected single-run totals (before invoice-window overlap):
 *   AWS: 744 hours  @ $0.54 = $401.76
 *   GCP: 1298 hours @ $0.49 = $636.02
 *   Total                   = $1,037.78
 */

type UsageEvent = {
  transaction_id: string;
  customer_id: string;
  timestamp: string;
  event_type: string;
  properties: Record<string, unknown>;
};

const BASE_URL = process.env.METRONOME_BASE_URL || "https://api.metronome.com";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

const TOKEN = requireEnv("METRONOME_BEARER_TOKEN");
const CUSTOMER_ID = requireEnv("METRONOME_CUSTOMER_ID");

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

// Metronome accepts ISO timestamps; trimming ms keeps payloads visually consistent.
function toIsoZ(d: Date) {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function utcMidnight(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseUtcDateOnly(raw: string): Date {
  // Expect YYYY-MM-DD
  const m = /^\d{4}-\d{2}-\d{2}$/.exec(raw);
  if (!m) throw new Error(`Invalid --start value: ${raw} (expected YYYY-MM-DD)`);
  return new Date(`${raw}T00:00:00Z`);
}

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function maskId(id: string) {
  if (id.length <= 8) return id;
  return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

function makeEvent(
  cloud: "aws" | "gcp",
  computeHours: number,
  ts: Date
): UsageEvent {
  return {
    transaction_id: crypto.randomUUID(),
    customer_id: CUSTOMER_ID,
    timestamp: toIsoZ(ts),
    event_type: "warehouse_compute",
    properties: {
      cloud,
      warehouse_size: "L",
      region: cloud === "aws" ? "us-west-2" : "us-central1",
      warehouse_id: `wh_${ts.getUTCFullYear()}${String(ts.getUTCMonth() + 1).padStart(2, "0")}${String(
        ts.getUTCDate()
      ).padStart(2, "0")}_${cloud}`,
      compute_hours: computeHours,
    },
  };
}

async function ingestBatch(events: UsageEvent[]) {
  const res = await fetch(`${BASE_URL}/v1/ingest`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(events),
  });

  if (!res.ok) {
    throw new Error(await res.text());
  }
}

async function ingestAll(events: UsageEvent[], batchSize: number) {
  for (let i = 0; i < events.length; i += batchSize) {
    const batch = events.slice(i, i + batchSize);
    await ingestBatch(batch);
  }
}

async function main() {
  const days = parseIntFlag("days", 31, 1, 60);
  const batchSize = parseIntFlag("batch", 100, 1, 100);
  const dryRun = hasFlag("dry-run");

  const now = new Date();
  const todayUtc = utcMidnight(now);

  // By default, generate last N full days ending at today 00:00Z.
  // Last event timestamp will be (start + (days-1)*day) which is always <= (today - 1 day).
  const startFlag = getFlag("start");
  const requestedStart = startFlag ? parseUtcDateOnly(startFlag) : undefined;

  const start = requestedStart
    ? requestedStart
    : new Date(todayUtc.getTime() - days * 86_400_000);

  // Cap end to today 00:00Z so we never generate future timestamps.
  const endExclusive = new Date(start.getTime() + days * 86_400_000);
  const effectiveEndExclusive = endExclusive > todayUtc ? todayUtc : endExclusive;

  // Effective number of days we will actually generate (if start was too recent).
  const effectiveDays = Math.max(
    0,
    Math.floor((effectiveEndExclusive.getTime() - start.getTime()) / 86_400_000)
  );

  if (effectiveDays === 0) {
    throw new Error(
      `Computed a 0-day window. start=${toIsoZ(start)} end=${toIsoZ(effectiveEndExclusive)}. ` +
        `Try an earlier --start or increase --days.`
    );
  }

  const MS_PER_DAY = 86_400_000;
  const events: UsageEvent[] = [];

  // ---------------- AWS ----------------
  // 24 hours/day
  for (let i = 0; i < effectiveDays; i++) {
    events.push(
      makeEvent("aws", 24, new Date(start.getTime() + i * MS_PER_DAY))
    );
  }

  // ---------------- GCP ----------------
  // 41.87 hours/day, with the final day set to 41.9 to hit 1298 at 31 days.
  // If effectiveDays < 31, this still produces stable, reasonable totals.
  for (let i = 0; i < effectiveDays; i++) {
    const isLast = i === effectiveDays - 1;
    const hours = isLast && effectiveDays === 31 ? 41.9 : 41.87;
    events.push(
      makeEvent("gcp", hours, new Date(start.getTime() + i * MS_PER_DAY))
    );
  }

  const awsHours = 24 * effectiveDays;
  const gcpHours =
    effectiveDays === 31
      ? 30 * 41.87 + 1 * 41.9
      : 41.87 * effectiveDays;

  const awsTotal = awsHours * 0.54;
  const gcpTotal = gcpHours * 0.49;
  const expectedTotal = awsTotal + gcpTotal;

  console.log("Prepared deterministic-ish ingestion");
  console.log(`Customer: ${maskId(CUSTOMER_ID)} (from METRONOME_CUSTOMER_ID)`);
  console.log(
    `Window (UTC): ${toIsoZ(start)} → ${toIsoZ(effectiveEndExclusive)} ` +
      `(days=${effectiveDays}, requestedDays=${days})`
  );
  console.log(`Events: ${events.length} (batch=${batchSize}, dryRun=${dryRun})`);
  console.log("Expected (for generated usage, prior to invoice-window overlap):");
  console.log(`AWS ${awsHours} × $0.54 = ${money.format(awsTotal)}`);
  console.log(`GCP ${gcpHours.toFixed(2)} × $0.49 = ${money.format(gcpTotal)}`);
  console.log(`Total = ${money.format(expectedTotal)}`);

  if (dryRun) {
    console.log("Dry run enabled; skipping /v1/ingest calls.");
    return;
  }

  await ingestAll(events, batchSize);
  console.log("Ingestion complete.");
}

main().catch((err) => {
  console.error("Ingestion failed:", err);
  process.exit(1);
});
