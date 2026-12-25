export default String.raw`
slug: debt-settlement-agreement
title: Settling a debt for *less*
name: Debt settlement agreement
also: debt settlement letter, settle for less than owed, lump sum settlement agreement, creditor settlement agreement, credit card settlement letter
use: The one who's owed takes less, the one who owes pays it now, and nobody can come back for the rest.
kind: contract
area: bankruptcy
when: Some money now is worth more to both of you than all of it never.
not: The whole amount will be paid, only slowly. Use the [payment-plan]. For a fight about something else, use the [settlement-agreement].
sign: Both sides, before a cent is paid.
state: Forgiven debt | can count as income. A bank or other lender that forgives $600 or more sends you, and the IRS, a Form 1099-C.
state: If you owed more than you owned on that day | the forgiven part may not be taxed. Ask a tax preparer about insolvency.
law: Canceled debt and tax | IRS, Topic 431 | https://www.irs.gov/taxtopics/tc431
law: When canceled debt isn't income | 26 U.S.C. § 108 | https://www.law.cornell.edu/uscode/text/26/108
law: Who has to report it | 26 U.S.C. § 6050P | https://www.law.cornell.edu/uscode/text/26/6050P
q: What's a fair offer? | Collectors often take a third to a half in one payment, and sometimes less for an old debt. Start lower than you can pay.
q: Why not just agree on the phone? | Because the person on the phone may leave, and the file may be sold. Pay only after you have this, signed.
with: payment-plan, paid-in-full-letter, debt-validation-letter, mutual-release
---
@ The two sides
owed: Who's owed | Lakeshore Recovery Partners, LLC
owes: Who owes | Danielle Prewitt
date: Date | 2027-03-29 | date
@ The debt
for: What it was for | a store credit card first issued by Hartwell Department Stores, account ending 7702 | long
total: What's claimed today | 6480 | money
court? Is there a lawsuit? | *no: No | yes: Yes
case: Case | Lakeshore Recovery Partners, LLC v. Prewitt, Franklin County Municipal Court, no. 27-CVF-1183
@ The deal
pay: Paid instead | 2600 | money
how? Paid | *once: In one payment | parts: In parts
by: By | 2027-04-09 | date
parts: The parts | $1,300 by April 9 and $1,300 by May 9, 2027
where: How | by cashier's check sent to the address below, with tracking
@ Afterward
report? What the credit bureaus are told | *settled: Settled, nothing owed | gone: Ask them to delete it
days: Days to do that | 30 | number
---
# Debt settlement agreement
**{owes}** (**"you"**) and **{owed}** (**"we"**) are settling a debt on {date}. We say that you owe **{total}** on {for} (the **"Debt"**).
> If a collector is on the other side, ask first for proof that they own the debt. You don't want to settle with the wrong company.
## The deal {#deal}
[how=once] a) You pay **{pay}** by **{by}**, {where}.
[how=parts] a) You pay **{pay}** in parts: {parts}, {where}.
b) **We accept that as payment in full.** Once we have it, you owe nothing more on the Debt: no principal, interest, fees or costs.
c) Neither of us is admitting anything.
## What we promise {#we}
a) We own the Debt, or have the owner's permission to settle it. We haven't sold any part of it.
b) **We'll never collect the rest, sell it, or give it to anyone else to collect.** If someone comes to you about it anyway, we'll deal with it and pay what it costs you.
c) Within {days} days after we're paid:
- we'll send you a letter that says that the Debt is settled and that you owe nothing
- {report=settled:we'll tell every credit bureau that we report to that the account is settled, with a balance of zero}{report=gone:we'll ask every credit bureau that we report to to delete this account}
[court=yes] - we'll dismiss {case} for good
[court=yes] d) Until then we won't ask for a judgment, or take any other step in the case.
> {report=settled:"Settled" is better than "unpaid" on a credit report, and not as good as "paid in full." It drops off after seven years either way.}{report=gone:Not every company will agree to this, and the credit bureau doesn't have to do it. Ask anyway.}
## Taxes {#tax}
We may have to tell the IRS about the part we're forgiving. You'll deal with any tax on it.
## If the payment doesn't come {#late}
If you haven't paid within 5 days after a payment is due, we can end this deal in writing. Then the Debt stands as before, less everything you've paid.
## Letting go {#release}
Once we've been paid, each of us gives up every claim against the other about the Debt, and about how it was collected.
> If they broke the rules when they called you, this line gives that claim away. Cross out "and about how it was collected" if you'd rather keep it.
+law Ohio | the state courts in Franklin County, Ohio
+sign debtor | {owes}
+sign creditor | {owed} | by
`;
