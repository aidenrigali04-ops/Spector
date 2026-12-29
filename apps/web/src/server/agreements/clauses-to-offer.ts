import "server-only";
import type { OfferedClause } from "@spector/brain";
import { clauseLines, partyNames, standInsOf, type PMDoc } from "@spector/core/agreements";
import { asViewer } from "@/server/sql";
import { listClausesOn } from "./library";
import type { AgreementDetail } from "./queries";

/*
 * The clause library as Spector is given it for one request (AI in Agreements, part 2): each clause as it would read in
 * this agreement, likeliest first. The model names one by its number, and what goes into the draft is the content here,
 * never the model's words and never one looked up by a name it gives.
 */

export interface ClauseToOffer extends OfferedClause {
  content: PMDoc;
}

/** The most of a library that's read for one request. What's sent of it is less (packages/brain/src/features/agreements/write.ts). */
const READ = 200;

/** A word's start is enough to tell it by: "fees" and "fee", "dispute" and "disputes". Words every request has tell nothing. */
const STEM = 5;
const COMMON = new Set("a about add agreement an and any are as be by can clause do does for from has have how if in is it its may of on one or our say section should that the their them they this to us we what when who will with write you your".split(" "));
const stems = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !COMMON.has(w)).map((w) => w.replace(/s$/, "").slice(0, STEM)));

type For = Pick<AgreementDetail, "variables" | "recipients">;

function asOffered({ id, title, source, content }: Awaited<ReturnType<typeof listClausesOn>>[number], agreement: For): ClauseToOffer {
  const roles = partyNames(agreement.recipients);
  return { id, title, by: source === "firm" ? "firm" : "starter", content, lines: clauseLines(content, agreement.variables, roles), stands: standInsOf(content, agreement.variables, roles) };
}

export async function clausesToOffer(agreement: For, request: string): Promise<ClauseToOffer[]> {
  const asked = [...stems(request)];
  // A library can hold more than is read at once: what's nearest to the request is read first.
  const clauses = await asViewer((q, viewer) => listClausesOn(q, viewer, { about: asked, limit: READ }));
  const about = (title: string, text: string) => {
    const [named, said] = [stems(title), stems(text)];
    return asked.reduce((n, w) => n + (named.has(w) ? 3 : said.has(w) ? 1 : 0), 0);
  };
  return (
    clauses
      .map((c) => asOffered(c, agreement))
      .filter((c) => c.lines.length)
      .map((clause) => ({ clause, score: about(clause.title, clause.lines.map((l) => l.text).join("\n")) }))
      // The firm's own come first in the library, and stay first among those as near to what was asked.
      .toSorted((a, b) => b.score - a.score)
      .map(({ clause }) => clause)
  );
}

/** The clause a draft of new text started from, when it's still one they can read. */
export async function clauseStartedFrom(agreement: For, id: string): Promise<ClauseToOffer | undefined> {
  const [clause] = await asViewer((q, viewer) => listClausesOn(q, viewer, { id, limit: 1 }));
  return clause && asOffered(clause, agreement);
}
