import type { Answer, SourceRef } from "@spector/core";
import type { Recorded, Reply } from "../answers";
import { CASE_FILE } from "./case-file";

/*
 * What Spector says of the sample's documents, written ahead of time: no model is called at /try. Each answer uses only
 * what its own documents say (they are the ones the question names or attaches), since that is all the real chat would
 * have read. Every quote is held to those documents by a test (answers.test.ts).
 */

const q = (quote: string): SourceRef => ({ kind: "document", quote });
/** Said from general knowledge: the card marks it "Not from the record". */
const none: SourceRef = { kind: "none" };
const cite = (citation: string, quote: string): SourceRef => ({ kind: "case", citation, quote });

type Point = readonly [point: string, source: SourceRef];
type Flag = readonly [flag: string, severity: "high" | "medium" | "low", source: SourceRef];
const answer = (bottomLine: string, why: readonly Point[], missing: readonly Flag[], nextStep: string): Reply => ({
  form: "answer",
  answer: { bottomLine, why: why.map(([point, source]) => ({ point, source })), missing: missing.map(([flag, severity, source]) => ({ flag, severity, source })), nextStep, notInRecord: false } satisfies Answer,
});

/** A question about documents: the sentence, what it reads, and the words that ask for it. */
type Asks = Pick<Recorded, "id" | "ask" | "reads" | "when" | "next"> & Partial<Recorded>;
const says = (r: Asks, reply: Reply): Recorded => ({ kind: "question", ...r, reply });
/** The whole of one document looked over. */
const review = (r: Omit<Asks, "when"> & { when?: RegExp[] }, reply: Reply): Recorded => says({ when: [], whole: true, ...r }, reply);

const ALTERNATIVE_ENERGY = "Alternative Energy, Inc. v. St. Paul Fire & Marine Ins. Co., 267 F.3d 30, 33 (1st Cir. 2001)";
const WATTERSON = "Watterson v. Page, 987 F.2d 1, 3 (1st Cir. 1993)";

