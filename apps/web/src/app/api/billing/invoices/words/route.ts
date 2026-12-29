import { invoicesFixtureModel, readInvoiceWords } from "@spector/brain";
import { INVOICE_WORDS_MAX, INVOICE_WORDS_WORK, invoiceInWords, matterToBill, runBillsTime, type ReadInvoiceWords } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { aiFeatureOn } from "@/lib/ai-features";
import { firmDbFromEnv } from "@/lib/db";
import { currentMember } from "@/lib/member";
import { clientMeantWhoDeclinedAi } from "@/server/ai/consent";
import { runAiFeature } from "@/server/ai/run";
import { billableOn, feesMeant, mattersToBillOn } from "@/server/billing/in-words";
import { seesBillingOn } from "@/server/billing/invoices";
import { fromThisSite } from "@/server/docs/from-this-site";
import { asViewer } from "@/server/sql";

export const maxDuration = 60;

const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: ReadInvoiceWords | { error: string }, status = 200) => Response.json(body, { status, headers: PRIVATE });
const NOT_FOUND = "This matter wasn't found, or you can't bill on it.";
const FAILED = "Spector couldn't read that. Try again.";

const Ask = z
  .object({
    words: z.string().trim().min(1).max(INVOICE_WORDS_MAX),
    /** The matter the person chose, when they did. */
    matterId: z.uuid().nullable(),
  })
  .strict();

/**
 * An invoice in words: { words, matterId } in, and what a draft would have on it out, or which matters it may be for
 * (packages/core/src/billing/in-words.ts). Everything is read as the person asking. It makes nothing: the person does,
 * from what it says.
 */
export async function POST(request: Request) {
  if (!fromThisSite(request)) return answer({ error: "This can only be asked from Spector." }, 403);
  if (!aiFeatureOn(process.env, "invoices-draft")) return answer({ error: NOT_FOUND }, 404);
  const ask = Ask.safeParse(await request.json().catch(() => null));
  if (!ask.success) return answer({ error: "That couldn't be read. It may be too long." }, 400);
  const { words, matterId } = ask.data;
  try {
    const member = await currentMember();
    if (!member) return answer({ error: "Sign in to ask Spector." }, 401);
    // Someone who doesn't see billing has nothing to bill.
    const matters = await asViewer(async (q) => ((await seesBillingOn(q, member.firmId)) ? mattersToBillOn(q, member.firmId) : null));
    const chosen = matters?.find((m) => m.id === matterId?.toLowerCase());
    if (!matters || (matterId && !chosen)) return answer({ error: NOT_FOUND }, 404);
    const db = await firmDbFromEnv(process.env);
    if (!db) return answer({ error: FAILED }, 503);
    const declined = await clientMeantWhoDeclinedAi(db, member, words);
    if (declined) return answer({ error: `This looks like it's about ${declined}, a client who declined AI use, so Spector didn't read it. Choose the matter below to start its draft.` }, 403);
    const found = matterToBill(words, matters);
    const matter = chosen ?? matters.find((m) => m.id === found.is?.id);
    if (!matter) return answer({ status: "which", matters: found.could.flatMap(({ id }) => matters.find((m) => m.id === id) ?? []).map(({ id, label }) => ({ id, label })) });

    const { work, billed, fees, draftId, today } = await asViewer((q) => billableOn(q, member.firmId, matter.id));
    const given = work.slice(0, INVOICE_WORDS_WORK);
    if (request.signal.aborted) return answer({ error: FAILED }, 499);
    const run = await runAiFeature({
      feature: "invoices-draft",
      member,
      clientIds: [matter.clientId],
      // Looked at above, before anything else is read.
      typed: null,
      matterId: matter.id,
      signal: request.signal,
      recorded: invoicesFixtureModel,
      call: (model, context) =>
        readInvoiceWords({ typed: words, client: matter.clientName, matter: matter.name, work: given.map(({ id, kind, day, who, words: its }) => ({ id, kind, day, who: who?.name ?? null, words: its })), fees: feesMeant(words, fees), context, signal: request.signal }, model),
    });
    if (!run.ok) return answer({ error: run.message }, run.status);
    if (run.data.status !== "found") return answer({ status: run.data.status });
    const billsTime = runBillsTime(matter.feeTerms);
    const invoice = invoiceInWords(run.data, { work, billed, given: given.length, billsTime, fees, me: member.userId, today });
    // The matter chosen on the page is the one billed, whatever the words say. When they say another, that's said first.
    const other = found.is && found.is.id !== matter.id ? matters.find((m) => m.id === found.is?.id) : null;
    if (other) invoice.notes.unshift(`Your words sound like ${other.label}. This is for ${matter.label}, the matter you chose.`);
    return answer({ status: "read", matter: { id: matter.id, label: matter.label }, invoice, draftId, billsTime });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read an invoice in words", (err as Error)?.name);
    return answer({ error: FAILED }, 500);
  }
}
