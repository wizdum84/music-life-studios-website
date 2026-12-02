import { createHmac } from "node:crypto";
import { operationalLog } from "../observability";
import { sendSecurityAlertEmail } from "./email";

export type SecuritySignal = "login_failure" | "mfa_failure" | "auth_rate_limit" | "blocked_origin" | "invalid_upload";
type Alert = { signal: SecuritySignal; count: number; sourceFingerprint: string };

const thresholds: Record<SecuritySignal, number> = {
  login_failure: 10,
  mfa_failure: 5,
  auth_rate_limit: 1,
  blocked_origin: 5,
  invalid_upload: 5,
};

export class SecuritySignalTracker {
  private attempts = new Map<string, { count: number; since: number }>();
  private lastAlert = new Map<SecuritySignal, number>();
  private sending = new Set<SecuritySignal>();

  constructor(private notify: (alert: Alert) => Promise<boolean>, private now = () => Date.now()) {}

  record(signal: SecuritySignal, source: string) {
    const time = this.now();
    if (this.attempts.size > 2000) {
      this.attempts.forEach((value, key) => { if (time - value.since > 15 * 60_000) this.attempts.delete(key); });
      if (this.attempts.size > 2000) this.attempts.clear();
    }
    const fingerprint = createHmac("sha256", process.env.SESSION_SECRET || "development-only")
      .update(source).digest("hex").slice(0, 12);
    const key = `${signal}:${fingerprint}`;
    const previous = this.attempts.get(key);
    const next = !previous || time - previous.since >= 15 * 60_000
      ? { count: 1, since: time }
      : { count: previous.count + 1, since: previous.since };
    this.attempts.set(key, next);
    if (next.count < thresholds[signal] || this.sending.has(signal) || time - (this.lastAlert.get(signal) ?? -Infinity) < 60 * 60_000) return;
    this.sending.add(signal);
    const alert = { signal, count: next.count, sourceFingerprint: fingerprint };
    void this.notify(alert).then((sent) => {
      this.lastAlert.set(signal, this.now() - (sent ? 0 : 55 * 60_000));
      operationalLog("warn", sent ? "security_alert_sent" : "security_alert_unavailable", alert);
    }).catch(() => {
      this.lastAlert.set(signal, this.now() - 55 * 60_000);
      operationalLog("warn", "security_alert_delivery_failed", alert);
    }).finally(() => this.sending.delete(signal));
  }
}

const tracker = new SecuritySignalTracker(sendSecurityAlertEmail);

export function recordSecuritySignal(signal: SecuritySignal, source: string | undefined) {
  tracker.record(signal, source || "unknown");
}
