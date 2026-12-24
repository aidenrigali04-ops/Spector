export default String.raw`
slug: settlement-authority-letter
title: Letter about a *settlement offer*
name: Settlement authority letter
also: settlement authorization letter, client consent to settle, settlement offer letter to client, authority to settle form
use: Puts an offer in front of a client with the math and your honest view, and gets their answer in writing.
kind: letter
area: business
when: An offer has come in, or you need authority before a mediation.
not: The deal is made. Now you need the [settlement-agreement].
sign: You sign the letter, and the client signs their answer at the bottom.
state: Every state | gives the client, and nobody else, the right to say yes or no.
state: Several clients in one settlement | each needs to know what the others get, and to agree in writing.
law: Whether to settle is the client's decision | Minn. R. Prof. Conduct 1.2(a) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.2/
law: Tell the client enough to decide | Minn. R. Prof. Conduct 1.4 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.4/
law: Several clients at once | Minn. R. Prof. Conduct 1.8(g) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.8/
q: Do I have to pass on an insulting offer? | Yes, unless the client has already told you what to do with offers like it.
q: Should I tell them what I'd do? | Yes, if they ask, and say why. Then leave the decision with them.
with: settlement-agreement, contingency-fee-agreement, mediation-agreement, client-status-letter
---
@ You and the client
firm: Firm, address and phone | Mercado Injury Law, PC\n1600 Broadway, Suite 940\nDenver, CO 80202\n(555) 010-0136 | lines
lawyer: Your name | Tomas Mercado
to: Client's name and address | Denise Holloway\n4410 Raleigh Street\nDenver, CO 80212 | lines
dear: Name in the greeting | Denise
client: Client's full name | Denise Holloway
date: Date | 2027-11-09 | date
@ The offer
matter: Case | your claim against Ronald Pike and his insurer
offer: Offer | 90000 | money
from: Who made it, and when | the insurer, on November 8
until: Open until | 2027-11-19 | date
terms: Other terms | You give up every claim against Mr. Pike about the crash.\nNeither side says anything bad about the other.\nThey pay within 30 days. | lines
@ What you'd take home
fee: Your fee | 28710 | money
costs: Costs | 3000 | money
liens: Bills and liens to pay back | 11000 | money
net: What the client keeps | 47290 | money
@ Your view
good: What speaks for taking it | It's certain, and it's soon.\nA jury could decide that you were partly at fault, and that would lower the amount.\nThe other driver has little beyond his insurance. | lines
bad: What speaks against it | Your shoulder may need another operation, and this is final.\nCases like yours in Denver have gone higher. | lines
view: What you'd advise | I'd answer with $118,000 and not take less than $100,000. It's your decision, and taking this offer would be a reasonable one. | long
---
{firm}
{date}
{to}
**An offer to settle {matter}: I need your answer**
Dear {dear}:
We have an offer of **{offer}**, made by {from}. It's open until **{until}**. Whether to take it is up to you, and nobody else.
### What you'd take home
|| | Amount
| The offer | {offer}
| Our fee | {fee}
| Costs | {costs}
| Bills and liens to pay back | {liens}
| **You keep about** | **{net}**
We're still working on lowering what you have to pay back, so that may go up a little.
> Show the last line first if you talk about it in person. It's the only number the client can spend.
### What else is in it
- {terms}
### What to think about
For:
- {good}
Against:
- {bad}
If you say no, the case goes on. It could end better, or worse, or with nothing. A trial is probably a year away, and it would add to the costs. Settling is final: **you can't come back for more**, even if you get worse.
### What I'd do
{view}
Call me before you decide if anything here isn't clear. Then please mark one box, sign, and send this back before the offer runs out. **I won't answer them until I hear from you.**
Sincerely,
+sign lawyer | {lawyer}
### My answer
[] Accept the offer of {offer}
[] Turn it down, and go on with the case
[] Offer to settle for $______________ and don't accept less than $______________ without asking me again
I've read this letter, and I've had the chance to ask questions. This is my decision.
+sign client | {client}
`;
