export default String.raw`
slug: demand-for-payment
title: Demand for *payment*
name: Demand for payment letter
also: demand letter for money owed, past due invoice letter, final notice letter, collection letter, unpaid invoice demand, letter before small claims
use: Asks for money you're owed, once, clearly, with the numbers, a date, and what you'll do if it doesn't come.
kind: letter
area: business
when: You've asked nicely and been ignored. Many small claims courts want to see a letter like this first.
not: You want your rental deposit back. Use the [deposit-demand]. If they say that the work was bad, sort that out first.
sign: You, or your company. Send it by certified mail and email.
state: Late fees and interest | only if your contract says so, or your state's law gives them to you.
state: Threats | never threaten to call the police, immigration or someone's boss. It's a crime in some states, and it can cost you the case.
law: Who counts as a debt collector: usually not the business that's owed | 15 U.S.C. § 1692a(6) | https://www.law.cornell.edu/uscode/text/15/1692a
law: Lawyers who regularly collect consumer debts do | Heintz v. Jenkins, 514 U.S. 291 (1995) | https://www.law.cornell.edu/supct/html/94-367.ZS.html
law: When a check marked "paid in full" settles it | UCC § 3-311 | https://www.law.cornell.edu/ucc/3/3-311
q: How long should I give them? | Ten to fourteen days. Less looks like a bluff, and more gets forgotten.
q: They sent less, marked "paid in full." Can I cash it? | Careful. If you really disagreed about the amount, cashing it may end your claim to the rest. In many states you can pay it back within 90 days.
with: payment-plan, small-claims-statement, notice-of-breach, debt-settlement-agreement
---
@ You
me: Your name or company, and address | Finch and Daughters Electric\n61 Foundry Road\nSpringfield, MA 01103\n(555) 010-0171 | lines
signer: Who signs | Rosalind Finch
date: Date | 2027-10-04 | date
@ Who owes it
to: Name and address | Harlan Property Group, LLC\nAttention: Accounts payable\n900 State Street\nSpringfield, MA 01109 | lines
dear: Name in the greeting | Mr. Harlan
@ What's owed
for: What you did or sold | rewired the second floor at 900 State Street
done: When you finished | 2027-07-16 | date
list: Each invoice, with its date and amount | Invoice 2208, July 19, 2027: $4,200.00\nInvoice 2215, August 2, 2027: $1,150.00 | lines
total: Total | 5350 | money
tried: How you've already asked | We wrote on August 23 and September 13, and left two messages with your office. | long
@ What happens next
by: Pay by | 2027-10-18 | date
how: How to pay | by check to the address above, or by bank transfer with the details on the invoice | long
talk? Open to a payment plan? | *yes: Yes | no: No
next? If they don't pay | *small: Small claims court | court: A lawsuit | lawyer: Hand it to a lawyer
---
{me}
{date}
**By certified mail and email**
{to}
**You owe us {total}. Please pay by {by}.**
Dear {dear}:
We {for}, and finished on {done}. You haven't told us about any problem with it, and you haven't paid.
### What's owed
- {list}
**Total: {total}**
Copies are enclosed. {tried}
> Stick to dates and amounts. A judge may read this letter one day, so write it for that reader too.
### What we're asking
Please pay **{total}** by **{by}**, {how}.
{talk=yes:If you can't pay all of it at once, call us before that day. We'd rather agree on a plan than go to court.} If you think that the amount is wrong, tell us why in writing by the same day.
### What happens otherwise
{next=small:If we haven't been paid or heard from you by {by}, we'll file a claim in small claims court. We'll ask for the full amount, the filing fee, and any interest that the law allows.}{next=court:If we haven't been paid or heard from you by {by}, we'll file a lawsuit for the full amount, and for any interest and costs that the law allows.}{next=lawyer:If we haven't been paid or heard from you by {by}, we'll hand this to our lawyer, with instructions to collect it.}
> Only write what you'll really do. An empty threat costs you the next one.
If you've already sent the money, thank you, and please ignore this letter.
Sincerely,
+sign me | {signer}
Enclosed: invoices, and our earlier letters
`;
