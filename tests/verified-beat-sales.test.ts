import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import type { BeatPurchase } from "@shared/schema";
import { getVerifiedBeatSales } from "../server/services/verified-beat-sales";

function purchase(id: number, licenseStatus: string): BeatPurchase {
  return { id, beatId: id + 10, licenseStatus, transactionId: `pi_${id}` } as BeatPurchase;
}

describe("verified beat sales", () => {
  it("excludes pending, refunded, and live-mode test records and uses the charged amount", async () => {
    const retrieve = vi.fn(async (id: string) => ({
      status: "succeeded",
      currency: "usd",
      metadata: {
        beatPurchaseId: id.slice(3),
        ...(id === "pi_3" ? { liveTestPriceOverride: "true" } : {}),
      },
      amount_received: id === "pi_2" ? 2999 : 50,
      latest_charge: { created: 1790000000, amount_refunded: id === "pi_2" ? 500 : 0 },
    }));
    const stripe = { paymentIntents: { retrieve } } as unknown as Pick<Stripe, "paymentIntents">;

    const result = await getVerifiedBeatSales([
      purchase(1, "pending"),
      purchase(2, "active"),
      purchase(3, "active"),
      purchase(4, "refunded"),
    ], stripe);

    expect(retrieve).toHaveBeenCalledTimes(2);
    expect(result).toEqual([{
      purchaseId: 2,
      beatId: 12,
      amountCents: 2499,
      paidAt: new Date(1790000000 * 1000).toISOString(),
    }]);
  });
});
