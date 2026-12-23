export default String.raw`
slug: tolling-agreement
title: *Tolling* agreement
name: Tolling agreement
also: agreement to toll statute of limitations, stop the clock agreement, standstill agreement, extend time to sue
use: Stops the clock on a deadline to sue, so both sides can keep talking instead of rushing to court.
kind: contract
area: litigation
when: A deadline to sue is coming, and both sides would like to settle, or to learn more first.
not: The deadline has already passed. This can't bring a dead claim back.
sign: Everyone who might be sued and everyone who might sue. Sign it **before** the deadline.
state: Some deadlines | can't be stopped by agreement, such as those for suing the federal government. Check yours.
state: New York and others | have strict rules about how long, and when, you can agree to extend. Ask a lawyer there.
law: A deadline for claims under newer federal laws | 28 U.S.C. § 1658 | https://www.law.cornell.edu/uscode/text/28/1658
law: Talks to settle can't be used to prove the claim | Fed. R. Evid. 408 | https://www.law.cornell.edu/rules/fre/rule_408
q: Why would the side that might be sued agree? | Because the other choice is a lawsuit tomorrow. It buys quiet, and time to look at the facts.
q: What if we miss someone? | They're not covered. List the parent company, the insurer and the owners by name if a claim could reach them.
with: settlement-agreement, mediation-agreement, federal-complaint, litigation-hold
---
@ The two sides
one: Side that may sue | Harborline Foods, Inc.
two: Side that may be sued | Coldstream Logistics, LLC, and its owner, Martin Webb
date: Date | 2027-01-08 | date
@ The dispute
about: What it's about | the fish spoiled by a freezer failure at the Newark warehouse on July 18, 2026 | long
@ The clock
stop: The clock stops on | 2027-01-08 | date
until: And starts again on | 2027-07-08 | date
early? Can someone end it early? | *yes: Yes, with notice | no: No
days: Days of notice | 30 | number
---
# Tolling agreement
**{one}** (the **"Claimant"**) and **{two}** (the **"Respondent"**) disagree about {about}. On {date} they agree to stop the clock while they talk.
## The clock stops {#stop}
a) The time between **{stop}** and **{until}** (the **"Pause"**) doesn't count toward any deadline for bringing a claim about this dispute. That includes deadlines set by a statute or a contract, and defenses based on delay.
b) The Pause covers every claim the Claimant has about this dispute, and every claim the Respondent has back.
c) When the Pause ends, each clock goes on from where it stood.
> Write the dates down. "A reasonable time while we negotiate" has cost people their whole case.
## What this doesn't do {#limits}
a) It doesn't bring back a claim that was already too late on {stop}. The Respondent keeps that defense.
b) It isn't an admission by anyone, of anything. It can be shown to a court only to prove that the clock was stopped.
c) It doesn't promise that anyone will settle.
## While the clock is stopped {#pause}
a) The Claimant won't file a lawsuit or start an arbitration about this dispute.
b) Both sides keep every document, message and thing that matters to it, and turn off automatic deletion.
c) What they say to each other to settle it can't be used to prove or disprove the claim.
[early=yes] ## Ending it early {#early}
[early=yes] Either side can end the Pause early with {days} days' written notice. The clocks start again when those days are over.
## The rest {#rest}
a) It binds each side's successors, insurers and related companies, as far as each has the power to bind them.
b) Each person signing has the authority to sign for the side they sign for.
+law New York | the state and federal courts in New York County, New York
+general
+sign claimant | {one} | by
+sign respondent | {two}
`;
