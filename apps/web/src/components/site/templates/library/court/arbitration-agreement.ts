export default String.raw`
slug: arbitration-agreement
title: Agreement to *arbitrate* a dispute
name: Agreement to arbitrate
also: submission agreement, arbitration contract, private judge agreement, binding arbitration agreement, high low arbitration
use: Two sides with a dispute they already have agree on a private judge, the rules, and that the decision is final.
kind: contract
area: litigation
when: You've got a dispute today, and you'd both like it decided privately and soon.
not: You want help reaching a deal. Use the [mediation-agreement].
not: You're writing a contract and thinking ahead. Many contracts here have an arbitration choice in their disputes section.
sign: Both sides, and the arbitrator. Talk to a lawyer first: **you're giving up a judge, a jury and almost any appeal**.
state: Sexual harassment and assault | the person bringing the claim can't be held to an agreement to arbitrate that was signed before the dispute.
state: Consumers and workers | many states add rules about fees, notice and who picks the arbitrator.
law: Agreements to arbitrate are binding | 9 U.S.C. § 2 | https://www.law.cornell.edu/uscode/text/9/2
law: Turning a decision into a judgment, within a year | 9 U.S.C. § 9 | https://www.law.cornell.edu/uscode/text/9/9
law: The few reasons a court will undo one | 9 U.S.C. § 10 | https://www.law.cornell.edu/uscode/text/9/10
law: Harassment and assault claims | 9 U.S.C. § 402 | https://www.law.cornell.edu/uscode/text/9/402
q: What's a high-low? | You agree in private on a floor and a ceiling. Whatever the arbitrator decides, the payment stays between them. It takes the fear out for both sides.
q: Is it cheaper than court? | Often, because it's shorter. But you pay the judge. Keep it to one arbitrator, one day and few documents.
with: mediation-agreement, settlement-agreement, tolling-agreement
---
@ The two sides
one: Side bringing the claim | Harborline Foods, Inc.
two: Side answering it | Coldstream Logistics, LLC
date: Date | 2027-08-02 | date
@ The dispute
about: What will be decided | who is responsible for the fish that spoiled in July 2026, and how much is owed for it | long
@ The arbitrator
arb: Arbitrator | the Hon. Judith Amsel, retired
rate: The arbitrator's fee | $650 an hour, estimated at $9,000 in all
split? Who pays the arbitrator | *half: Both sides, equally | lose: Whoever loses
@ The hearing
place: Where | 48 Court Street, Brooklyn, New York, or by video
hear: Hearing date | 2027-10-05 | date
length: Days of hearing | 1 | number
docs: Days before the hearing to exchange documents | 30 | number
@ The decision
why? The decision | short: Just the result | *reasons: With written reasons
award: Days to decide after the hearing | 30 | number
band? Have you agreed on limits? | *no: No | yes: Yes, a floor and a ceiling
low: Floor | 25000 | money
high: Ceiling | 150000 | money
---
# Agreement to arbitrate
On {date}, **{one}** (the **"Claimant"**) and **{two}** (the **"Respondent"**) agree to have their dispute decided in private by an arbitrator, instead of a court.
**Each side is giving up its right to have a judge or a jury decide this dispute, and nearly all of its right to appeal.** Each has had time to ask a lawyer about it.
## What will be decided {#dispute}
a) The arbitrator decides {about}, and any question about whether this agreement covers something.
b) Nothing else between the parties is decided here. If a lawsuit about this is open, they'll ask the court to pause it.
> Describe the dispute tightly. The arbitrator's power comes only from this paragraph.
## The arbitrator {#arbitrator}
a) The arbitrator is **{arb}**. If that person can't serve, the parties pick another together, or ask a court to.
b) The arbitrator tells both sides, before starting, about anything that could look like a reason to favor one of them.
c) The fee is {rate}. {split=half:The two sides pay it equally, half in advance.}{split=lose:The two sides advance it equally, and the losing side pays it back.} Each side pays its own lawyers, unless the law behind a claim says otherwise.
d) Nobody talks to the arbitrator about the case without the other side there.
## Before the hearing {#before}
a) At least {docs} days before the hearing, the sides exchange a two-page summary, the documents they'll use, the names of their witnesses, and whatever documents the other side reasonably asks for.
b) Each side can question one witness under oath beforehand, for up to three hours.
c) The arbitrator settles disagreements about this by phone, quickly.
## The hearing {#hearing}
a) It's on {hear}, for up to {length} day(s), at {place}.
b) Witnesses testify under oath, and each side can question the other's. The rules of evidence are a guide, not a law. Privileges still count.
c) If one side doesn't come after fair notice, the arbitrator can decide on what the other side proves.
## The decision {#award}
a) The arbitrator decides within {award} days after the hearing, in writing, {why=short:stating only the result}{why=reasons:with short reasons}, and applies the law a court would apply.
b) **It's final and binding.** Any court with jurisdiction can enter judgment on it.
[band=yes] c) **Floor and ceiling.** The Respondent will pay at least {low} and no more than {high}, whatever the decision says. The parties won't tell the arbitrator about this.
[band=yes] > Keep the numbers from the arbitrator, or the decision will drift toward the middle of them.
## Private {#private}
The hearing, what's said and shown there, and the decision stay private, except as needed to enforce or challenge the decision, or as the law requires.
## The law {#fair}
The Federal Arbitration Act applies to this agreement. The time between today and the decision doesn't count toward any deadline for bringing a claim.
+law New York | the state and federal courts in Kings County, New York
+general
+sign claimant | {one} | by
+sign respondent | {two} | by
### The arbitrator
I accept this appointment on these terms, and I've told both sides about any connection I have to them.
+sign arbitrator | {arb}
`;
