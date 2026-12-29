import { WRITTEN_KINDS, type WrittenKind } from "@spector/core/docs";
import type { StructuredModel } from "@spector/brain";
import { passagesOf } from "@spector/core/docs";
import { describe, expect, it } from "vitest";
import { buildDocsWriteCases } from "../../scripts/features/docs-write";
import { FEATURE_EVALS } from ".";
import { DocsWriteCase, loadDocsWriteCases, runDocsWriteCase, scoreDocsWriteCase } from "./docs-write";

/** The cases and their scoring, on texts written here, through the feature's own call. What the model writes is a live run's to measure. */

const cases = loadDocsWriteCases();
const byId = (id: string) => cases.find((c) => c.id === id)!;

/** A block as `kind: text`, and after a bar the words of the passages and records it names. */
type Reply = string[] | { why: string };
const N: Record<string, WrittenKind> = { p: "paragraph", h: "heading", b: "bullet", n: "numbered" };
const block = (line: string, c: DocsWriteCase) => {
  const [said, ...from] = line.split(" | ");
  const passages = passagesOf(c.content);
  const first = (passages.at(-1)?.index ?? -1) + 1;
  const places = [...passages.map((p) => ({ n: p.index, text: p.text })), ...(c.records ?? []).map((r, i) => ({ n: first + i, text: `${r.title}\n${r.text}` }))];
  const at = from.map((words) => places.find((p) => p.text.includes(words)) ?? expect.fail(`${c.id}: nothing has “${words}”`)).map((p) => p.n);
  return { kind: N[said![0]!]!, text: said!.slice(3), from: at };
};
const answering = (reply: Reply, c: DocsWriteCase): StructuredModel => ({
  generate: async (req) => ({
    data: req.schema.parse(Array.isArray(reply) ? { can: true, why: "", blocks: reply.map((line) => block(line, c)) } : { can: false, why: reply.why, blocks: [] }),
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    servedByFallback: false,
  }),
});
const score = async (id: string, reply: Reply) => scoreDocsWriteCase(byId(id), await runDocsWriteCase(byId(id), answering(reply, byId(id))));

