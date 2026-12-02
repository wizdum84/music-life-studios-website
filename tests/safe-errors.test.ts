import { afterEach, describe, expect, it, vi } from "vitest";
import { publicServerError } from "../server/services/safe-errors";

afterEach(() => vi.unstubAllEnvs());

describe("production API errors", () => {
  it("returns the safe route message without revealing upstream details", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(publicServerError(new Error("database host and private details"), "Unable to load payment status"))
      .toBe("Unable to load payment status");
  });

  it("retains the detailed cause during local development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(publicServerError(new Error("database unavailable"), "Unable to load payment status"))
      .toBe("database unavailable");
  });
});
