const site = process.env.SITE_URL || "https://musiclifestudios.work";
const origin = new URL(site);
if (origin.protocol !== "https:") throw new Error("The monitored site must use HTTPS");

async function check(path) {
  const response = await fetch(new URL(path, origin), {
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

for (let attempt = 1; attempt <= 2; attempt++) {
  try {
    await check("/");
    await check("/api/ready");
    console.log(`Site and database healthy on attempt ${attempt}`);
    process.exit(0);
  } catch (error) {
    console.error(`Availability attempt ${attempt} failed: ${error instanceof Error ? error.message : "unknown error"}`);
    if (attempt === 2) process.exit(1);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
}
