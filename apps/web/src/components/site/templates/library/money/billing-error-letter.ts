export default String.raw`
slug: billing-error-letter
title: Dispute a *charge*
name: Billing error letter
also: credit card dispute letter, fair credit billing act letter, chargeback letter, unauthorized charge letter, wrong charge on my card, debit card dispute letter
use: Puts a wrong charge in writing in time, so you don't have to pay it while the bank looks into it.
kind: letter
area: bankruptcy
when: There's a charge you didn't make, a wrong amount, something that never came, or a refund that didn't show up.
not: You got what you paid for and don't like it. Try the [refund-demand] first.
sign: The person whose account it is.
state: Credit cards | your letter must arrive within 60 days after they sent the first statement with the mistake.
state: Debit cards and bank accounts | tell the bank within two business days if your card was stolen, and within 60 days at the latest. The longer you wait, the more you can lose.
law: Credit cards: your rights in writing | 15 U.S.C. § 1666 | https://www.law.cornell.edu/uscode/text/15/1666
law: Credit cards: the bank's deadlines | 12 C.F.R. § 1026.13 | https://www.law.cornell.edu/cfr/text/12/1026.13
law: Debit cards and transfers: the bank's deadlines | 12 C.F.R. § 1005.11 | https://www.law.cornell.edu/cfr/text/12/1005.11
law: Debit cards: how much you can lose | 12 C.F.R. § 1005.6 | https://www.law.cornell.edu/cfr/text/12/1005.6
q: Isn't calling enough? | For a credit card, the law protects you only if you write. Call first to stop the card, then send this the same day.
q: Do I have to pay in the meantime? | Not the part that you dispute, and they can't charge interest on it or report it as late while they look. Pay the rest on time.
with: refund-demand, identity-theft-letter, credit-dispute-letter, cancel-membership
---
@ You
me: Your name and address | Yolanda Petrakis\n512 Orchard Street\nLancaster, PA 17602 | lines
signer: Your full name | Yolanda Petrakis
last4: Last four digits of the account | 9075
date: Date | 2027-06-14 | date
@ The bank
to: Name, and its address for billing questions | Keystone Commerce Bank\nBilling Inquiries\nP.O. Box 2217\nHarrisburg, PA 17105 | lines | It's on the statement, and it isn't where you send payments
type? What kind of account | *credit: Credit card | debit: Debit card or bank account
@ The charge
shop: Name on the statement | TRAILHEAD OUTFITTERS ONLINE
charge: Amount | 248.60 | money
day: Date of the charge | 2027-05-19 | date
statement: Date of the statement | 2027-05-31 | date
why? What's wrong | *never: It never arrived | notme: I didn't make it | amount: The amount is wrong | twice: I was charged twice | credit: A refund is missing
right: Right amount, or refund that's missing | 148.60 | money
story: What happened, in two or three sentences | I ordered a tent on May 19. It was due on May 26 and never came. I wrote to the shop on June 1 and June 7, and nobody has answered. | long
proof: What you're enclosing | The statement, with the charge circled\nThe order confirmation\nMy two emails to the shop | lines
---
{me}
{date}
**By certified mail**
{to}
**Account ending {last4}: a mistake on my statement of {statement}**
To whom it may concern:
I'm disputing a charge of **{charge}** from **{shop}**, dated {day}.
{why=never:I never got what I paid for.}{why=notme:I didn't make this charge, and nobody had my permission to.}{why=amount:The amount is wrong. It should be {right}.}{why=twice:I was charged twice for one purchase.}{why=credit:The shop promised me a refund of {right}, and it isn't on my account.} {story}
> Three facts make this letter count: your name and account, the amount, and why you think it's a mistake.
### What I'm asking
Please take the charge off, with any interest and fees on it, and send me a corrected statement.
[type=credit] Under the Fair Credit Billing Act, you must tell me within 30 days that you have this letter, and finish within two billing cycles, and never more than 90 days. **Until then I don't have to pay this amount**, and you may not report it as late. I'll pay the rest of my bill as usual.
[type=debit] Under the Electronic Fund Transfer Act, you have 10 business days to investigate. If you need longer, you must put the money back in my account while you look.
If you decide that there's no mistake, please send me the reasons, and copies of what you relied on.
### Enclosed
- {proof}
Sincerely,
+sign me | {signer}
`;
