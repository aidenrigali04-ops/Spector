export default String.raw`
slug: retainer-replenishment-letter
title: Letter to top up a *retainer*
name: Retainer top-up letter
also: evergreen retainer letter, retainer replenishment request, trust account replenishment letter, low retainer notice
use: Tells a client what's left in trust, what's been done, what's coming, and how much to send by when.
kind: letter
area: business
when: The balance has dropped below the amount in your fee agreement, or will before the next big step.
not: Your agreement doesn't let you ask. Then ask nicely, and change the agreement.
sign: The lawyer in charge. Send it with the latest bill and trust statement.
state: Trust money | can't be moved to your own account until you've earned it, and in many states, until the client has had the bill for a few days.
law: Money that belongs to clients | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
law: When you may stop working for a client who doesn't pay | Minn. R. Prof. Conduct 1.16 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
q: How do I write this without sounding like a collector? | Start with the work. A client who can see what the last $3,000 did is far more willing to send the next one.
q: What if there's a hearing next week? | You can't walk away on the eve of it. Ask early, a month before anything big.
with: engagement-letter-hourly, client-status-letter, disengagement-letter
---
@ You
firm: Firm, address and phone | Alder and Wren Law, PLLC\n415 Second Avenue North, Suite 310\nMinneapolis, MN 55401\n(555) 010-0114 | lines
lawyer: Your name | Miriam Alder
date: Date | 2027-04-05 | date
@ The client
to: Name and address | Ingrid Halvorsen\nPrairie Clay Studio, LLC\n2920 Garfield Avenue\nMinneapolis, MN 55408 | lines
dear: Name in the greeting | Ingrid
matter: Matter | the lease at 88 Harrison Street
@ The money
left: Left in trust today | 640 | money
billed: Fees billed since the last deposit | 2360 | money
send: Please send | 2360 | money
by: By | 2027-04-15 | date
how: How to pay | by bank transfer or card through the link in the bill, or by check to "Alder and Wren Law client trust account" | long
@ The work
did: What you've done | Read the landlord's draft and sent back 14 changes. They've agreed to 11.\nTalked with the city about the sign permit.\nGot the landlord to pay for the new ventilation. | lines
next: What's coming | The last three points: the personal guaranty, the renewal, and who fixes the roof.\nA final read, and the signing, around April 20. | lines
guess: What you expect that to cost | between $1,500 and $2,000
@ If they don't
then? If they can't send it | *talk: Call us | pause: We'll have to pause
---
{firm}
{date}
{to}
**{^matter}: where we are, and your advance**
Dear {dear}:
A short update, and a request.
**What we've done** since your last payment:
- {did}
**What's next:**
- {next}
We expect that to cost {guess}.
> If the estimate has moved since you started, say so here and say why. Don't leave it for them to find out.
**Your money.** You have {left} left in our client trust account, after {billed} in fees on the bill enclosed. Our agreement asks you to bring the advance back up when it runs low. **Please send {send} by {by}**, {how}. It stays yours until we've earned it, and whatever's left at the end comes back to you.
{then=talk:If that's hard right now, call me. We can talk about a payment plan, or about what could wait.}{then=pause:If we can't agree on something by then, we'll have to pause our work, and I don't want that to happen just before the signing. Please call me if there's a problem.}
If anything on the bill looks wrong, tell me. You won't be charged for asking.
Sincerely,
+sign lawyer | {lawyer}
Enclosed: bill, and trust account statement
`;
