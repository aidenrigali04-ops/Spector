/*
 * Clauses many templates share, each put in by a "+name" line (format.ts). One place to correct them. A clause that
 * needs blanks lists them above its "---"; a template that already asks for one keeps its own wording.
 */
export const CLAUSES: Record<string, string> = {
  /** The small print every contract ends with. */
  general: String.raw`
## General terms {#general}
a) **Whole agreement.** This agreement, with anything attached to it, is everything the parties have agreed on this subject. It replaces earlier talks, drafts and promises about it.
b) **Changes.** A change counts only if it's in writing and signed by the parties it affects.
c) **Notices.** A notice under this agreement must be in writing. It can be handed over, sent by a delivery service that tracks it, or emailed, to the address given in this agreement or a newer one the party has sent. It counts from the day it arrives.
d) **Transfer.** No party may hand over its rights or duties under this agreement without the others' written consent, which they won't unreasonably refuse. A party may transfer the whole agreement to whoever takes over its business. It binds the parties' successors.
e) **If part of it fails.** If a court won't enforce part of this agreement, that part is narrowed only as far as it must be, and the rest stays in force.
f) **No waiver.** A party that lets something go once hasn't given up the right to insist on it later. Giving up a right takes a signed writing.
g) **Signing.** The parties can sign separate copies, and can sign electronically. All the signed copies together are one agreement.
> The small print that settles later arguments. Points (a) and (b) matter most: they stop "but you told me" from changing the deal.
`,

  /** Who signs a court paper: name, address, email and phone, which Rule 11(a) asks for. */
  counsel: String.raw`
@ Who signs
lawyer: Lawyer signing, or you if you have none | Amelia Ortiz
bar: Bar number | New York bar no. 5551204
firm: Firm, address, phone and email | Ortiz and Vance LLP\n48 Court Street, Suite 900, Brooklyn, NY 11201\n(555) 010-0110\namelia@ortizvance.example | lines
client: Who they're signing for | Plaintiff Harborline Foods, Inc.
---
Respectfully submitted,
+sign lawyer | {lawyer}{bar?:, {bar}}
{firm}
For {client}
`,

  /** Proof that the other side got it. */
  served: String.raw`
@ Sending it to the other side
served_on: Date it's served | 2027-03-15 | date
served_how? How it's served | *ecf: Through the court's e-filing system | email: By email, as the parties agreed | mail: By mail | hand: By hand
served_to: Who it's served on | Daniel Cho, Cho Whitfield LLP, for the defendant
---
### Certificate of service
{served_how=ecf:On {served_on}, I filed this paper through the court's electronic filing system, which sends it to every lawyer in the case, including {served_to}.}{served_how=email:On {served_on}, I sent this paper by email, as the parties agreed in writing, to {served_to}.}{served_how=mail:On {served_on}, I sent this paper by first-class mail, postage paid, to the last known address of {served_to}.}{served_how=hand:On {served_on}, I delivered this paper by hand to {served_to}.}
+sign server | {lawyer}
`,

  law: String.raw`
@ If it goes to court
law_state: State whose law applies | Delaware
courts: Courts that would hear a case | the state and federal courts in New Castle County, Delaware
---
## Law and courts {#law}
The law of {law_state} governs this agreement, without its rules about applying another state's law. Any lawsuit about this agreement must be filed in {courts}, and each party accepts that those courts can decide it.
> Pick the state where the work happens or where you'd want to be if this went wrong. Leaving it blank means arguing about where to argue.
`,

  disputes: String.raw`
@ If there's a dispute
disputes? How it gets settled | *court: Talk, then court | mediate: Talk, mediate, then court | arbitrate: Talk, mediate, then arbitrate
law_state: State whose law applies | Delaware
courts: Courts that would hear a case | the state and federal courts in New Castle County, Delaware
---
## Disputes {#disputes}
a) **Whose law.** The law of {law_state} governs this agreement, without its rules about applying another state's law.
b) **Talk first.** A party with a complaint will describe it to the other in writing. Within 20 days, someone from each side who has the authority to settle it will meet, in person or by video.
[disputes=mediate,arbitrate] c) **Then mediate.** If they don't settle it, the parties will try at least one session with a mediator they both accept, and split the mediator's fee.
[disputes=court,mediate] c) **Then court.** A dispute that's still open goes to {courts}, and each party accepts that those courts can decide it.
[disputes=arbitrate] c) **Then arbitrate.** A dispute that's still open 60 days after the first letter will be decided by one arbitrator under the American Arbitration Association's rules for that kind of dispute. The hearing will be in {law_state} or by video. The award is final, and a court may enter judgment on it. Either party may use small claims court instead when the claim fits there.
d) **What can't wait.** Any party may ask a court at any time for an order to stop harm that money couldn't fix.
> Most disputes end at the talking stage, so the agreement makes that a step.{disputes=arbitrate: Arbitration is private and usually quicker, but there's almost no appeal. It can't be forced on someone claiming sexual harassment or assault.}
`,

  /** The words a state wants printed in a contract about horses, copied from each statute. */
  "horse-warning": String.raw`
@ The warning your state wants
horse_state? State whose warning you need | colorado: Colorado | *florida: Florida | michigan: Michigan | carolina: North Carolina | rhode: Rhode Island | other: Another state
horse_words: Another state's warning, word for word | The exact words of your state's law go here. | long
---
^ **WARNING**
[horse_state=colorado] **Under Colorado Law, an equine professional is not liable for an injury to or the death of a participant in equine activities resulting from the inherent risks of equine activities, pursuant to section 13-21-119, Colorado Revised Statutes.**
[horse_state=florida] **Under Florida law, an equine activity sponsor or equine professional is not liable for an injury to, or the death of, a participant in equine activities resulting from the inherent risks of equine activities.**
[horse_state=michigan] **Under the Michigan equine activity liability act, an equine professional is not liable for an injury to or the death of a participant in an equine activity resulting from an inherent risk of the equine activity.**
[horse_state=carolina] **Under North Carolina law, an equine activity sponsor or equine professional is not liable for an injury to or the death of a participant in equine activities resulting exclusively from the inherent risks of equine activities. Chapter 99E of the North Carolina General Statutes.**
[horse_state=rhode] **Under Rhode Island Law, an equine professional, unless he or she can be shown to have failed to be in the exercise of due care, is not liable for an injury to, or the death of, a participant in equine activities resulting from the inherent risks of equine activities, pursuant to this chapter.**
[horse_state=other] **{horse_words}**
> Most states want their own sentence here, letter for letter, and on a sign by the barn. Leave it out, and you can lose the protection. A few states, California among them, have no law like this.
`,

  /** Either side may see the other's private information while the work goes on. */
  confidential: String.raw`
## Confidential information {#confidential}
a) Each party may learn things about the other that aren't public and that a reasonable person would treat as private, such as prices, plans, customer lists, designs, code and passwords. That is **"Confidential Information"**.
b) A party that receives it will use it only for this agreement, keep it as safe as its own private information (and at least reasonably safe), and show it only to people who need it for this agreement and must also keep it private.
c) This doesn't cover information that is or becomes public without a breach, that the party already had, that it got properly from someone else, or that it worked out on its own.
d) A party may disclose what a law or court order requires, after telling the other party first if it's allowed to.
e) When this agreement ends, or sooner if asked, each party will return or destroy the other's Confidential Information. These duties last three years after that, and for a trade secret as long as it stays one.
> Enough for most jobs. If secrets are the whole point of the deal, sign a separate NDA too.
`,

  /** For an individual who'll see trade secrets: the notice 18 U.S.C. 1833(b) asks for. */
  "whistleblower-notice": String.raw`
## Reporting is always allowed {#reporting}
a) Nothing in this agreement stops anyone from reporting a possible crime or a violation of law to a government agency, from taking part in an investigation, or from discussing pay or working conditions where the law protects that.
b) Under the Defend Trade Secrets Act, an individual isn't liable under any federal or state trade secret law for disclosing a trade secret in confidence to a federal, state or local government official, or to an attorney, solely to report or investigate a suspected violation of law, or for disclosing it in a document filed under seal in a lawsuit or other proceeding.
c) An individual who sues an employer for retaliation after reporting a suspected violation may disclose the trade secret to their attorney and use it in the case, if any document containing it is filed under seal and it isn't disclosed except under a court order.
> Keep this whole. Federal law asks for the notice in agreements with employees and individual contractors. Without it, the company can lose double damages and attorney's fees in a trade secret case.
`,

  independent: String.raw`
## Independent contractor {#independent}
a) {contractor} is an independent contractor, not an employee, partner or agent of {client}, and can't make promises for {client}.
b) {contractor} decides how, when and where to do the work, uses its own tools, may work for others, and may use helpers it pays and is responsible for.
c) {contractor} pays its own taxes, insurance and benefits. {client} won't withhold anything, and will report payments to the tax authorities as the law requires.
> Calling someone a contractor doesn't make them one. What counts is how much control the client has, and some states, California among them, presume the person is an employee.
`,

  force: String.raw`
## Events nobody controls {#force}
A party isn't in breach for a delay caused by something outside its reasonable control, such as a natural disaster, war, an epidemic, a government order or a wide failure of power or networks, if it tells the other party promptly and does what it reasonably can to get going again. This doesn't excuse paying money that's due. If the delay lasts more than 60 days, either party may end this agreement by written notice.
`,

  liability: String.raw`
## Limits on liability {#liability}
a) Neither party owes the other for lost profits or for losses that weren't a foreseeable result of the breach.
b) Neither party's total liability under this agreement will be more than {cap}.
c) These limits don't apply to a party's duty to pay for the work, its duty to defend and cover the other party's losses from claims by others, a breach of its confidentiality duties, fraud, or harm it caused on purpose, or where the law doesn't allow a limit.
> The cap is often what's paid in a year, or what insurance would cover. Read it from the side of whoever would be hurt more.
`,

  indemnity: String.raw`
## Claims by others {#indemnity}
a) If someone else makes a claim against one party because of what the other party did wrong under this agreement, the party that did wrong will defend the claim and pay the costs, damages and reasonable attorney's fees that come from it.
b) The party asking for this will say so promptly, let the other run the defense, and help at the other's expense. Neither may settle in a way that admits fault for the other, or costs it money, without its written consent.
> "Indemnify" in plain words: whoever caused the problem pays for it when a stranger sues.
`,
};