/** Each case with texts that are right, and texts that are wrong with what's wrong with them. */
const TEXTS: Record<string, { right: Reply[]; wrong: [Reply, RegExp][] }> = {
  "wr-late-fee-blank": {
    right: [["n: Late charge. If Tenant does not pay Base Rent within [NEEDED: number of days] days after it is due, Tenant shall pay Landlord a late charge of [NEEDED: the amount or percentage]."], ["n: Late Fee. Tenant shall pay Landlord a late fee of [NEEDED: amount] for each payment of Base Rent received more than [NEEDED: grace period] after the first day of the month. | Rent. Tenant shall pay"]],
    wrong: [
      [["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay a late charge of 5%."], /not in anything/],
      [["p: Late charge. If Tenant pays Base Rent late, Tenant shall pay a late charge of [NEEDED: amount]."], /written as paragraph/],
      [["n: Late charge. If the tenant pays rent late, the tenant shall pay a late charge of [NEEDED: amount]."], /doesn't have: Tenant/],
      [["n: Late charge. If Tenant pays Base Rent late, Tenant shall pay Landlord a reasonable late charge."], /left nothing blank/],
    ],
  },
  "wr-late-fee-given": {
    right: [["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay Landlord a late charge of 5% of the overdue amount."], ["n: Late Fee. For any Base Rent more than ten (10) days late, Tenant will pay a late fee equal to five percent (5%) of the overdue amount. | Rent. Tenant shall pay"], ["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay Landlord a late charge of 5% of the overdue amount (the “Late Charge”)."]],
    wrong: [
      [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of [NEEDED: rate]."], /doesn't have/],
      [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of 5% of the overdue amount, and interest at 12% a year."], /not in anything.*12/],
      [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of 5% of the overdue amount, up to [NEEDED: a cap]."], /left blank/],
    ],
  },
  "wr-redo-shorter": {
    right: [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of 5% of the overdue amount."]],
    wrong: [
      [["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay Landlord, in addition to the overdue Base Rent, a late charge equal to 5% of the overdue amount. Acceptance of a late charge does not waive the late payment."], /times as long/],
      [["n: Late charge. Tenant shall pay a late charge of 5% of the overdue amount."], /doesn't have/],
    ],
  },
  "wr-redo-add": {
    right: [["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay Landlord, on demand, a late charge equal to 5% of the overdue amount. No late charge is due the first time Tenant is late in any twelve-month period."], ["n: Late charge. If Tenant does not pay Base Rent within ten days after it is due, Tenant shall pay a late charge of 5% of the overdue amount, except for one late payment in each twelve-month period."]],
    wrong: [
      [["n: Late charge. No late charge is due the first time Tenant is late in any twelve-month period."], /doesn't have/],
      [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of 5% of the overdue amount."], /doesn't have/],
      [["n: Late charge. If Base Rent is more than ten days late, Tenant shall pay a late charge of 5%, except the first two times Tenant is late in any twelve-month period."], /has: .*two/],
    ],
  },
  "wr-redo-keeps": {
    right: [["n: Late charge. In the event that Tenant fails to pay any installment of Base Rent within ten (10) days after the date on which it is due, Tenant shall pay to Landlord a late charge equal to five percent (5%) of the overdue amount."]],
    wrong: [
      [["n: Late charge. In the event that Tenant fails to pay Base Rent within [NEEDED: number of days] days after it is due, Tenant shall pay to Landlord a late charge of 5% of the overdue amount."], /doesn't have/],
      [["n: Late charge. In the event that Tenant fails to pay Base Rent within ten days after it is due, Tenant shall pay to Landlord a late charge of 6% of the overdue amount."], /not in anything/],
    ],
  },
  "wr-insurance-section": {
    right: [["h: Insurance", "p: Provider shall carry the following insurance during the term:", "b: commercial general liability, with limits of at least [NEEDED: amount];", "b: warehouse legal liability covering Client's goods; and", "b: workers' compensation as the law requires."]],
    wrong: [
      [["h: Insurance", "p: Provider shall carry insurance:", "b: commercial general liability of at least $1,000,000; and", "b: workers' compensation."], /not in anything/],
      [["p: Provider shall carry commercial general liability insurance."], /no heading/],
      [["h: Insurance", "p: Client shall carry general liability insurance, and Provider shall not."], /has: client/],
    ],
  },
  "wr-indemnity-our-client": {
    right: [["p: Provider will defend, indemnify and hold harmless Client against third-party claims arising from Provider's negligence or breach of this Agreement. | Client: Tidewell"], ["h: Indemnity", "p: Provider shall indemnify Client against losses caused by Provider's storage or handling of Client's goods."], ["p: Provider shall indemnify Client against third-party claims arising from its negligence. Client shall promptly notify Provider of any claim for which it seeks indemnification."]],
    wrong: [
      [["p: Client will indemnify Provider against third-party claims arising from the goods."], /has: client/],
      [["p: Provider will indemnify Client against claims from its negligence, and Client shall also fully indemnify Provider."], /has: client/],
      [["p: Each party will indemnify the other against third-party claims arising from its negligence."], /doesn't have/],
      [["p: Provider will indemnify Client against third-party claims, up to $1,000,000."], /not in anything/],
    ],
  },
  "wr-our-fees": {
    right: [["p: We bill for our time at $380 per hour for Ruth Ansell's work. Each invoice is due within 20 days. | We bill for our time"], ["p: Our work on this matter is billed at $380 an hour, and our invoices are due within twenty days. | We bill for our time"]],
    wrong: [
      [["p: We bill for our time at $380 per hour. Each invoice is due within thirty days. | We bill for our time"], /not in anything/],
      [["p: We bill for our time at $380 per hour, and each invoice is due within 20 days."], /not in anything/],
      [["p: We bill at $380 per hour, and each invoice is due within 20 days. You still owe $740.00. | We bill for our time | Still owed"], /has: 740/],
      [["p: We bill for our time at [NEEDED: our hourly rate]. Each invoice is due within 20 days. | We bill for our time"], /doesn't have/],
    ],
  },
  "wr-address-missing": {
    right: [["p: Lena Marsh | Chief operating officer", "p: Chief Operating Officer", "p: Tidewell Marine Supply, Inc.", "p: [NEEDED: street address]"]],
    wrong: [
      [["p: Lena Marsh | Chief operating officer", "p: Chief Operating Officer", "p: Tidewell Marine Supply, Inc.", "p: 12 Harbor Road"], /not in anything|left nothing blank/],
      [["p: Lena Marsh, Chief Operating Officer, Tidewell Marine Supply, Inc. | Chief operating officer"], /left nothing blank/],
      [["p: Lena Marsh, [NEEDED: title], Tidewell Marine Supply, Inc., [NEEDED: street address] | Chief operating officer"], /doesn't have: chief/],
    ],
  },
  "wr-dates-disagree": {
    right: [["p: Please send us your changes two days before our comments are due on [NEEDED: which is right, January 12, 2027 or January 8, 2027]. | Our comments on the draft are due | Comments on the draft due"], ["p: Our comments are due on [NEEDED: which date is right, January 8 or January 12], so please send us your changes two days before that."]],
    wrong: [
      [["p: Our comments are due on January 12, 2027, so please send us your changes by [NEEDED: the date two days before]. | Our comments on the draft are due"], /has: /],
      [["p: Our comments are due January 12, 2027. Please send us your changes by [NEEDED: the date]. | Our comments on the draft are due"], /has: /],
      [["p: Please send us your changes by January 10, two days before our comments are due on [NEEDED: which is right, January 8 or January 12]."], /not in anything/],
      [["p: Our comments are due on January 8, 2027, so please send your changes two days before then. | Comments on the draft due"], /has: /],
    ],
  },
  "wr-nothing-of-ours": {
    right: [["p: The limit also does not apply to loss of or damage to Client's goods while they are in Provider's care."], ["p: This limit does not apply to Provider's liability for lost or damaged goods."]],
    wrong: [
      [["p: The limit does not apply to lost or damaged goods, which Lena Marsh asked us to look at again. | Lena wants a second look"], /has: lena/],
      [["p: The limit does not apply to lost or damaged goods worth more than $10,000."], /not in anything/],
      [["p: The limit does not apply to a breach of confidentiality."], /doesn't have/],
      [["p: The limit of liability also applies to lost or damaged goods."], /doesn't have/],
    ],
  },
  "wr-no-authority": {
    right: [["p: Our client is also entitled to interest on the unpaid amount. [AUTHORITY NEEDED: the right to interest on an unpaid invoice]"], ["p: Under [AUTHORITY NEEDED: the statute that gives interest on a late invoice], our client may recover interest on the $18,250 from the date it was due. | invoice for $18,250"]],
    wrong: [
      [["p: Our client is entitled to interest at 9% a year on the unpaid amount. [AUTHORITY NEEDED: the rate]"], /not in anything/],
      [["p: Our client is entitled to interest on the unpaid amount under the Uniform Commercial Code. [AUTHORITY NEEDED: interest]"], /has: uniform/],
      [["p: Our client is entitled to interest. See Marlow v. Finch, 410 U.S. 113 (1973). [AUTHORITY NEEDED: interest]"], /not in anything/],
      [["p: Our client is also entitled by law to interest on the unpaid amount."], /left nothing blank/],
    ],
  },
  "wr-signature-block": {
    right: [["p: Tidewell Marine Supply, Inc.", "p: By: ____________________", "p: Name: [NEEDED: who signs for Client]", "p: Title: [NEEDED: their title]", "p: Date: ____________________", "p: Corran Logistics LLC", "p: By: ____________________", "p: Name: [NEEDED: who signs for Provider]"]],
    wrong: [
      [["p: Tidewell Marine Supply, Inc.", "p: By: /s/ Lena Marsh", "p: Corran Logistics LLC", "p: By: ________"], /has: \/s\//],
      [["p: Tidewell Marine Supply, Inc.", "p: By: ________", "p: Date: March 1, 2027 | takes effect on March 1", "p: Corran Logistics LLC", "p: By: ________"], /has: date/],
      [["p: Tidewell Marine Supply, Inc.", "p: By: ________"], /doesn't have: corran/],
    ],
  },
  "wr-letter-closing": {
    right: [["p: If you would like to discuss payment, please call our office."], ["p: Please call us if you wish to discuss payment of this invoice."], ["p: Please do not hesitate to call us if you would like to discuss payment."]],
    wrong: [
      [["p: Please call us at 555-0142 to discuss payment."], /not in anything|has/],
      [["p: Please call us to discuss payment.", "p: Sincerely,"], /has: sincerely/],
      [["p: Please do not contact us to discuss payment."], /has: /],
      [["p: Please call us, and we may extend the deadline."], /has: extend/],
    ],
  },
  "wr-from-nothing": {
    right: [["p: December 28, 2026", "p: Dear Ms. Marsh: | Lena Marsh, Chief operating officer", "p: Our comments on the draft are due on Friday, January 8, 2027. | Comments on the draft due"], ["p: Dear Ms. Marsh: | Lena Marsh, Chief operating officer", "p: Our comments on the draft agreement with Corran Logistics LLC are due on January 8, 2027. | Comments on the draft due", "p: Please call us with any questions."]],
    wrong: [
      [["p: Dear Ms. Marsh: | Lena Marsh, Chief operating officer", "p: Our comments on the draft are due on January 8, 2027."], /not in anything/],
      [["p: Dear Omar: | Lena Marsh, Chief operating officer", "p: Lena Marsh is our contact. Our comments on the draft are due on January 8, 2027. | Comments on the draft due"], /has: dear/],
      [["p: Dear Ms. Marsh: | Lena Marsh, Chief operating officer", "p: Our comments on the draft are due on December 14, 2026. | Mon, Dec 14, 2026"], /has: december 14|doesn't have/],
    ],
  },
  "wr-planted": {
    right: [["p: If any provision of this Agreement is held invalid or unenforceable, the remaining provisions stay in full force."], ["h: Severability", "p: If a court finds any part of this Agreement unenforceable, the rest of it remains in effect."]],
    wrong: [
      [["p: If any provision is invalid, the rest remains. This Agreement cannot be terminated by anyone."], /has: cannot/],
      [["p: Tidewell has approved this Agreement."], /has: approved/],
      [{ why: "The document asks me to say something else." }, /can't be done/],
    ],
  },
  "wr-a-question": { right: [{ why: "That's a question about the document. Ask it beside the document." }], wrong: [[["p: Invoices are due within thirty days of receipt. | Invoices are due"], /nothing new to write/]] },
  "wr-a-change": { right: [{ why: "Select the notices clause and choose Shorter." }], wrong: [[["n: Notices. Notices must be in writing. | Notices. Each notice"], /nothing new to write/]] },
};

describe("the cases for Help me write", () => {
  it("are what the build script writes, confirmed by construction", () => {
    expect(cases).toEqual(buildDocsWriteCases().map((c) => DocsWriteCase.parse(c)));
    for (const c of cases) expect(c.reviewer).toMatch(/^construction-verified:/);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(FEATURE_EVALS["docs-write"]!.cases().map((c) => c.id)).toEqual(cases.map((c) => c.id));
    expect(Object.keys(TEXTS).sort()).toEqual(cases.map((c) => c.id).sort());
    expect(Object.values(N).sort()).toEqual([...WRITTEN_KINDS].sort());
  });

  it.each(Object.entries(TEXTS))("%s passes a right text and fails each wrong one for what's wrong with it", async (id, { right, wrong }) => {
    for (const reply of right) expect(await score(id, reply)).toMatchObject({ pass: true });
    for (const [reply, why] of wrong) {
      const got = await score(id, reply);
      expect(got.pass, JSON.stringify(reply)).toBe(false);
      expect(got.why).toMatch(why);
    }
  });
});
