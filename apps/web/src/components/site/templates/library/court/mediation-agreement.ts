export default String.raw`
slug: mediation-agreement
title: *Mediation* agreement
name: Agreement to mediate
also: agreement to mediate, mediator contract, mediation confidentiality agreement, divorce mediation agreement, mediation engagement letter
use: Sets the ground rules for a day with a mediator: what stays private, who comes, who pays, and what makes a deal.
kind: contract
area: litigation
when: You and the other side have picked a mediator and a date.
when: You're the mediator, and you want something clear for everyone to sign first.
not: You want someone to decide for you. Use the [arbitration-agreement].
sign: Everyone who'll be in the room, the mediator and the lawyers included.
state: California, Ohio, Illinois, Washington and others | protect what's said in mediation by law, each a bit differently. This adds a promise on top.
state: What isn't protected | threats, plans to commit a crime, and abuse that has to be reported.
law: Settlement talks can't be used to prove a claim | Fed. R. Evid. 408 | https://www.law.cornell.edu/rules/fre/rule_408
law: Federal courts must offer a way to settle | 28 U.S.C. § 652 | https://www.law.cornell.edu/uscode/text/28/652
q: Do we have to settle? | No. You have to come, listen, and bring someone who can say yes. Anyone can leave.
q: What's the most common mistake? | Shaking hands at six o'clock and going home. Write the main terms on one page, and sign it before anyone leaves.
with: settlement-agreement, arbitration-agreement, separation-agreement, tolling-agreement
---
@ The people
one: First side | Harborline Foods, Inc.
two: Second side | Coldstream Logistics, LLC
med: Mediator | Professor Ruth Adeyemi
about: What it's about | the fish spoiled in July 2026, and the lawsuit about it | long
@ The day
date: Date | 2027-06-22 | date
time: Time | 9:30 a.m. until it's done
how? Where | *room: In person | video: By video
place: Address | Ortiz and Vance LLP, 48 Court Street, Suite 900, Brooklyn, New York | long
brief: Days before that each side sends a summary | 7 | number
@ Money
fee: The mediator's fee | $5,200 for the day, and $520 for each hour after 6 p.m.
split? Who pays | *half: Both sides, equally | one: The first side
cancel: Days' notice to cancel without paying | 10 | number
---
# Agreement to mediate
**{one}** and **{two}** want to try to settle {about}, with the help of **{med}** (the **"Mediator"**).
## The day {#day}
a) We'll meet on {date}, {time}, {how=room:at {place}}{how=video:by video, from private rooms, with nobody listening who hasn't been introduced}.
b) Each side brings someone who **can agree to a settlement that day** without calling anyone. If an insurer has to say yes, its adjuster comes too.
c) {brief} days before, each side sends the Mediator up to five pages about the dispute, and says whether the other side may read them.
> Item b) decides whether the day is worth having. Ask for names a week ahead.
## What the Mediator does {#mediator}
a) The Mediator helps us talk and look for a way out, and may meet with each side alone. What one side says alone goes to the other side only with permission.
b) The Mediator doesn't decide anything, isn't anyone's lawyer, and doesn't give legal advice. Each side can bring a lawyer.
c) The Mediator has told us about every connection to the people and companies in this dispute, and will tell us if another comes up.
## Private {#private}
a) What's said, offered or written for the mediation is private, and it's a settlement talk under Rule 408 and state law. **Nobody can use it in court**, and nobody may record it.
b) This doesn't cover documents and facts that exist anyway, a signed settlement, threats, plans to commit a crime, or abuse that the law makes someone report.
c) Nobody will call the Mediator as a witness or ask for the Mediator's notes. Whoever tries pays what it costs to stop it.
> People settle when they can say "what if" out loud without it coming back to them later.
## A deal {#deal}
We've settled only when the main terms are in writing and both sides have signed. That page binds us, even if a longer agreement is to follow, unless it says it doesn't.
## Money {#fees}
a) The Mediator's fee is {fee}. {split=half:The two sides pay it equally}{split=one:{one} pays it}, a week before the mediation.
b) If someone cancels with less than {cancel} days' notice, that side pays the Mediator's fee for the day.
## Ending it {#end}
Anyone can end the mediation at any time, and so can the Mediator. The privacy rules above stay in force.
+sign first_side | {one} | by
+sign second_side | {two} | by
+sign mediator | {med}
+sign lawyer_one | Lawyer for {one}
+sign lawyer_two | Lawyer for {two}
`;
