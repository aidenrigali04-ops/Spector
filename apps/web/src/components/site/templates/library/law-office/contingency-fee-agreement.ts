export default String.raw`
slug: contingency-fee-agreement
title: *Contingency* fee agreement
name: Contingency fee agreement
also: contingent fee agreement, no win no fee agreement, personal injury retainer, percentage fee agreement
use: You're paid a share of what you win and nothing if you lose, with the math written out so nobody is surprised.
kind: contract
area: business
when: The client has a claim for money, and can't or would rather not pay by the hour.
not: It's a criminal defense, or a divorce where the fee would depend on the divorce, support or the property split. The rules forbid it.
sign: The client and you, in writing, before you start. Many states want a copy handed over the same day.
state: Florida | gives the client three business days to cancel, needs a signed Statement of Client's Rights, and sets a scale of percentages.
state: New York, New Jersey, Connecticut and others | cap the percentage in injury cases by law or court rule.
state: California | needs certain statements, including that the fee can be negotiated and isn't set by law. Medical malpractice has its own caps.
law: What has to be in writing, and the closing statement | Minn. R. Prof. Conduct 1.5(c) and (d) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.5/
law: California's list | Cal. Bus. & Prof. Code § 6147 | https://california.public.law/codes/business_and_professions_code_section_6147
law: Medicare is paid back first | 42 U.S.C. § 1395y(b)(2) | https://www.law.cornell.edu/uscode/text/42/1395y
q: Percentage before costs, or after? | Either is allowed. After costs is better for the client, before is more common. What isn't allowed is not saying which.
q: Who decides about settling? | The client, always. A clause that says otherwise is void, and it can cost you your license.
with: settlement-authority-letter, co-counsel-agreement, hipaa-authorization, client-intake-form
---
@ The firm and the client
firm: Firm | Mercado Injury Law, PC
lawyer: Lawyer in charge | Tomas Mercado
client: Client | Denise Holloway
date: Date | 2027-04-06 | date
@ The claim
claim: The claim | your injuries from the crash on March 14, 2027, on Interstate 25 near Exit 210 | long
wont: What isn't included | An appeal\nA claim for workers' compensation\nA bankruptcy, or disputes over who owns the car | lines
@ The fee
p1: Percent if it settles before a lawsuit | 33 | number
p2: Percent after a lawsuit is filed | 40 | number
p3: Percent after an appeal starts, if you agree to do one | 45 | number
base? The percentage is taken from | gross: The whole amount, before costs | *net: What's left after costs
lose? If the client recovers nothing | *none: They owe nothing | costs: They owe the costs, but no fee
limit: A single cost over this needs a yes first | 1000 | money
@ An example
sum: Example: a settlement of | 90000 | money
spent: Example: costs | 3000 | money
cut: Example: the fee | 28710 | money
liens: Example: medical bills to pay back | 11000 | money
gets: Example: what the client takes home | 47290 | money
---
# Contingency fee agreement
On {date}, **{client}** (the **"Client"**, or **"you"**) hires **{firm}** (the **"Firm"**, or **"we"**) for {claim} (the **"Claim"**). {lawyer} is in charge of it.
## If we don't win, you don't pay a fee {#promise}
We're paid only out of money that we recover for you. {lose=none:If there's no recovery, **you owe us nothing**, not even the costs.}{lose=costs:If there's no recovery, you owe no fee, but **you do owe the costs we paid**.}
> If the client could still owe costs, say it here, in bold, not on page four.
## The fee {#fee}
a) Our fee is a percentage of {base=gross:everything recovered, before costs come out}{base=net:what's left of the recovery after costs come out}:
|| When it's recovered | Our fee
| Before a lawsuit is filed | {p1} percent
| After a lawsuit is filed | {p2} percent
| After an appeal starts, if we agree to handle it | {p3} percent
b) These percentages aren't set by law. **They can be negotiated.** If the law sets a lower limit, that limit applies.
c) If the money comes over time, we're paid our share as it comes. If a court makes the other side pay your lawyers' fees, we get either that amount or our percentage, whichever is more, not both.
## Costs {#costs}
a) Costs are what we pay others: filing fees, records, experts, court reporters, travel at cost. We pay them as we go and get them back from the recovery.
b) We'll ask you before any single cost over {limit}. We don't charge interest on costs, or bill for our own overhead.
## An example {#example}
|| Step | Amount
| The case settles before a lawsuit | {sum}
| Costs | {spent}
| Our fee | {cut}
| Medical bills and liens paid back | {liens}
| **You take home** | **{gets}**
> Do the arithmetic for your own percentages before you send this. An example with a mistake in it becomes the agreement.
## You decide {#decide}
**Only you can settle.** We'll tell you about every offer, right away, with our honest view. We'll never accept or refuse one without you.
## Medical bills and liens {#liens}
Health insurers, Medicare, Medicaid, hospitals and others may have a right to be paid back out of your recovery. We'll find out who they are, try to lower what they're owed, and pay them before we pay you. If one of them turns up later, you may still owe it.
## At the end {#closing}
a) The money goes into our client trust account first. Within a few days of its clearing, you'll get a written statement of what came in, every cost, our fee, every lien, and what's left.
b) You'll sign that statement, and we'll pay you the same day.
## What we will and won't do {#work}
a) We'll investigate, deal with the insurers, and file a lawsuit if we think it's right and you agree.
b) This doesn't include:
- {wont}
c) We can't promise that you'll win, or how much.
## What we need from you {#you}
Get the medical care you need, and go to your appointments. Tell us about every injury and claim you've had before. Don't talk to an insurer or post about this. Tell us if you move.
## Ending it {#end}
a) You can end this at any time. {lose=none:Until there's a recovery you owe us nothing.}{lose=costs:You'd owe the costs paid so far.} If you recover later, we may ask a court or the next lawyer for a fair part of the fee, for the work that we did.
b) We can stop if, after looking into it, we don't think the Claim can succeed, or if you haven't told us the truth. We'll give you notice, tell you about deadlines, and you won't owe a fee.
c) If your state gives you a few days to cancel, you can do it in writing in that time and owe nothing.
## Before you sign {#sign}
You can take this home, ask us anything, and show it to another lawyer. You'll get a signed copy today.
+sign client | {client}
+sign firm | {firm} | by
`;
