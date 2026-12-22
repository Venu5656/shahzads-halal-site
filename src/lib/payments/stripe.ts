import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stripe, over its REST API.
 *
 * No SDK, matching how this project already talks to Resend in
 * src/lib/email/mailer.ts: one POST to create a Checkout Session and one HMAC
 * to verify a webhook is not worth a dependency, and the SDK's surface is far
 * larger than the two calls used here.
 *
 * The customer is sent to Stripe's own hosted page and comes back to the order
 * tracking page. That is what the owner asked for, and it is also the cheapest
 * route to compliance: no card number ever reaches this server.
 */

const API = "https://api.stripe.com/v1";

/*
 * Every call takes the key it should use rather than reading one from the
 * environment. There are two Stripe accounts behind this site — one per
 * owner — and a module that reaches for a global key is a module that can
 * only ever be right about one of them. Which account a shop belongs to is
 * decided in payments/accounts.ts, once.
 */

/**
 * Create the hosted payment page for one order.
 *
 * Sent as a SINGLE line item for the order total rather than itemised.
 * Itemising would mean re-expressing our loyalty discount as a Stripe coupon
 * and our tax as a Stripe tax rate, and then two systems would each hold half
 * an opinion about what the order costs. Our database is the source of truth
 * for the breakdown; Stripe is being asked to move one number.
 *
 * `idempotencyKey` is the order id, so a customer who double-taps Pay gets the
 * same session back instead of two.
 */
export async function createCheckoutSession(input: {
  /** The shop's own Stripe key — see payments/accounts.ts. */
  secretKey: string;
  orderId: string;
  orderNumber: string;
  amountCents: number;
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const body = new URLSearchParams({
    mode: "payment",
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    client_reference_id: input.orderId,
    customer_email: input.customerEmail,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(input.amountCents),
    "line_items[0][price_data][product_data][name]": `Order ${input.orderNumber}`,
    "line_items[0][price_data][product_data][description]":
      "Shahzad's Halal Food — collection order",
    "metadata[orderId]": input.orderId,
    "metadata[orderNumber]": input.orderNumber,
    // Pickup orders are not refunded online, so there is nothing to gain from
    // keeping the payment method on file.
    "payment_intent_data[metadata][orderId]": input.orderId,
  });

  try {
    const response = await fetch(`${API}/checkout/sessions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `order-${input.orderId}`,
      },
      body,
    });

    const json = (await response.json()) as { url?: string; error?: { message?: string } };
    if (!response.ok || !json.url) {
      return { ok: false, error: json.error?.message ?? `Stripe refused the payment (${response.status}).` };
    }
    return { ok: true, url: json.url };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not reach Stripe." };
  }
}

/**
 * Check a webhook really came from Stripe.
 *
 * Without this, anybody who finds the endpoint can mark any order paid. The
 * signature covers `timestamp.payload`, so the RAW body is required — parsing
 * it to JSON first and re-serialising changes the bytes and the signature will
 * never match.
 *
 * The timestamp is checked too: a valid signature replayed next week is still
 * a replay.
 */
export function verifyWebhook(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  toleranceSeconds = 300,
): { ok: true } | { ok: false; error: string } {
  if (!signatureHeader) return { ok: false, error: "No signature." };

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => {
      const [k, ...rest] = p.split("=");
      return [k?.trim() ?? "", rest.join("=")];
    }),
  );

  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature) return { ok: false, error: "Malformed signature." };

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > toleranceSeconds) {
    return { ok: false, error: "Signature is too old." };
  }

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: "Signature does not match." };
  }

  return { ok: true };
}

/** Refund a payment. Used by the manager's refund button once keys are in. */
export async function refundPayment(input: {
  /** The key for the account that took the money — never the other one. */
  secretKey: string;
  paymentIntentId: string;
  amountCents: number;
  orderId: string;
}): Promise<{ ok: true; refundId: string } | { ok: false; error: string }> {
  const body = new URLSearchParams({
    payment_intent: input.paymentIntentId,
    amount: String(input.amountCents),
    "metadata[orderId]": input.orderId,
  });

  try {
    const response = await fetch(`${API}/refunds`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        // One refund per order per amount, so a double-clicked button cannot
        // refund twice.
        "Idempotency-Key": `refund-${input.orderId}-${input.amountCents}`,
      },
      body,
    });
    const json = (await response.json()) as { id?: string; error?: { message?: string } };
    if (!response.ok || !json.id) {
      return { ok: false, error: json.error?.message ?? `Stripe refused the refund (${response.status}).` };
    }
    return { ok: true, refundId: json.id };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not reach Stripe." };
  }
}
