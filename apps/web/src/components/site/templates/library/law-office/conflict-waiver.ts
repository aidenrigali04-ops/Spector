export default String.raw`
slug: conflict-waiver
title: *Conflict* waiver
name: Conflict waiver
also: conflict of interest waiver letter, informed consent conflict, waiver of conflict attorney, advance conflict waiver
use: Explains a conflict of interest in plain words, and asks the client to agree in writing before you go on.
kind: contract
area: business
when: Your work for one client could affect another, or a past one, and you honestly believe that you can still do right by both.
not: The two are on opposite sides of the same lawsuit. No waiver fixes that.
not: You can't tell one client enough to understand it without giving away the other's secrets. Turn down the work.
sign: Every client the conflict touches. The rules want consent that's informed, and confirmed in writing.
state: Most states | ask for consent "confirmed in writing". California wants the client's signed or written consent after a written explanation.
state: New York | adds "or a reasonable lawyer would" to the test. If you'd have trouble explaining it to a stranger, stop.
law: Conflicts between clients you have now | Minn. R. Prof. Conduct 1.7 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.7/
law: Conflicts with clients you used to have | Minn. R. Prof. Conduct 1.9 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.9/
law: One lawyer's conflict is the whole firm's | Minn. R. Prof. Conduct 1.10 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.10/
q: What makes a waiver fail? | Vague words. "We may have conflicts and you agree to waive them" isn't informed. Name the other client, say what could go wrong, and what you'd do.
q: Do I need the other client's permission to tell this one? | Yes, if it's confidential, and the fact that they're your client often is. Get it before you write this.
with: joint-representation-consent, engagement-letter-hourly, disengagement-letter
---
@ The firm and the client
firm: Firm | Alder and Wren Law, PLLC
lawyer: Lawyer in charge | Miriam Alder
client: Client asked to agree | Prairie Clay Studio, LLC
date: Date | 2027-02-03 | date
@ The conflict
work: What you're doing for this client | negotiating the lease at 88 Harrison Street with its owner, Harrison Partners, LLC | long
other: The other client | Northstar Property Management, Inc.
tie: How the other client is connected | It manages the building at 88 Harrison Street for the owner. We represent it in employment matters that have nothing to do with the building. | long
harm: What could go wrong | We might push less hard for you, so as not to upset Northstar.\nIf you later had a dispute with Northstar over the building, we couldn't represent you against it.\nWe know private things about Northstar that we can't tell you, even if they'd interest you. | lines
guard: What you'll do about it | The lawyers on your lease don't work for Northstar.\nEach team's files are closed to the other. | lines
wont: What you won't do | represent either of you against the other, about the lease or anything else | long
---
# Conflict waiver
**{firm}** (the **"Firm"**, or **"we"**) is asking **{client}** (**"you"**) to agree to something on {date}. Please read it slowly, and call {lawyer} with any question. You're free to say no.
## The situation {#facts}
a) We're {work}.
b) We also represent **{other}**. {tie}
## What could go wrong {#harm}
A lawyer owes each client loyalty and good judgment. Having both of you as clients could get in the way:
- {harm}
> Write this section as if you were the client's next lawyer, looking for what the last one left out.
## What we think {#view}
We've thought about it carefully. We believe that we can represent each of you fully and well, and the rules of our profession let us ask for your consent. You may see it differently, and that would be all right.
## What we'll do {#guard}
a) To protect you:
- {guard}
b) We won't {wont}.
c) What you tell us stays private from the other client, and what they tell us stays private from you.
## If things change {#change}
If your interests and theirs come into real conflict, we'll tell you right away. We may have to stop working for one of you, or for both. If that happens, you'd have to pay a new lawyer to catch up.
## Your choices {#choices}
a) You can agree. You can say no, and we'll help you find another lawyer for this. You can ask us for more time or more facts.
b) **We suggest that you talk with a lawyer outside our firm before you decide.**
c) If you agree now, you can change your mind later by telling us. We'd then have to work out which work we can go on with.
## Your consent {#yes}
You've read this and had the chance to ask questions. You understand the risks and the other choices, and you agree that we may go on representing both you and {other} as described here.
+sign client | {client} | by
+sign firm | {firm} | by
`;
