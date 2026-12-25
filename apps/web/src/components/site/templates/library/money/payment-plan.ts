export default String.raw`
slug: payment-plan
title: *Payment* plan
name: Payment plan agreement
also: installment agreement, payment arrangement letter, repayment agreement, past due balance agreement, installment plan contract, medical bill payment plan
use: Turns a bill that somebody can't pay today into dates and amounts they can, and stops the calls while they do.
kind: contract
area: business
when: Money is owed, both sides know it, and getting it slowly beats not getting it.
not: The person who's owed will take less and call it even. Use the [debt-settlement-agreement].
sign: Both sides. Neither has to be a lawyer or a company.
state: Old debts | in many states, signing a new promise or making a payment starts the clock for a lawsuit all over again. If the debt is more than three years old, ask someone before you sign.
state: A business that often lets consumers pay in more than four installments | may have to give federal lending disclosures, even with no interest.
law: When a business counts as a creditor | 12 C.F.R. § 1026.2(a)(17) | https://www.law.cornell.edu/cfr/text/12/1026.2
law: What a debt collector has to tell you, if one is involved | 15 U.S.C. § 1692g | https://www.law.cornell.edu/uscode/text/15/1692g
q: How long should it run? | As short as they can really keep up. A plan that they'll break in month two helps nobody.
q: Should I ask for something up front? | Yes, even a little. Someone who has paid once usually pays again.
with: demand-for-payment, debt-settlement-agreement, paid-in-full-letter, promissory-note
---
@ The two sides
owed: Who's owed | Bayside Family Dental, PLLC
owes: Who owes | Jerome Whitfield
date: Date | 2027-04-12 | date
@ The debt
for: What for | dental work done on January 19 and February 2, 2027
total: Total owed today | 2340 | money
agree? Does the person who owes agree with it? | *yes: Yes, all of it | no: No, but they'll pay this to end it
@ The plan
down: Paid today | 240 | money
each: Each payment | 175 | money
every? How often | *month: Every month | two: Every two weeks
first: First payment | 2027-05-01 | date
count: Number of payments | 12 | number
how: How | by card through the office's payment page
interest? Interest | *no: None while the plan is kept | yes: Yes
rate: Interest a year, in percent | 5 | number
@ If a payment is missed
grace: Days to catch up | 10 | number
---
# Payment plan
**{owes}** (**"you"**) owes **{owed}** (**"we"**) **{total}** for {for}. {agree=yes:You agree that this amount is right.}{agree=no:You don't agree that you owe it, but you'll pay it this way to end the matter.} This is how it gets paid. It's dated {date}.
## The plan {#plan}
a) You pay {down} today.
b) Then you pay **{each} {every=month:every month}{every=two:every two weeks}**, {count} times, starting on {first}, {how}.
[interest=no] c) There's no interest and no fee, as long as you keep to the plan.
[interest=yes] c) You also pay {rate} percent interest a year on what's left. We'll add it to the last payment.
d) You can pay faster at any time.
> Check the math before anyone signs: what's paid today, plus every payment, should come to the total.
## What we'll do {#we}
While you keep to the plan:
- we won't call or write to ask for the money
- we won't sue, sell the debt or send it to a collector
- we won't report it to a credit bureau as unpaid
- we'll tell you what's left whenever you ask
## If you can't make a payment {#miss}
a) Tell us before the day. **You can move one payment to the end of the plan, no questions asked.**
b) If a payment is more than {grace} days late and we haven't heard from you, we'll write to you. If it isn't paid within 10 days after that, the plan ends, and you owe everything that's left right away.
c) If the plan ends, what you've already paid counts.
## When you're done {#done}
Within 10 days after the last payment, we'll send you a letter that says **paid in full**.
## Changing it {#change}
We can change the plan if we both say so in writing. An email is fine.
+sign debtor | {owes}
+sign creditor | {owed} | by
`;
