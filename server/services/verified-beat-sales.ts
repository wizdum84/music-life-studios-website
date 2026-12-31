import type Stripe from "stripe";
import type { BeatPurchase } from "@shared/schema";

export interface VerifiedBeatSale {
  purchaseId: number;
  beatId: number;
  amountCents: number;
  paidAt: string;
}

const paidStatuses = new Set(["payment_verified", "fulfillment_pending", "active"]);

export async function getVerifiedBeatSales(
  purchases: BeatPurchase[],
  stripe: Pick<Stripe, "paymentIntents">,
): Promise<VerifiedBeatSale[]> {
  const sales: VerifiedBeatSale[] = [];
  for (const purchase of purchases) {
    if (!paidStatuses.has(purchase.licenseStatus) || !purchase.transactionId.startsWith("pi_")) continue;

    const intent = await stripe.paymentIntents.retrieve(purchase.transactionId, {
      expand: ["latest_charge"],
    });
    if (intent.status !== "succeeded" || intent.currency !== "usd" ||
        intent.metadata?.beatPurchaseId !== String(purchase.id) ||
        intent.metadata?.liveTestPriceOverride === "true") continue;

    const charge = intent.latest_charge;
    if (!charge || typeof charge === "string") continue;
    const amountCents = Math.max(0, intent.amount_received - charge.amount_refunded);
    if (amountCents === 0) continue;
    sales.push({
      purchaseId: purchase.id,
      beatId: purchase.beatId,
      amountCents,
      paidAt: new Date(charge.created * 1000).toISOString(),
    });
  }
  return sales;
}
