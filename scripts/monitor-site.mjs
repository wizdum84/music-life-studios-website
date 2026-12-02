import { pathToFileURL } from "node:url";

const defaultSite = "https://musiclifestudios.work";
const retryIntervalMs = 5 * 60 * 1_000;

async function check(origin, path, fetcher) {
  const response = await fetcher(new URL(path, origin), {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(90_000),
    headers: { "User-Agent": "MusicLifeStudios-Availability-Check/1.0" },
  });
  if (!response.ok) throw new Error(`${path} returned HTTP ${response.status}`);
  if (path === "/api/ready") {
    const body = await response.json();
    if (body?.status !== "ready" || body?.database !== "connected") {
      throw new Error("Readiness check did not confirm the database");
    }
  }
}

export async function probeSite({
  site = defaultSite,
  fetcher = fetch,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  attempts = 3,
  intervalMs = retryIntervalMs,
} = {}) {
  const origin = new URL(site);
  if (origin.protocol !== "https:") throw new Error("The monitored site must use HTTPS");
  if (!Number.isInteger(attempts) || attempts < 1) throw new Error("Invalid attempt count");
  const failures = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await check(origin, "/", fetcher);
      await check(origin, "/api/ready", fetcher);
      return { healthy: true, attempt, failures };
    } catch (error) {
      failures.push(error instanceof Error ? error.message : "unknown error");
      if (attempt < attempts) await wait(intervalMs);
    }
  }
  return { healthy: false, attempt: attempts, failures };
}

async function main() {
  const result = await probeSite({ site: process.env.SITE_URL || defaultSite });
  if (result.healthy) {
    console.log(`Site and database healthy on check ${result.attempt}; no outage alert`);
    return;
  }
  console.error(`Confirmed outage after ${result.attempt} checks spaced five minutes apart: ${result.failures.join("; ")}`);
  process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(`Availability monitor failed: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  });
}
