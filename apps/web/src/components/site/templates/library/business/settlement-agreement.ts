export default String.raw`
slug: settlement-agreement
title: *Settlement* agreement and release
name: Settlement agreement and release
also: settlement agreement, release of claims, dispute settlement, out of court settlement, compromise agreement, car accident settlement agreement, injury settlement agreement
use: Two sides end a dispute for good: who pays, by when, and what each gives up.
kind: contract
area: litigation
when: You've agreed to end a lawsuit, or a dispute that was heading for one.
not: You're letting an employee go with a payment. Use the [severance-agreement], which has its own legal steps.
not: Nobody's paying anyone and you both just want to walk away. Use the [mutual-release].
sign: Everyone giving something up signs. If a lawsuit has been filed, sign the [stipulation-of-dismissal] at the same time. A child's settlement needs a judge's approval.
state: California | keeps claims you don't know about alive unless you give them up in particular words, so this agreement says so plainly. Add the words of Civil Code section 1542 if California law applies.
state: Every state | has rules about settling for a child, for an injured worker, or while a government health program has paid bills.
law: Medicare has a claim on some settlements | 42 U.S.C. § 1395y(b)(2) | https://www.law.cornell.edu/uscode/text/42/1395y
law: Harassment settlements that stay secret can't be deducted | 26 U.S.C. § 162(q) | https://www.law.cornell.edu/uscode/text/26/162
law: What's taxed and what isn't | 26 U.S.C. § 104 | https://www.law.cornell.edu/uscode/text/26/104
q: Is a settlement taxed? | Money for a physical injury usually isn't. Money for lost profits, lost wages or a contract usually is. Say in the agreement what the money is for.
q: What if they don't pay? | You can sue on the settlement. This agreement also lets you ask for a judgment for the whole amount, plus the cost of collecting it.
q: Does settling mean I admit I was wrong? | No, and this agreement says so.
with: mutual-release, stipulation-of-dismissal, payment-plan
---
@ The two sides
a: Side making the claim | Two Rivers Landscaping
b: Side it's against | Glenhaven Homeowners Association
date: Date | 2027-08-16 | date
@ The dispute
about: What it's about | unpaid invoices of $31,200 for planting and drainage work done at Glenhaven between March and June 2026 | long | Finish the sentence: "The parties disagree about…"
suit? Is there a lawsuit | *yes: Yes | no: No
court: Court and case number | Northampton County Court of Common Pleas, no. 2027-1188
@ The deal
pays: Amount paid | 24000 | money
how: How it's paid | $12,000 within 10 days after both have signed, and $4,000 on the first of each of the next three months | long
extra: Anything else either side will do | Two Rivers will come back once, before October 31, to regrade the swale behind units 14 to 18. | long
late: Owed if a payment is missed and not made up | 31200 | money | An amount you'd both call fair, not a punishment.
private? The terms | *open: Aren't secret | private: Are private, except as the law requires
---
# Settlement agreement and release
This agreement, dated {date}, is between {a} (**"First Party"**) and {b} (**"Second Party"**). The parties disagree about {about} (the **"Dispute"**).{suit=yes: It's the subject of a lawsuit in {court} (the **"Lawsuit"**).} They want to end it here.
## The payment {#payment}
a) The Second Party will pay the First Party {pays}: {how}.
b) {extra}
c) If a payment is more than five days late, the First Party will say so in writing. If it isn't made within 10 days after that, the whole of {late}, less what's been paid, is due at once, with the reasonable cost of collecting it.
> The higher figure in (c) should be close to what was honestly claimed. If it looks like a penalty, a court may refuse it.
## What each side gives up {#release}
a) Once the full amount has been paid, the First Party releases the Second Party, and its owners, officers, employees and insurers, from every claim, **known or unknown**, that comes from the Dispute.
b) The Second Party releases the First Party, in the same way, on the day it signs.
c) Each understands that it may later learn something that would have changed its mind, and settles anyway.
d) Neither gives up the right to enforce this agreement, any claim about something that hasn't happened yet, or any claim the law doesn't let it give up.
> "That comes from the Dispute" keeps this to the fight you're ending. If you want everything between you wiped clean, use the mutual release.
[suit=yes] ## The Lawsuit {#lawsuit}
Within five days after the full amount has been paid, the First Party will file what's needed to dismiss the Lawsuit for good (**"with prejudice"**), each side paying its own costs. Until then, both will ask the court to put it on hold.
## No one admits anything {#no-admission}
This is a compromise. Paying, or accepting payment, doesn't mean anyone did anything wrong, and this agreement can't be used to show that they did.
[private=private] ## Keeping it private {#private}
The parties won't tell anyone the terms, except their spouses, lawyers, accountants, insurers and tax authorities, or as the law requires. If asked, each may say that the matter has been resolved. **This doesn't stop anyone from reporting a possible crime or violation of law, talking to a government agency, or testifying truthfully.**
> Some claims can't be hushed up by contract at all, such as many about harassment. The last sentence keeps this within the law.
## Taxes and liens {#taxes}
a) Each party pays its own taxes on what it receives, and isn't relying on the other for tax advice.
b) The First Party will pay, out of the settlement, anyone with a claim on it, such as a lawyer, a lender or an insurer.
## Signing freely {#freely}
Each party has read this agreement, has had time to talk to a lawyer, is signing because it wants to, and hasn't given its claims to anyone else. Whoever signs for a party has the authority to.
+law Pennsylvania | the state courts in Northampton County, Pennsylvania
+general
+sign first_party | {a} | by
+sign second_party | {b} | by
`;
