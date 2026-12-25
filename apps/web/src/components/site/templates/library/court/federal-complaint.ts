export default String.raw`
slug: federal-complaint
title: *Complaint* for federal court
name: Federal complaint
also: civil complaint, federal lawsuit form, breach of contract complaint, FLSA complaint, copyright complaint, how to file a lawsuit
use: Starts a civil case in federal court: who, why this court, what happened, which law, and what you want.
kind: court
area: litigation
when: You have a claim under federal law, or one worth more than $75,000 against someone from another state.
not: Your claim is small. State small claims court is faster and cheaper: use the [small-claims-statement].
not: A deadline to sue is close and you're still talking. Ask for a [tolling-agreement].
sign: Your lawyer, or you if you have none. File it with a civil cover sheet, a summons for each defendant and the fee.
state: The filing fee | is $350, plus an administrative fee set by the courts. Ask the clerk for the total. If you can't pay, ask the court to waive it.
state: A company that files | also has to say who owns 10 percent or more of it. In a case between citizens of different states, everyone lists their citizenship.
state: Some judges | want you to say whether AI helped write it, and that a person checked every citation. Read the judge's own rules first.
law: What a complaint has to contain | Fed. R. Civ. P. 8(a) | https://www.law.cornell.edu/rules/frcp/rule_8
law: What your signature promises | Fed. R. Civ. P. 11(b) | https://www.law.cornell.edu/rules/frcp/rule_11
law: Cases between citizens of different states | 28 U.S.C. § 1332 | https://www.law.cornell.edu/uscode/text/28/1332
law: Which district to file in | 28 U.S.C. § 1391 | https://www.law.cornell.edu/uscode/text/28/1391
law: Enough facts to be believable | Bell Atlantic Corp. v. Twombly, 550 U.S. 544 (2007) | https://www.law.cornell.edu/supct/html/05-1126.ZS.html
q: How much detail does it need? | Enough facts to make the claim believable, not just possible. "They broke the contract" isn't enough. Say which promise, when it was broken, and what that cost.
q: How long do I have to serve it? | 90 days after you file, under Rule 4(m). You can't hand it over yourself: any adult who isn't in the case can.
q: Can I fix it later? | Once without asking, if you're quick: within 21 days after you serve it, or after the other side's answer or motion. After that you need their consent or the judge's.
with: answer, jury-demand, motion-to-dismiss, litigation-hold
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | ____________ | text | The clerk fills this in
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The two sides
p_who: Who the plaintiff is | a New York corporation with its main office at 210 Water Street, New York, New York | long
d_who: Who the defendant is | a limited liability company whose only member, Martin Webb, is a citizen of New Jersey | long
@ Why this court
why? Why federal court | *diverse: Different states, and over $75,000 | federal: It's about a federal law
venue: Why this district | the contract was to be carried out here, and the ruined goods were delivered here | long
@ What happened
facts: The facts in order | Harborline sells frozen fish to restaurants in New York City.\nOn March 2, 2026, the parties signed a one-year contract. Coldstream agreed to store Harborline's fish at zero degrees Fahrenheit or colder.\nOn July 18, 2026, Coldstream's freezer failed. Its own log shows 41 degrees for eleven hours.\nColdstream didn't tell Harborline. It delivered the fish on July 20 as if nothing had happened.\nThe City's health department ordered Harborline to destroy all of it.\nHarborline wrote to Coldstream on August 1 and asked to be paid. Coldstream refused. | lines
@ The claim
claim? The claim | *contract: Breach of contract | wages: Unpaid wages | copy: Copyright infringement | other: Another claim
deal: The contract, and what you did under it | the storage contract of March 2, 2026, and paid every bill on time | long
broke: The promise they broke, and how | let the goods reach 41 degrees, although section 4 promised zero or colder | long
job: The job, and when you did it | a warehouse picker for the defendant from January 2025 to August 2026 | long
owed: Hours and pay you weren't paid for | about 12 hours a week over 40, paid at the ordinary rate of $21 instead of $31.50 | long
work: The work, and its registration number and date | the photographs called "Harbor at Dawn", no. VA 2-555-010, registered on May 4, 2026 | long
copied: How it was copied | used three of the photographs in a national advertising campaign without asking | long
statute: Another claim: what it's called and the law it's under | Trademark infringement, 15 U.S.C. § 1114
elements: Another claim: what you must prove, with the facts | The plaintiff owns a registered mark. The defendant used a confusingly similar one to sell the same goods, and customers were confused. | long
harm: What it cost you | 186400 | money
@ What you want
want: Anything else you're asking for | Interest from July 20, 2026\nThe costs of this case | lines
jury? Do you want a jury? | *yes: Yes | no: No
@ Who signs
client: Who they're signing for | the plaintiff
---
+caption Complaint{jury=yes: and jury demand}
{plaintiff}, the plaintiff, says:
### The parties
1) {plaintiff} is {p_who}.
2) {defendant} is {d_who}.
> For a person, say which state they're a citizen of, not only where they live. For an LLC, name every member and their citizenship. Cases get thrown out over this.
### Why this court can hear the case
[why=diverse] 3) This court has jurisdiction under 28 U.S.C. § 1332(a). The parties are citizens of different states, and more than $75,000 is at stake, not counting interest and costs.
[why=federal] 3) This court has jurisdiction under 28 U.S.C. § 1331, because the case is about federal law. If there's also a claim under state law, the court can hear it under 28 U.S.C. § 1367, because it's part of the same dispute.
4) This is the right district under 28 U.S.C. § 1391(b), because {venue}.
5) The court has power over {defendant} because it does business in this state and the case comes out of that business.
### What happened
6) {facts}
> Short sentences, one fact in each, in the order they happened, with dates. The other side has to answer every one, so make each hard to deny.
### Claim 1: {claim=contract:Breach of contract}{claim=wages:Unpaid wages, under the Fair Labor Standards Act, 29 U.S.C. § 201 and following}{claim=copy:Copyright infringement, 17 U.S.C. § 501}{claim=other:{statute}}
7) Everything above is part of this claim.
[claim=contract] 8) The parties had a valid contract. {plaintiff} did what it promised: it signed {deal}.
[claim=contract] 9) {defendant} broke the contract. It {broke}.
[claim=contract] 10) Because of that, {plaintiff} lost at least {harm}.
[claim=wages] 8) {plaintiff} worked as {job}. The defendant was an employer covered by the Act and set the hours, the work and the pay.
[claim=wages] 9) The defendant didn't pay what 29 U.S.C. §§ 206 and 207 require: {owed}.
[claim=wages] 10) The defendant knew that, or didn't care, so the violation was willful and the claim reaches back three years.
[claim=wages] 11) {plaintiff} is owed at least {harm}, and the same amount again as liquidated damages under 29 U.S.C. § 216(b), with attorney's fees.
[claim=copy] 8) {plaintiff} created and owns {work}.
[claim=copy] 9) The defendant copied it. It {copied}.
[claim=copy] 10) {plaintiff} never gave permission, and is entitled to its losses and the defendant's profits, now at least {harm}, or to statutory damages under 17 U.S.C. § 504(c) if it chooses them.
[claim=other] 8) {elements}
[claim=other] 9) Because of that, {plaintiff} lost at least {harm}.
> {claim=contract:Attach the contract. For a claim worth more than $75,000 with someone from another state, the state's contract law still decides who's right.}{claim=wages:You can join coworkers in the same position. Each one who joins has to sign a written consent that's filed with the court.}{claim=copy:You can't sue over a U.S. work until the Copyright Office has registered it or turned it down. Registering early is also what opens the door to statutory damages and fees.}{claim=other:Find the elements first: your circuit's model jury instructions list them. Then give at least one fact for each.}
### What the plaintiff asks for
{plaintiff} asks the court to enter judgment against {defendant} for:
- {harm}, or the amount proved at trial
[claim=copy] - an order that stops the copying
- {want}
- anything else the court finds just
[jury=yes] ### Jury demand
[jury=yes] {plaintiff} demands a jury trial on everything a jury can decide.
Dated: ______________
+counsel
`;
