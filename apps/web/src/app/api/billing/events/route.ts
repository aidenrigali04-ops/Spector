import { unstable_rethrow } from "next/navigation";
import { receiveProviderEvent } from "@/server/billing/provider";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * The payment processor's webhook (M5, slice 3a). The body is read as text and checked against its
 * `Stripe-Signature`-style header before anything in it is believed; an event is applied once by its id. The
 * simulated processor delivers to the same receiver in-process, so this route is the path a real one takes.
 */
export async function POST(request: Request) {
  const body = await request.text();
  try {
    const answer = await receiveProviderEvent(body, request.headers.get("spector-signature") ?? request.headers.get("stripe-signature"));
    return Response.json(answer.status === 200 ? { received: true, outcome: answer.outcome } : { received: false }, { status: answer.status, headers: NO_STORE });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] A payment event couldn't be applied", error);
    return Response.json({ received: false }, { status: 500, headers: NO_STORE });
  }
}
