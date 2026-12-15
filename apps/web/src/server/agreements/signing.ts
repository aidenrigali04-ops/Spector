import "server-only";
import type {
  AgreementStatus,
  FieldKind,
  PMDoc,
  RecipientRole,
  RecipientStatus,
  SignatureMethod,
  SignatureStyle,
  SigningValues,
  VariableValues,
} from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { firmDbFromEnv } from "@/lib/db";
import { call, pgCode } from "../sql";

/*
 * The signing page's side of the database. A signer has no account: their link's token is who they are, so these
 * run as the app's own connection, and the database's signing functions (which refuse any member) check the token,
 * the turn, the consent and every field. Nothing here reads an agreement any other way.
 */

export interface SigningRecipient {
  id: string;
  name: string;
  role: RecipientRole;
  role_key: string | null;
  status: RecipientStatus;
  color: number;
  signing_order: number;
  completed_at: string | null;
}

export interface SignedValue {
  field_id: string;
  recipient_id: string;
  kind: FieldKind;
  value: string | null;
  method: SignatureMethod | null;
  image: string | null;
  /** A typed signature's hand; null for one made before there was a choice (script). */
  style: SignatureStyle | null;
  at: string;
}

/** Everything the signing page shows: the agreement as it was sent, who signs it, and what's filled in so far. */
export interface SigningView {
  agreement: {
    id: string;
    title: string;
    status: AgreementStatus;
    sent_at: string | null;
    expires_at: string | null;
    completed_at: string | null;
    signing_order: boolean;
    content_hash: string | null;
    content: PMDoc;
    variables: VariableValues;
    message: string | null;
  };
  firm: { name: string; timezone: string };
  sender: string | null;
  me: {
    id: string;
    name: string;
    email: string;
    role: RecipientRole;
    role_key: string | null;
    status: RecipientStatus;
    color: number;
    /** Nobody before them in the signing order is still to sign. */
    turn: boolean;
  };
  recipients: SigningRecipient[];
  values: SignedValue[];
  /** Opened on the firm's device for someone signing in person: who is hosting, and until when it opens. */
  host: { name: string; expires_at: string } | null;
}

/** Who's at the other end, for the trail: their address and browser, as the request says them. */
export interface Visitor {
  ip: string | null;
  userAgent: string | null;
}

const TOKEN = /^[0-9a-f]{64}$/;

export const isSigningToken = (token: string) => TOKEN.test(token);

async function asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

/** The agreement a link opens, or null when the link isn't one. An open agreement past its date expires here. */
export async function signingView(token: string): Promise<SigningView | null> {
  if (!isSigningToken(token)) return null;
  return asServer<SigningView | null>(async (q) => {
    const view = await call<Omit<SigningView, "host"> | null>(q, "public.agreement_for_signing($1)", [token]);
    if (!view) return null;
    const host = await call<{ host: string; expires_at: string } | null>(q, "public.agreement_signing_host($1)", [token]);
    return { ...view, host: host ? { name: host.host, expires_at: host.expires_at } : null };
  });
}

/**
 * Whether a link is (or was) a sitting to sign in person, and whose: so a sitting whose two hours are up can say
 * so, and send its host back to the agreement, instead of reading as a broken link.
 */
export async function signingHost(token: string): Promise<{ name: string; agreementId: string } | null> {
  if (!isSigningToken(token)) return null;
  const host = await asServer((q) => call<{ host: string; agreement_id: string } | null>(q, "public.agreement_signing_host($1)", [token]));
  return host ? { name: host.host, agreementId: host.agreement_id } : null;
}

/** The signer opened their link: they (and the agreement) are viewed, and the trail says so. */
export async function signingOpened(token: string, visitor: Visitor): Promise<void> {
  if (!isSigningToken(token)) return;
  await asServer<void>(async (q) => {
    await q.query("select public.agreement_signing_viewed($1, $2, $3)", [token, visitor.ip, visitor.userAgent]);
  });
}

export type SigningRefusal =
  | "not_found"
  | "closed"
  | "done"
  | "not_turn"
  | "consent"
  | "incomplete"
  | "invalid"
  | "reason"
  | "failed";

export type SigningResult<T> = { ok: true; data: T } | { ok: false; error: SigningRefusal; message: string };

const HINTS: Record<string, SigningRefusal> = {
  signing_not_found: "not_found",
  signing_closed: "closed",
  signing_done: "done",
  signing_not_turn: "not_turn",
  signing_consent: "consent",
  signing_incomplete: "incomplete",
  signing_invalid: "invalid",
  signing_reason: "reason",
};

/** A refusal from the signing functions, in the words they give it; anything else is a failure to try again. */
function refusal(err: unknown, what: string): { ok: false; error: SigningRefusal; message: string } {
  const hint = (err as { hint?: unknown } | null)?.hint;
  const error = typeof hint === "string" ? HINTS[hint] : undefined;
  if (error) return { ok: false, error, message: (err as Error).message };
  if (pgCode(err) === "22023" || pgCode(err) === "23514") {
    return { ok: false, error: "invalid", message: "Something you filled in can't be kept. Check it and try again." };
  }
  console.error(`[spector] ${what} failed`, err);
  return { ok: false, error: "failed", message: "Something went wrong. Try again." };
}

/** The signer finishes: with consent, and every field of theirs filled. The last one completes the agreement. */
export async function signAgreement(
  token: string,
  values: SigningValues,
  consent: boolean,
  visitor: Visitor,
): Promise<SigningResult<{ status: AgreementStatus; opened: number }>> {
  if (!isSigningToken(token)) return { ok: false, error: "not_found", message: "This signing link isn't valid." };
  try {
    const data = await asServer<{ status: AgreementStatus; opened: number }>((q) =>
      call(q, "public.agreement_sign($1, $2::jsonb, $3, $4, $5)", [token, JSON.stringify(values), consent, visitor.ip, visitor.userAgent]),
    );
    return { ok: true, data };
  } catch (err) {
    return refusal(err, "Signing an agreement");
  }
}

/** The signer declines, saying why: the agreement is declined for everyone. */
export async function declineAgreement(token: string, reason: string, visitor: Visitor): Promise<SigningResult<null>> {
  if (!isSigningToken(token)) return { ok: false, error: "not_found", message: "This signing link isn't valid." };
  try {
    await asServer<void>(async (q) => {
      await q.query("select public.agreement_decline($1, $2, $3, $4)", [token, reason, visitor.ip, visitor.userAgent]);
    });
    return { ok: true, data: null };
  } catch (err) {
    return refusal(err, "Declining an agreement");
  }
}
