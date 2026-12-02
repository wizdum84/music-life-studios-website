import { afterEach, describe, expect, it, vi } from "vitest";
import { operationalLog, safeRequestId } from "../server/observability";

const originalEnvironment = process.env.NODE_ENV;

afterEach(() => {
  process.env.NODE_ENV = originalEnvironment;
  vi.restoreAllMocks();
});

describe("security log hygiene", () => {
  it("accepts short safe request IDs and replaces malformed or oversized input", () => {
    expect(safeRequestId("trace_123-ABC")).toBe("trace_123-ABC");
    for (const value of ["line\nbreak", "private@example.com", "x".repeat(65), ""]) {
      expect(safeRequestId(value)).toMatch(/^[a-f0-9-]{36}$/);
    }
  });

  it("omits upstream error messages and stacks from production logs", () => {
    process.env.NODE_ENV = "production";
    const output = vi.spyOn(console, "error").mockImplementation(() => {});
    operationalLog("error", "request_error", { requestId: "trace-1", error: new Error("secret-in-upstream-error") });
    const record = JSON.parse(String(output.mock.calls[0][0]));
    expect(record.error).toEqual({ name: "Error" });
    expect(JSON.stringify(record)).not.toContain("secret-in-upstream-error");
    expect(record.requestId).toBe("trace-1");
  });
});
