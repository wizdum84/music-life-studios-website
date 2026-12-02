import { describe, expect, it } from "vitest";
import { SecuritySignalTracker } from "../server/services/security-signals";

describe("security signal alerts", () => {
  it("alerts once after repeated blocked logins and omits the raw source address", async () => {
    let now = 1_000_000;
    const alerts: Array<{ signal: string; count: number; sourceFingerprint: string }> = [];
    const tracker = new SecuritySignalTracker(async (alert) => { alerts.push(alert); return true; }, () => now);
    for (let i = 0; i < 9; i++) tracker.record("login_failure", "203.0.113.10");
    expect(alerts).toHaveLength(0);
    tracker.record("login_failure", "203.0.113.10");
    await new Promise((resolve) => setImmediate(resolve));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].count).toBe(10);
    expect(alerts[0].sourceFingerprint).not.toContain("203.0.113.10");
    tracker.record("login_failure", "203.0.113.10");
    await new Promise((resolve) => setImmediate(resolve));
    expect(alerts).toHaveLength(1);
    now += 60 * 60_000;
    for (let i = 0; i < 10; i++) tracker.record("login_failure", "203.0.113.10");
    await new Promise((resolve) => setImmediate(resolve));
    expect(alerts).toHaveLength(2);
  });
});
