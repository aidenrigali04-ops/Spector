export default String.raw`
slug: third-party-payer-letter
title: When *someone else* pays the bill
name: Third-party payer agreement
also: third party payor letter, someone else paying legal fees, non client payer agreement, parent paying lawyer for child letter
use: A parent, an employer or a friend pays a client's legal bill, and agrees that paying doesn't make them the client.
kind: contract
area: business
when: Somebody other than your client is paying you.
not: They want a say in the case. If they insist on that, you can't take the money.
sign: The payer and you, and the client too, who has to agree.
state: Every state | has this rule in some form: the client agrees, nobody interferes, and secrets stay secret.
state: Cash | over $10,000 has to be reported to the IRS, with the payer's name, whoever the client is.
law: The three conditions | Minn. R. Prof. Conduct 1.8(f) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.8/
law: Nobody who pays may steer a lawyer | Minn. R. Prof. Conduct 5.4(c) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.4/
law: Cash over $10,000 | IRS, About Form 8300 | https://www.irs.gov/forms-pubs/about-form-8300
q: Who gets the refund? | Whoever this says. If it says nothing, the client and the payer can both claim it, and you're in the middle.
q: What if the payer keeps calling for news? | Say that you can't talk about it, and that their relative can. Send them this letter again if you have to.
with: engagement-letter-hourly, joint-representation-consent, flat-fee-agreement
---
@ The three people
firm: Firm | Grant Mercado LLP
lawyer: Lawyer in charge | Priscilla Grant
client: Client | Elias Romero
payer: Who's paying | Beatriz Romero
payer_who: How they're connected | the client's mother
date: Date | 2027-06-07 | date
@ The matter
matter: What it's about | the client's criminal case, no. 27-CR-1190 | long
@ Paying
pays? What they pay | all: Every bill, to the end | *cap: Up to a limit
cap: Limit | 12000 | money
see? What they see | *total: Only the total | none: Nothing
back? Anything left over goes to | *payer: The person who paid | client: The client
---
# When someone else pays the bill
**{payer}**, {payer_who}, has offered to pay **{firm}** (the **"Firm"**, or **"we"**) for its work for **{client}** (the **"Client"**) on {matter}. {lawyer} is in charge of that work. We can accept the offer only if all three of us agree to this. It's dated {date}.
## Who the client is {#client}
**{client} is our only client. {payer} isn't.** Paying the bill doesn't change that, today or later.
## What paying doesn't buy {#not}
{payer} agrees that:
a) **The Client makes the decisions**, including whether to settle, plead or go to trial. We won't take instructions from {payer}, even good ones.
b) **We can't tell {payer} about the case** unless the Client says so, and even then we may advise against it. What we tell a third person can lose its protection.
c) We may do things that {payer} doesn't like, if they're right for the Client.
> Read b) aloud to a worried parent before anyone signs. It's the promise that gets tested.
## What {payer} pays {#pay}
a) {payer} will pay {pays=all:every bill until our work is done}{pays=cap:our bills up to {cap} in all}. The Client owes the rest.
b) {see=total:We'll send {payer} the total each month, and nothing about what we did.}{see=none:We'll send bills only to the Client, who'll pass on the amount.}
c) Money paid ahead stays in our client trust account until we've earned it. Anything left over goes back to {back=payer:{payer}}{back=client:the Client}.
d) {payer} can stop paying with 30 days' written notice, and owes for work done until then. We may then have to stop, if the rules and the court allow it.
## The Client's consent {#yes}
The Client has read this, knows who's paying and why, and agrees. The Client can end this arrangement at any time.
+sign client | {client}
+sign payer | {payer}
+sign firm | {firm} | by
`;
