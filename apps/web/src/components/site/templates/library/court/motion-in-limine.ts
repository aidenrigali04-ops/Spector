export default String.raw`
slug: motion-in-limine
title: Motion to *keep evidence out*
name: Motion in limine
also: motion in limine, exclude evidence, pretrial evidence motion, rule 403 motion, exclude settlement negotiations, exclude prior bad acts
use: Asks the judge before trial to stop the jury from hearing something it shouldn't.
kind: court
area: litigation
when: Trial is near, and something unfair would do its damage the moment the jury hears it.
not: You want to end the case. Use the [motion-for-summary-judgment].
sign: Your lawyer, or you if you have none. File it by the date in the final pretrial order.
state: Many judges | limit how many you can file, or want them all in one paper. Talk with the other side first, since half of them get agreed.
law: More unfair than useful | Fed. R. Evid. 403 | https://www.law.cornell.edu/rules/fre/rule_403
law: Settlement talks | Fed. R. Evid. 408 | https://www.law.cornell.edu/rules/fre/rule_408
law: Insurance | Fed. R. Evid. 411 | https://www.law.cornell.edu/rules/fre/rule_411
law: Other bad acts | Fed. R. Evid. 404(b) | https://www.law.cornell.edu/rules/fre/rule_404
law: The judge's power to rule early | Luce v. United States, 469 U.S. 38 (1984) | https://www.law.cornell.edu/supremecourt/text/469/38
q: If I win, do I still have to object at trial? | A clear ruling keeps your point alive for appeal. But if the other side breaks it, stand up and say so.
q: Can the ruling change? | Yes. The judge can change it when the evidence looks different at trial.
with: motion-for-summary-judgment, proposed-order, offer-of-judgment
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The motion
who? Who's asking | p: The plaintiff | *d: The defendant
what? What should stay out | *talks: Settlement talks | cover: Insurance | past: Other bad acts | other: Something else
item: Describe it exactly | the defendant's email of August 9, 2026, offering $40,000 "to put this behind us", and any mention of it | long
their: Why the other side wants it in | they say that it shows the defendant knew it was at fault | long
harm: What it would do to the jury | jurors would take an offer made to avoid a lawsuit as a confession | long
rule: Another rule you rely on, and why it applies | Rule 602: the witness wasn't there and is only repeating what others said | long
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Motion to exclude evidence of {what=talks:settlement talks}{what=cover:insurance}{what=past:other acts}{what=other:certain matters}
{who=p:{plaintiff}, the plaintiff,}{who=d:{defendant}, the defendant,} asks the court to rule before trial that nobody may mention, or offer as evidence, {item}.
### Why now
The court can decide this before trial as part of managing it. __Luce v. United States__, 469 U.S. 38, 41 n.4 (1984). An objection after the jury has heard it comes too late: telling people to forget something makes them remember it.
### Why it should stay out
[what=talks] 1) **It's a settlement offer.** Rule 408 keeps out an offer to settle, and what's said while settling, when it's used to prove or disprove a disputed claim or its amount. That's how the other side wants to use it: {their}.
[what=talks] 2) No exception fits. It isn't offered to show bias, to answer a claim of undue delay, or to prove an effort to block a criminal investigation.
[what=cover] 1) **It's about insurance.** Rule 411 keeps out evidence that someone was or wasn't insured to prove that they acted wrongly. The other side says: {their}.
[what=cover] 2) No exception fits. Nobody disputes who owned or controlled anything, and no witness works for the insurer.
[what=past] 1) **It's about character.** Rule 404(b) keeps out another act that's offered to show that someone did it again. That's what this is: {their}.
[what=past] 2) It doesn't prove motive, plan, knowledge or anything else the rule allows, and the other side hasn't said how it would.
[what=other] 1) **{rule}.** The other side says: {their}.
3) **Even if it had some use, it would do more harm.** Rule 403 lets the court keep out evidence when the danger of unfair prejudice, confusion or wasted time substantially outweighs what it proves. Here, {harm}. And there are fairer ways to prove the same point.
> Name the fairer way. Judges exclude things more easily when the other side isn't left with nothing.
### What we ask for
An order that:
- nobody mentions this in questions, answers, opening or closing, or in front of the jury at all
- each lawyer tells their witnesses about the order before they testify
- anyone who thinks that something at trial has made it fair game asks the judge first, away from the jury
### We asked first
We talked with the other side before filing this. It doesn't agree.
Dated: ______________
+counsel
+served
`;
