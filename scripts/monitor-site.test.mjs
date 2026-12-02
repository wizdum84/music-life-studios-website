import assert from "node:assert/strict";
import test from "node:test";
import { probeSite } from "./monitor-site.mjs";

const okHomepage = () => new Response("ok");
const okReady = () => Response.json({ status: "ready", database: "connected" });

test("a brief failure recovers without an outage alert", async () => {
  let requests = 0;
  const waits = [];
  const result = await probeSite({
    fetcher: async () => (++requests === 1 ? new Response("unavailable", { status: 503 }) : requests === 2 ? okHomepage() : okReady()),
    wait: async (milliseconds) => { waits.push(milliseconds); },
  });
  assert.equal(result.healthy, true);
  assert.equal(result.attempt, 2);
  assert.deepEqual(waits, [5 * 60 * 1_000]);
});

test("three sustained failures confirm an outage", async () => {
  const waits = [];
  const result = await probeSite({
    fetcher: async () => new Response("unavailable", { status: 503 }),
    wait: async (milliseconds) => { waits.push(milliseconds); },
  });
  assert.equal(result.healthy, false);
  assert.equal(result.attempt, 3);
  assert.deepEqual(waits, [5 * 60 * 1_000, 5 * 60 * 1_000]);
});

test("a database hiccup is checked again before alerting", async () => {
  let readinessChecks = 0;
  const result = await probeSite({
    fetcher: async (url) => url.pathname === "/" ? okHomepage() : ++readinessChecks === 1 ? new Response("unavailable", { status: 503 }) : okReady(),
    wait: async () => {},
  });
  assert.equal(result.healthy, true);
  assert.equal(result.attempt, 2);
});
