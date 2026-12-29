import { formatMoney } from "@spector/core";
import { formatDay } from "./billing";

/*
 * A retainer asked for in the agreement (Agreements, Slice 29), as its screens read it: the Send dialog, the agreement's
 * page and the signing page. The request itself is Invoicing's (lib/billing-retainers.ts). Safe in the browser.
 */

/** Why the client wasn't asked once everyone had signed. */
export type UnaskedWhy = "left" | "billing" | "access" | "closed" | "matter" | "nobody" | "other";

export const UNASKED_BECAUSE: Record<UnaskedWhy, string> = {
  left: "whoever set it up has left the firm",
  billing: "whoever set it up no longer does billing",
  access: "whoever set it up can't work on the matter any more",
  closed: "the matter was closed",
  matter: "the matter was deleted",
  nobody: "nobody outside the firm signed as the client",
  other: "something went wrong",
};

/** What the agreement asks for, for someone at the firm who sees its matter's billing. */
export interface AgreementRetainer {
  matterId: string;
  /** The reader may ask for one as they send this draft. */
  canAsk: boolean;
  /** It couldn't be asked for as it was signed, and the reader can ask for it now. */
  canAskNow: boolean;
  /** The request is emailed when it's made; otherwise its link is copied. */
  emailOn: boolean;
  /** What was set when it was last sent; null for none. */
  asks: {
    amountCents: number;
    dueInDays: number;
    /** It wasn't asked for, and why. */
    unasked: UnaskedWhy | null;
    /** It wasn't, and a retainer has been asked for on the matter since: nobody needs to ask again without looking. */
    askedSince: boolean;
    /** The request, once everyone has signed. */
    request: { id: string; status: "open" | "paid" | "canceled"; dueOn: string; receivedCents: number } | null;
  } | null;
}

/** What a client's signing page says of it. */
export interface SigningRetainer {
  amountCents: number;
  dueInDays: number;
  request: {
    status: "open" | "paid" | "canceled";
    dueOn: string;
    /** Less what came in and what is on its way. */
    leftCents: number;
    /** Where it's paid; null when nothing is left to pay, or on the firm's own device. */
    payPath: string | null;
  } | null;
}

/** The days to pay offered in the Send dialog, counted from the day everyone has signed. */
export const RETAINER_DAYS = [0, 7, 14, 30] as const;

/** "due the day it's signed", "due within 14 days of signing". */
export const dueAfterSigning = (days: number): string => (days === 0 ? "due the day everyone has signed" : `due within ${days === 1 ? "a day" : `${days} days`} of everyone signing`);

/** What the firm reads on the agreement's page. */
export function retainerLine(asks: NonNullable<AgreementRetainer["asks"]>): string {
  const money = formatMoney(asks.amountCents);
  if (asks.askedSince) return `The client wasn't asked for the ${money} retainer when everyone signed. One has been asked for on the matter since.`;
  if (asks.unasked) return `The client wasn't asked for the ${money} retainer: ${UNASKED_BECAUSE[asks.unasked]}.`;
  const r = asks.request;
  if (!r) return `The client is asked for a ${money} retainer once everyone has signed, ${dueAfterSigning(asks.dueInDays)}.`;
  if (r.status === "canceled") return `The request for a ${money} retainer was canceled.`;
  if (r.status === "paid") return `The client paid the ${money} retainer into trust.`;
  return `The client was asked for a ${money} retainer, due ${formatDay(r.dueOn)}.${r.receivedCents > 0 ? ` ${formatMoney(r.receivedCents)} has come in.` : ""}`;
}