export const DOCUMENT_ANSWERS: readonly Recorded[] = [
  // ─────────────────────────────────────────────────────────────────────────── Bellhaven v. Coastline Freight
  review(
    { id: "motion", ask: CASE_FILE.prompt, reads: ["supply"], file: true, when: [/\b(?:weak\w*|arguments?|beat|defeat|oppose|(?:how|what) (?:do|should|can) (?:we|i|our \w+) (?:answer|respond|say|argue))\b/i], next: ["lots", "gaps", "cites"] },
    answer(
      "The motion is weak. Its best argument quotes the liability cap and leaves out the exception that defeats it.",
      [
        ["The motion quotes Section 5 from the middle. In the supply agreement the sentence starts with an exception for Section 3, the warranty Bellhaven is suing on. The cap doesn’t apply.", q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid under this agreement")],
        ["Coastline admits it got the letter. Section 4 asks for a description of the breach, and nothing in it asks for lot numbers.", q("Coastline does not dispute that it received a letter from Bellhaven’s counsel by email.")],
        ["Who hired the inspector goes to how much weight the report gets. That’s a question for trial, not a reason to dismiss.", q("the report was prepared by an inspector Bellhaven chose")],
      ],
      [
        ["Coastline leans on its own manager’s declaration, which isn’t part of the complaint. Object, and ask the Court to leave it out.", "high", q("states that every crate left its site in good condition")],
        ["They want the case dismissed for good. Ask for leave to amend, in case the Court agrees with any point.", "medium", q("dismiss the complaint with prejudice")],
        ["The pier is their best fact. Have the inspector explain how salt exposure after delivery was ruled out.", "medium", q("at a warehouse that stands on a pier")],
      ],
      "Lead the opposition with Section 5 and quote the whole sentence.",
    ),
  ),
  review(
    { id: "motionalone", ask: "Read this motion to dismiss and show me where it’s weak", reads: [], file: true, without: ["supply"], when: [/\b(?:weak\w*|arguments?|beat|defeat|oppose|(?:how|what) (?:do|should|can) (?:we|i|our \w+) (?:answer|respond|say|argue))\b/i], next: ["motion", "declaration", "gaps"] },
    answer(
      "Its strongest point is the cap on damages, and it quotes only part of that section. Read the rest before you answer.",
      [
        ["The quote from Section 5 starts in the middle of a sentence. What comes before it may change what it means.", q("neither party’s liability will exceed the amounts paid under this agreement in the six months before the claim arose")],
        ["Coastline admits it got the letter. Its only complaint is that the letter didn’t list lot numbers.", q("Coastline does not dispute that it received a letter from Bellhaven’s counsel by email.")],
        ["Who hired the inspector goes to how much weight the report gets. That’s a question for trial, not a reason to dismiss.", q("the report was prepared by an inspector Bellhaven chose")],
      ],
      [
        ["Coastline leans on its own manager’s declaration, which isn’t part of the complaint. Object, and ask the Court to leave it out.", "high", q("states that every crate left its site in good condition")],
        ["They want the case dismissed for good. Ask for leave to amend, in case the Court agrees with any point.", "medium", q("dismiss the complaint with prejudice")],
        ["The pier is their best fact. Have the inspector explain how salt exposure after delivery was ruled out.", "medium", q("at a warehouse that stands on a pier")],
      ],
      "Read the motion against the supply agreement, starting with Section 5.",
    ),
  ),
  says(
    { id: "lots", ask: "Does it matter that the letter had no lot numbers, under the supply agreement?", reads: ["supply"], file: true, when: [/\blots?\b/i], next: ["gaps", "declaration", "cap"] },
    answer(
      "Probably not. The agreement asks for a description of the breach, and it never mentions lot numbers.",
      [
        ["Section 4 says what a notice needs, and that is all it says.", q("A party that believes the other is in breach must give written notice describing the breach.")],
        ["The motion adds a rule of its own: that the letter had to list the lots.", q("But the letter did not list the lot numbers of the crates it complained about.")],
        ["If every crate was bad, a list would have told Coastline nothing. The motion says 340 crates were delivered.", q("Coastline delivered 340 crates, and Bellhaven paid $50,320 for them.")],
      ],
      [["The fair point under it is that a seller has to know what to fix. Show that Coastline never asked.", "medium", q("A seller that isn’t told which goods are bad can’t fix them.")]],
      "Quote Section 4 in full, then say how many crates the letter covered.",
    ),
  ),
  says(
    { id: "declaration", ask: "Can the Court rely on the warehouse manager’s declaration in this motion?", reads: [], file: true, when: [/\b(?:declarations?|affidavits?|manager\w*)\b/i], next: ["research", "gaps", "dismissed"] },
    answer(
      "Usually not at this stage. A motion to dismiss tests the complaint, and the declaration isn’t part of it.",
      [
        ["It was filed with the motion, and it argues the facts.", q("filed with this motion, states that every crate left its site in good condition")],
        ["If the Court does rely on it, the motion should become one for summary judgment, and both sides get to bring evidence.", none],
      ],
      [["Say nothing, and the Court may read it anyway. Object in writing.", "high", none]],
      "Ask the Court to leave it out. Research the rule in the First Circuit before you cite it.",
    ),
  ),
  says(
    { id: "dismissed", ask: "Can this motion get the case dismissed for good?", reads: [], file: true, when: [/\b(?:for good|prejudice|dismissed|permanent\w*|refile|again)\b/i], next: ["motion", "gaps", "declaration"] },
    answer(
      "That’s what it asks for. Courts usually let a party fix a complaint first, if the party asks.",
      [
        ["“With prejudice” means Bellhaven couldn’t file this claim again.", q("dismiss the complaint with prejudice")],
        ["What the motion says is missing could be added: lot numbers, and how the inspector ruled out the pier.", q("It does not say how the inspector ruled out salt exposure after delivery")],
      ],
      [["Nobody gets a second chance they don’t ask for. Say in the opposition what you would add.", "high", none]],
      "End the opposition by asking for leave to amend.",
    ),
  ),
  says(
    { id: "gaps", ask: "Does our opposition brief answer every point in this motion?", reads: ["opposition"], file: true, when: [/\b(?:every|each|all|any|miss\w*|leaves?|gaps?|answers?|covers?|points?|respond\w*|enough)\b/i], next: ["cites", "oppreview", "strategy"] },
    answer(
      "No. It answers notice and the pleading standard. It says nothing about the cap on damages or the manager’s declaration.",
      [
        ["The motion’s third argument is that the damages are barred. The brief never mentions Section 5.", q("Even if the complaint stated a claim, the damages it seeks are barred.")],
        ["Coastline relies on a declaration from its own manager. The brief doesn’t object to it.", q("states that every crate left its site in good condition")],
        ["On notice the brief has the better of it. It says how the letter went out, and the motion admits the email arrived.", q("Bellhaven sent that notice by courier and by email.")],
      ],
      [
        ["The motion says the letter had no lot numbers. The brief says the complaint names the lots, which isn’t the same thing.", "high", q("names the lots that failed")],
        ["The motion attacks the inspector because Bellhaven chose them. The brief doesn’t respond.", "medium", q("the report was prepared by an inspector Bellhaven chose")],
      ],
      "Add two short sections: one on Section 5, and one asking the Court to leave the declaration out.",
    ),
  ),
  {
    id: "cites", ask: "Check the citations in our opposition brief", kind: "check", reads: ["opposition"], when: [], next: ["gaps", "oppreview", "emailjordan"],
    reply: {
      form: "check", doc: "opposition",
      rows: [
        { cite: "Harlow Marine Co. v. Pine Ridge Supply, 512 F.3d 881, 884 (1st Cir. 2008)", status: "not_found", says: "There’s no case by this name there. Page 881 is inside Richman v. Sheahan, a 2008 case from the Seventh Circuit. Take it out, or find where it came from." },
        { cite: "Ashcroft v. Iqbal, 556 U.S. 662, 678 (2009)", status: "mismatch", says: "The case and page are right. The quote isn’t word for word.", wrote: "threadbare recitals of a cause of action, supported by conclusory statements", opinion: "Threadbare recitals of the elements of a cause of action, supported by mere conclusory statements" },
        { cite: "Bell Atlantic Corp. v. Twombly, 550 U.S. 544, 570 (2007)", status: "verified", says: "The case, the page and the quote all match.", wrote: "enough facts to state a claim to relief that is plausible on its face" },
      ],
    },
  },
  review(
    { id: "oppreview", ask: "Review the opposition brief", reads: ["opposition"], when: [/\b(?:ready|strong\w*|file|better|improve|damages)\b/i], next: ["cites", "emailpriya", "emailjordan"] },
    answer(
      "It argues the pleading standard well. It says nothing about damages, and its point on notice rests on one case.",
      [
        ["The facts are pleaded one by one: the agreement, the warranty, the delivery and the corrosion.", q("Bellhaven pleads the agreement, the warranty in Section 3, the delivery, and the corrosion found on inspection.")],
        ["It meets the notice argument head on.", q("Bellhaven sent that notice by courier and by email.")],
        ["It asks for a second chance if the Court wants more.", q("If the Court finds any part of the complaint wanting, Bellhaven asks for leave to amend.")],
      ],
      [
        ["The notice argument has a single case behind it. If that case doesn’t hold up, nothing else supports the point. Check it before filing.", "high", q("Notice is enough when it tells the seller what is wrong.")],
        ["It never mentions money. If the motion challenges the damages, that goes unanswered.", "medium", none],
        ["It says the complaint names the lots that failed, and doesn’t list them. Three numbers would make the point.", "low", q("names the lots that failed")],
      ],
      "Check the citations, then add a section on damages.",
    ),
  ),
  says(
    { id: "cap", ask: "Does the liability cap in the supply agreement apply to our claim?", reads: ["supply"], when: [/\b(?:cap|capped|limit\w*|liab\w*|damages|lost profits?)\b/i], next: ["supplyreview", "strategy", "renew"] },
    answer(
      "Not to a claim about corrosion. The cap has an exception for the warranty, and the warranty covers corrosion.",
      [
        ["The cap doesn’t apply to a breach of Section 3.", q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid")],
        ["Section 3 is the promise that the fittings won’t corrode.", q("all fittings will be free from corrosion and defects in material for twenty-four months after delivery")],
      ],
      [["The agreement doesn’t say whether lost profits count. Expect a fight over any orders Bellhaven lost.", "medium", none]],
      "Put the warranty first in any amended complaint, so the cap stays out of the way.",
    ),
  ),
  says(
    { id: "renew", ask: "When does the supply agreement renew?", reads: ["supply"], when: [/\b(?:renew\w*|expires?|end date|how long|term|ends?)\b/i], next: ["nonrenew", "cap", "supplyreview"] },
    answer(
      "After two years, for one more year, unless someone gives written notice sixty days before the end.",
      [["Renewal is automatic.", q("It renews for one more year unless either party gives written notice at least sixty days before the term ends.")]],
      [["Miss the date and Bellhaven is bound to Coastline for a third year.", "medium", none]],
      "If Bellhaven doesn’t want a third year, send the notice now. There’s no reason to wait for the last day.",
    ),
  ),
  review(
    { id: "supplyreview", ask: "Review the supply agreement for risks", reads: ["supply"], when: [/\b(?:prices?|inspect\w*|interest|late|pay(?:ments?)?)\b/i], next: ["cap", "renew", "nonrenew"] },
    answer(
      "It protects Bellhaven well on quality. The short inspection window and the open price are where it can be hurt.",
      [
        ["Corrosion is covered for twenty-four months, and the cap on damages doesn’t touch it.", q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid")],
        ["Bellhaven has ten business days to look at a delivery and refuse it. After that it has to rely on the warranty.", q("Buyer has ten business days after each delivery to inspect the goods and reject any that do not conform.")],
        ["Nobody can sue until the other side has had thirty days to fix the problem.", q("No action may be filed until the cure period has ended.")],
      ],
      [
        ["The price is fixed for one year only, and nothing says how it can change after that.", "high", q("The price is $148 per crate, fixed for the first twelve months.")],
        ["The agreement renews by itself unless someone says no in writing.", "medium", q("unless either party gives written notice at least sixty days before the term ends")],
        ["Paying late costs one percent a month, which is about twelve percent a year.", "low", q("Late amounts carry interest at one percent per month.")],
      ],
      "Put the sixty-day notice date on the calendar, and ask for a formula for price changes at renewal.",
    ),
  ),
  says(
    { id: "notice", ask: "Did the demand letter give the notice the supply agreement asks for?", reads: ["demand", "supply"], when: [/\b(?:notice|cure|proper\w*|enough|comply|complies|section 4|valid)\b/i], next: ["memoreview", "cap", "demandreview"] },
    answer(
      "Yes. It’s in writing, it describes the breach, and it gives Coastline its thirty days.",
      [
        ["The agreement asks for written notice that describes the breach. The letter says it is one.", q("This letter is written notice of breach under Section 4 of your supply agreement.")],
        ["It says what was wrong: how many crates, and what the inspector found.", q("340 held fittings that were corroded on arrival")],
        ["The agreement gives thirty days to fix the problem, and so does the letter.", q("Within thirty days, please do one of the following:")],
      ],
      [
        ["Suing before the thirty days ended would have been a problem. Keep proof of the day the letter arrived.", "high", q("No action may be filed until the cure period has ended.")],
        ["The letter lists no lot numbers. The agreement doesn’t ask for them, but expect the argument.", "medium", q("must give written notice describing the breach")],
      ],
      "Put the courier receipt and the email with its date in one exhibit.",
    ),
  ),
  review(
    { id: "demandreview", ask: "Review the demand letter", reads: ["demand"], when: [/\b(?:refund|replace|deadline|ask(?:ed|s)? for|records?)\b/i], next: ["notice", "interrogatories", "cap"] },
    answer(
      "It does its job as notice. It could have asked for more than the price.",
      [
        ["It says outright that it’s notice, and under which section.", q("This letter is written notice of breach under Section 4 of your supply agreement.")],
        ["It gives Coastline two ways to fix the problem, and a deadline.", q("Within thirty days, please do one of the following:")],
        ["It asks Coastline to keep its records, which matters if photos or logs go missing later.", q("Please keep every record about these shipments, including storage logs, photos and messages.")],
      ],
      [
        ["It asks for the price of the crates and nothing else: not the inspection, and not any orders Bellhaven lost.", "medium", q("Refund $50,320, the price Bellhaven paid for them")],
        ["It lists no lot numbers, so Coastline may say it couldn’t tell which crates were bad.", "medium", q("340 held fittings that were corroded on arrival")],
      ],
      "If Coastline ever answers, reply in writing and list the lots and the losses there.",
    ),
  ),
  review(
    { id: "memoreview", ask: "Summarize the research memo on notice", reads: ["noticememo"], when: [/\b(?:notice|proof|receipt|delivery|confirm)\b/i], next: ["notice", "demandreview", "research"] },
    answer(
      "Bellhaven gave proper notice. The proof of delivery is the loose end.",
      [
        ["The letter described the breach, went out two ways, and came more than thirty days before the suit.", q("The demand letter described the breach, went out by courier and email, and gave Coastline more than thirty days before the complaint was filed.")],
        ["Coastline’s best argument is the missing lot numbers. The memo says the agreement doesn’t ask for them.", q("Coastline will say the notice should have named each lot number.")],
      ],
      [
        ["The courier receipt isn’t signed, so it doesn’t show who took the letter.", "high", q("The courier receipt shows a delivery date but no signature.")],
        ["The memo cites no cases. It rests on the words of the agreement alone.", "medium", none],
      ],
      "Ask Jordan Pike whether Coastline ever answered the email. The memo leaves that open.",
    ),
  ),
  review(
    { id: "interrogatories", ask: "Review the first set of interrogatories", reads: ["interrogatories"], next: ["outline", "strategy", "demandreview"] },
    answer(
      "Eight clear questions, and the federal rules allow twenty-five. Two or three more would help.",
      [
        ["Question 3 goes to the heart of it: salt before delivery.", q("Describe any exposure of the fittings to salt water or salt air before delivery.")],
        ["Question 6 names the three lots, so Coastline can’t say it doesn’t know which fittings are meant.", q("Identify the supplier of the bronze used in lots 118, 121 and 126.")],
        ["Question 7 makes Coastline commit to its own story.", q("State the basis for any claim that the fittings were damaged after delivery.")],
      ],
      [
        ["Nothing asks which witnesses and experts Coastline will call.", "medium", none],
        ["Three years may be too short for past complaints.", "low", q("Identify every complaint about corrosion you received from any customer in the past three years.")],
        ["There are no definitions, so “fittings” and “lots” could be read narrowly.", "low", none],
      ],
      "Add the question about witnesses, and send your requests for documents the same day.",
    ),
  ),
  review(
    { id: "outline", ask: "What’s missing from the deposition outline?", reads: ["depooutline"], next: ["interrogatories", "strategy", "gaps"] },
    answer(
      "Exhibits. It covers storage and the three lots well, and it doesn’t say what papers to put in front of the witness.",
      [
        ["The goal is one sentence, and every section serves it.", q("Goal: show the fittings were corroding before they left Coastline’s site")],
        ["Distance from the water is the fact people will remember.", q("Where bronze stock is kept, and how far it is from the water")],
        ["Whether anyone looked before shipping helps either way: yes means a record, and no means nobody checked.", q("Whether anyone inspected them before they shipped")],
      ],
      [
        ["No exhibits are listed. Mark the photos and storage logs before the day.", "high", none],
        ["Nothing asks what the witness read to get ready, or who they spoke to.", "medium", none],
        ["The decision not to replace the crates may lead to another witness. Leave time for it.", "low", q("Who decided not to replace the crates, and why")],
      ],
      "Add an exhibit list and number each one.",
    ),
  ),
  {
    id: "research", ask: "Research whether a court can weigh a declaration on a motion to dismiss", kind: "research", reads: [], when: [/\b(?:declarations?|affidavits?|outside the (?:complaint|pleadings)|12\(d\)|motion to dismiss|summary judgment)\b/i], next: ["gaps", "cites", "strategy"],
    reply: {
      form: "answer",
      cases: [
        { citation: ALTERNATIVE_ENERGY, name: "Alternative Energy, Inc. v. St. Paul Fire & Marine Ins. Co.", at: ["F.3d", 267, 30], page: 33 },
        { citation: WATTERSON, name: "Watterson v. Page", at: ["F.2d", 987, 1], page: 3 },
      ],
      answer: {
        bottomLine: "Not usually. If the judge relies on it, the motion has to be treated as one for summary judgment.",
        why: [
          { point: "In the First Circuit a judge looks at the complaint and what it brings in with it, and little else.", source: cite(ALTERNATIVE_ENERGY, "Ordinarily, a court may not consider any documents that are outside of the complaint, or not expressly incorporated therein, unless the motion is converted into one for summary judgment.") },
          { point: "The exceptions are narrow, and a statement written for the motion fits none of them.", source: cite(WATTERSON, "courts have made narrow exceptions for documents the authenticity of which are not disputed by the parties; for official public records; for documents central to plaintiffs’ claim; or for documents sufficiently referred to in the complaint.") },
          { point: "Rule 12(d) of the federal rules says the same: what’s outside the pleadings is left out, or the motion is converted and both sides bring their evidence.", source: none },
        ],
        missing: [
          { flag: "The judge can also ignore the declaration and rule on the complaint alone. Ask for that first.", severity: "medium", source: none },
          { flag: "If the motion is converted, ask for time to depose the witness before you answer it.", severity: "medium", source: none },
        ],
        nextStep: "Give the opposition a short section that asks the Court to leave the declaration out.",
        notInRecord: false,
      },
    },
  },
  {
    id: "strategy", ask: "Build a strategy for Bellhaven v. Coastline Freight from the supply agreement and the opposition brief", kind: "strategy", reads: ["supply", "opposition"], when: [], next: ["cap", "interrogatories", "outline"],
    reply: answer(
      "Lead with the warranty, keep the cap out of reach, and find out early when the salt got in.",
      [
        ["The warranty promises no corrosion for twenty-four months, whoever was careless.", q("all fittings will be free from corrosion and defects in material for twenty-four months after delivery")],
        ["The cap makes an exception for that warranty. Any other claim is worth less.", q("Except for breach of Section 3, neither party’s liability will exceed the amounts paid")],
        ["The brief already asks for leave to amend, so there’s room to add facts about the warranty.", q("If the Court finds any part of the complaint wanting, Bellhaven asks for leave to amend.")],
      ],
      [
        ["When the salt got in decides the case. Ask for storage logs and photos before anything else.", "high", none],
        ["Bellhaven had ten business days to inspect each delivery. Be ready to say when it looked and what it found.", "medium", q("Buyer has ten business days after each delivery to inspect the goods and reject any that do not conform.")],
        ["The agreement doesn’t say whether lost profits count.", "medium", none],
      ],
      "Send for the storage logs first. They decide whether to settle early or push on.",
    ),
  },

  // ─────────────────────────────────────────────────────────────────────────── Elena Vasquez, Noor Hassan, Marisol Dean
  review(
    { id: "halden", ask: "What’s wrong with the Halden separation agreement?", reads: ["separation"], when: [/\b(?:wrong|bad|sign|fair|offer|problems?|enough|release|severance|non-?compet\w*|work for)\b/i], next: ["emailelena", "replyreview"] },
    answer(
      "Elena shouldn’t sign it as written. It gives up too much for $18,500.",
      [
        ["The release covers claims that haven’t happened yet.", q("known or unknown, including claims Employee may bring in the future")],
        ["It would shut Elena out of the food industry across New England for two years.", q("For twenty-four months, Employee will not work for any business in the food industry in New England.")],
        ["The confidentiality clause has no exceptions, not even for a lawyer or a government agency.", q("with anyone for any reason")],
      ],
      [
        ["The offer runs out after seven days. Ask for more time in writing now.", "high", q("Employee has seven days to sign.")],
        ["If Elena is forty or older, a release of age claims needs at least twenty-one days to consider and seven to take it back.", "medium", none],
        ["Payment waits until the laptop and phone are back. Save anything on them about the job first.", "medium", q("Employee will return her laptop, keys and phone before any payment is made.")],
      ],
      "Answer with a counteroffer: more money, a release that stops on the day it’s signed, and no ban on working.",
    ),
  ),
  review(
    { id: "replyreview", ask: "Review the reply letter to Halden Foods", reads: ["haldenreply"], next: ["halden", "emailelena"] },
    answer(
      "Firm and clear. Tighten two things before it goes out.",
      [
        ["It names a number and says what it stands for: six months of salary.", q("Pays six months of salary, $41,000, in place of $18,500")],
        ["It stops the release on the day it’s signed, which is the term that matters most.", q("Limits the release to claims through the date she signs")],
        ["It tells Halden to keep its records.", q("keep every record about her leave request and the decision to end her job")],
      ],
      [
        ["It hints at a claim without naming one. Decide whether to say it outright.", "medium", q("The timing speaks for itself.")],
        ["It says nothing about confidentiality. If the agreement has that clause, ask for exceptions now.", "medium", none],
        ["It isn’t marked as a settlement letter. Add that line if you don’t want it quoted back.", "low", none],
      ],
      "Confirm the $41,000 with Elena in writing before this leaves the office.",
    ),
  ),
  review(
    { id: "planreview", ask: "What’s still open in the parenting plan?", reads: ["parentplan"], when: [/\b(?:open|settled?|left|agreed?|holidays?|december|summers?|weekends?)\b/i], next: ["emailnoor"] },
    answer(
      "Summers and December. The school weeks are settled, but every weekend goes to Adil.",
      [
        ["Summer is still two proposals.", q("Noor proposes alternating two-week blocks. Adil proposes one month each.")],
        ["December has no rule at all.", q("The December holidays are still to be agreed")],
        ["Weekends fall to Adil every week of the school year. Noor may want some of them back.", q("The children live with Noor from Sunday evening to Thursday morning, and with Adil from Thursday after school to Sunday evening.")],
      ],
      [
        ["Nothing says who picks the children up, or where.", "medium", none],
        ["There’s no plan for calls while the children are with the other parent.", "low", none],
      ],
      "Settle December first. It comes back every year.",
    ),
  ),
  review(
    { id: "depositreview", ask: "Review the deposit letter to Alder Property Group", reads: ["depositletter"], next: ["emailmarisol"] },
    answer(
      "Clear and polite. It would be stronger with Maine’s deposit law behind it.",
      [
        ["It says what’s owed, to the dollar.", q("You hold her deposit of $3,200.")],
        ["It puts the missing list on the record.", q("She has received neither the deposit nor a written list of deductions.")],
        ["It gives a deadline.", q("Please return the full amount within fourteen days.")],
      ],
      [
        ["It names no law. In Maine a landlord who wrongly keeps a deposit can owe twice the amount, once the tenant has given seven days’ notice of a suit. Say that this letter is that notice.", "high", none],
        ["It doesn’t say how Marisol should be paid: a check, and to which address.", "low", none],
      ],
      "Add the notice of suit, then check the current law before it goes out. Spector doesn’t check statutes yet.",
    ),
  ),

  // ─────────────────────────────────────────────────────────────────────────── The two leases
  review(
    { id: "lease", ask: "Review the Pier 4 lease for risks", reads: ["pier4lease"], when: [/\b(?:sign|rent|raise|increase\w*|roof|repairs?|structure|ask for|push back)\b/i], next: ["leasereply", "leasegaps"] },
    answer(
      "Don’t sign this draft yet. Rent can rise without a limit, and Bellhaven pays for the roof.",
      [
        ["The landlord can raise the rent every January by whatever it likes.", q("Landlord may increase the rent each January by any amount it considers reasonable.")],
        ["Bellhaven would pay for structural repairs, which usually fall to the building’s owner.", q("Tenant is responsible for all repairs, including the roof, the foundation and the building’s structure.")],
        ["One late payment could end the lease in under a week.", q("Landlord may end this lease after giving Tenant five days’ written notice.")],
      ],
      [
        ["The lease renews for five more years by itself. Bellhaven has to say no about six months before it ends.", "high", q("unless Tenant gives written notice at least one hundred eighty days before it ends")],
        ["The landlord can walk in at any time, with customer stock on the floor.", "medium", q("Landlord may enter the premises at any time without notice.")],
        ["The lease can’t move with the business if Bellhaven sells part of it.", "low", q("Tenant may not assign this lease or sublet any part of the premises.")],
      ],
      "Ask for a cap on increases and for the landlord to keep the structure. Those two decide whether this is safe to sign.",
    ),
  ),
  says(
    { id: "leasegaps", ask: "Does the lease letter to Harbor Point cover every risk in the Pier 4 lease?", reads: ["pier4letter", "pier4lease"], when: [/\b(?:every|each|all|covers?|misses?|missing|leaves?|gaps?|risks?|enough)\b/i], next: ["leasereply", "lease"] },
    answer(
      "No. It fixes four and leaves two: the five-day default notice, and the ban on assigning the lease.",
      [
        ["The letter asks for a limit on rent, which the draft doesn’t have.", q("A three percent cap on yearly rent increases")],
        ["It hands the roof, foundation and structure back to the landlord.", q("Landlord responsible for the roof, foundation and structure")],
        ["It halves the notice Bellhaven has to give to leave.", q("Ninety days’ notice to end the lease, in place of one hundred eighty")],
      ],
      [
        ["One missed payment can still end the lease in five days. The letter doesn’t mention it.", "high", q("Landlord may end this lease after giving Tenant five days’ written notice.")],
        ["Bellhaven still couldn’t move the lease with a sale of the business.", "medium", q("Tenant may not assign this lease or sublet any part of the premises.")],
      ],
      "Send a short follow-up with the two missing points before the landlord answers the first four.",
    ),
  ),
  review(
    { id: "letterreview", ask: "Review the lease letter to Harbor Point", reads: ["pier4letter"], next: ["leasegaps", "lease"] },
    answer(
      "Short and friendly, with four clear asks. It gives no date to answer by.",
      [
        ["Each ask is specific enough to say yes to.", q("A three percent cap on yearly rent increases")],
        ["The biggest cost comes first after rent: the building itself.", q("Landlord responsible for the roof, foundation and structure")],
      ],
      [
        ["Nothing says when Bellhaven needs an answer.", "medium", q("We’d be glad to talk this week.")],
        ["It says Bellhaven is ready to sign, which gives away some of its leverage.", "medium", q("is ready to sign once these points are settled")],
      ],
      "Add a date to answer by, and one line on why each change is fair.",
    ),
  ),
  review(
    { id: "wharfreview", ask: "What matters most in the Wharf Street lease comments?", reads: ["wharfcomments"], next: ["emailowen"] },
    answer(
      "The build-out money, the personal guarantee, and a promise not to rent to another café next door.",
      [
        ["The landlord’s offer covers less than half of the work.", q("The landlord offers $25,000. Your contractor’s estimate is $61,000.")],
        ["Owen would owe ten years of rent personally.", q("The draft makes you personally responsible for ten years of rent.")],
        ["A competitor could open next door.", q("Nothing stops the landlord from renting next door to another café.")],
      ],
      [
        ["The hood vent could hold up the opening: the landlord has no deadline to approve it.", "high", q("The hood vent needs the landlord’s approval, with no deadline for an answer")],
        ["Outdoor seating was in the listing and isn’t in the lease.", "medium", q("Outdoor seating isn’t mentioned, though it was in the listing")],
      ],
      "Ask for the $45,000 and the vent deadline together. Both decide when the café can open.",
    ),
  ),

  // ─────────────────────────────────────────────────────────────────────────── Northgate, Tidewater, Quayside
  review(
    { id: "consent", ask: "Which contracts need consent in the diligence memo?", reads: ["consentmemo"], when: [/\b(?:consents?|contracts?|which|need\w*|gatewise|harbor bank|loan)\b/i], next: ["emailtess", "closing", "requests"] },
    answer(
      "Two of the 31: the Harbor Bank loan and the Gatewise software.",
      [
        ["Selling the company puts the bank loan in default.", q("Section 9 makes any change of ownership a default.")],
        ["Gatewise can say no, and its software opens the gates at all four sites.", q("Gatewise can refuse, and its system runs the gates at all four sites.")],
      ],
      [
        ["Replacing Gatewise takes about six weeks, so an answer is needed well before closing.", "high", q("a new system takes about six weeks to install")],
        ["Three other contracts ask for notice after closing.", "low", q("Three of them ask for notice after closing")],
      ],
      "Ask Gatewise now, and get a payoff letter from Harbor Bank in case it won’t agree.",
    ),
  ),
  review(
    { id: "requests", ask: "What’s missing from the diligence request list?", reads: ["diligencelist"], next: ["consent", "closing"] },
    answer(
      "The forms customers sign, and insurance. The rest is a solid list for a deal this size.",
      [
        ["It asks for every contract over a set amount, which keeps the pile manageable.", q("Every contract worth more than $25,000 a year")],
        ["It asks about consent, the thing that most often delays a closing.", q("Any contract that needs consent before it moves to a new owner")],
        ["It asks for liens, so no loan comes as a surprise.", q("Loan agreements and any liens")],
      ],
      [
        ["The rental agreement customers sign isn’t on the list. For a storage business that’s where the income comes from.", "high", none],
        ["Insurance policies and past claims on them aren’t on it either.", "medium", none],
        ["There’s no date to answer by.", "medium", none],
      ],
      "Add those two, number the requests, and put a due date at the top.",
    ),
  ),
  review(
    { id: "closing", ask: "What has to happen first on the closing checklist?", reads: ["closingchecklist"], when: [/\b(?:first|before|happen|next|left)\b/i], next: ["consent", "requests"] },
    answer(
      "Four things: the bank’s payoff letter, Gatewise’s consent, title insurance, and the seller’s approvals.",
      [
        ["The payoff letter sets what comes out of the price.", q("Wire of the purchase price, less the bank payoff")],
        ["Gatewise’s consent is someone else’s decision, so it can hold up the rest.", q("Gatewise consent")],
        ["Title insurance is needed for each site.", q("Title insurance for all four sites")],
      ],
      [
        ["Only the seller’s approvals are listed. The buyer needs its own.", "medium", q("Board and shareholder approval from the seller")],
        ["Nobody’s name is beside any item.", "medium", none],
        ["Three contracts need a notice afterward. Draft them now and send them the next day.", "low", q("Notice to three contract parties")],
      ],
      "Put a person and a date beside each line.",
    ),
  ),
  says(
    { id: "fathom", ask: "What does Fathom get to approve in the term sheet?", reads: ["termsheet"], when: [/\b(?:approv\w*|control|veto|block|board|seats?|consent)\b/i], next: ["terms", "emailkai", "board"] },
    answer(
      "Three things: a sale of the company, debt over $500,000, and shares that rank ahead of Series A.",
      [
        ["The summary lists them together.", q("Fathom’s approval is needed to sell the company, take on more than $500,000 in debt, or issue senior shares.")],
        ["Fathom also fills one of five board seats.", q("Fathom fills one, and one is independent.")],
      ],
      [["The independent seat is the swing vote if founders and investors split. Nothing here says who picks that person.", "medium", none]],
      "Agree on how the independent director is chosen before the long documents are signed.",
    ),
  ),
  review(
    { id: "terms", ask: "What should Kai know about the term sheet?", reads: ["termsheet"], when: [/\b(?:prices?|valuation|valued?|worth|vest\w*|dilut\w*|own(?:ership)?|founders?|sold)\b/i], next: ["fathom", "emailkai", "board"] },
    answer(
      "The money is fair to founders. Vesting is the term to reopen.",
      [
        ["The price is $2.50 a share, on a value of $16 million before the new money.", q("Fathom leads a $4 million round at $2.50 per share.")],
        ["In a sale, investors get their money back first and share in the rest only if they convert.", q("After that they share with everyone else only if they convert to common stock.")],
        ["Fathom can stop a sale, a large loan or senior shares.", q("Fathom’s approval is needed to sell the company, take on more than $500,000 in debt, or issue senior shares.")],
      ],
      [
        ["Founders would start vesting again. The summary suggests credit for the two years already worked.", "high", q("The term sheet asks founders to vest their shares again over four years.")],
        ["The new investors would own about a fifth of the company: $4 million of $20 million.", "low", none],
      ],
      "Ask for the vesting credit now, while the rest is still being drafted.",
    ),
  ),
  review(
    { id: "board", ask: "Review the board consent for Series A", reads: ["boardconsent"], next: ["terms", "fathom"] },
    answer(
      "It approves a $4 million round. The stockholders still have to approve the new certificate.",
      [
        ["1,600,000 shares at $2.50 comes to $4,000,000.", q("the company may sell up to 1,600,000 shares of Series A preferred stock at $2.50 per share")],
        ["Series A shares don’t exist until the stockholders approve the certificate and it’s filed.", q("will be sent to the stockholders for their approval")],
        ["It adds 400,000 shares to the stock plan.", q("400,000 shares of common stock are added to the company’s stock plan")],
      ],
      [
        ["It approves the sale, but not the documents by name. Investors’ lawyers usually ask for that.", "high", none],
        ["It doesn’t set aside the common stock that Series A converts into.", "medium", none],
        ["Unanimous means every director signs. One missing signature and nothing is approved.", "medium", q("adopt these resolutions by unanimous written consent")],
      ],
      "Add a resolution that names each financing document, then send it to all the directors.",
    ),
  ),
  review(
    { id: "nda", ask: "Is the Quayside NDA fair to Tidewater?", reads: ["quaysidenda"], when: [/\b(?:fair|sign|one-?sided|protect\w*|penalt\w*|breach\w*|how long)\b/i], next: ["fathom", "terms"] },
    answer(
      "No. It protects only Quayside, and each breach would cost Tidewater €100,000.",
      [
        ["Only what Quayside marks is confidential. Whatever Tidewater shares gets no protection.", q("Confidential information means information that Quayside marks as confidential.")],
        ["The penalty is fixed, however small the breach.", q("Tidewater will pay Quayside €100,000 for each breach.")],
        ["Ten years is long for product information.", q("These duties last for ten years after this agreement ends.")],
      ],
      [["Any dispute would be heard in Hamburg, under German law.", "medium", q("The courts of Hamburg have exclusive jurisdiction.")]],
      "Send back a mutual NDA: both sides protected, three years, and no fixed penalty.",
    ),
  ),

  // ─────────────────────────────────────────────────────────────────────────── The Greer estate, Cobalt Street, Northfield
  review(
    { id: "will", ask: "Who gets what under the will of Walter Greer?", reads: ["greerwill"], when: [/\b(?:who|gets?|inherits?|gifts?|leaves?|boat|library|house)\b/i], next: ["inventory", "emailhelen"] },
    answer(
      "The boat goes to Anders Holm and $10,000 to the library. Helen and Peter split the rest.",
      [
        ["Helen runs the estate, and Peter steps in if Helen can’t.", q("I name my sister, Helen Greer, as my personal representative.")],
        ["The boat is a separate gift, so it isn’t part of the split.", q("I give my boat, the Marigold, to my friend Anders Holm.")],
        ["Everything else is shared equally.", q("I give everything else to my sister Helen and my brother Peter in equal shares.")],
      ],
      [
        ["This copy has no date, signature or witnesses. Look at the original.", "high", none],
        ["It doesn’t say what happens to a share if Helen or Peter died first.", "medium", none],
        ["Helen can sell the house without a judge’s permission.", "low", q("without asking a court first")],
      ],
      "Write to Anders Holm and the Yarmouth Public Library to say they’re named.",
    ),
  ),
  review(
    { id: "inventory", ask: "Does the estate inventory add up?", reads: ["inventory"], when: [/\b(?:add\w* up|total\w*|sum|missing|worth|values?|boat|accounts?)\b/i], next: ["emailhelen", "will"] },
    answer(
      "Yes. The seven items come to $719,725, the same as the total on the form.",
      [
        ["The house is about two thirds of it.", q("House at 3 Orchard Lane, Yarmouth: $486,000, by appraisal")],
        ["The largest account is the brokerage one.", q("Brokerage account: $118,340")],
      ],
      [
        ["The boat’s value has no letter behind it yet.", "high", q("The appraiser’s letter for the boat hasn’t arrived.")],
        ["It doesn’t say what day the values are from. Courts usually want the date of death.", "medium", none],
        ["The total is before debts. Leave that line in.", "low", q("before debts and expenses")],
      ],
      "Ask for the boat’s letter this week, and write the date of the values at the top.",
    ),
  ),
  review(
    { id: "mark", ask: "What has to happen before we file, from the trademark intake notes?", reads: ["markmemo"], when: [/\b(?:before|file|filing|first|happen|need\w*|logo|freelancer|fees?|cost)\b/i], next: ["emailremy"] },
    answer(
      "The logo first. A freelancer drew it, and nothing here says the studio owns it.",
      [
        ["Until it’s signed over, the artwork may still belong to the freelancer.", q("The logo was drawn by a freelancer who no longer works with them")],
        ["Four years of use helps, if there are dated samples to show it.", q("First used in business four years ago")],
        ["Search before spending the filing fees.", q("Search for similar names in design and advertising")],
      ],
      [
        ["Cobalt Street sounds like a place. If the studio is on it, the trademark office may say the name only describes where it is.", "high", none],
        ["The fee covers both applications. The government’s fees are on top.", "low", q("Flat fee of $1,800 for both applications, plus government filing fees.")],
      ],
      "Get the freelancer’s signature on a transfer before anything is filed.",
    ),
  ),
  review(
    { id: "bylaws", ask: "Summarize the Northfield Bakery bylaws", reads: ["bylaws"], when: [/\b(?:vot\w*|join|members?|directors?|quorum|surplus|leave)\b/i], next: ["emailines"] },
    answer(
      "One member, one vote. People join after six months of work for $500, and elect five directors.",
      [
        ["Membership is open to anyone who has worked there long enough.", q("Any person who has worked at the bakery for six months may become a member by paying one membership share of $500.")],
        ["Money doesn’t buy more say.", q("Each member has one vote, whatever they have invested.")],
        ["Workers keep a majority of the board.", q("At least three must work at the bakery.")],
      ],
      [
        ["Nothing says how a member leaves, or whether the $500 comes back.", "high", none],
        ["There’s no rule for changing the bylaws.", "high", none],
        ["A third of the members can decide for everyone.", "low", q("One third of the members makes a quorum.")],
      ],
      "Bring the first two to the next members’ meeting.",
    ),
  ),
];
