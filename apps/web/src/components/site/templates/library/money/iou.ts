export default String.raw`
slug: iou
title: *IOU*
name: IOU
also: I owe you, simple loan receipt, informal loan note, borrowed money receipt, IOU form
use: Six lines that prove a small loan happened, who owes whom, and by when.
kind: contract
area: business
when: It's a few hundred dollars between people who trust each other.
not: There's interest, monthly payments or serious money. Use the [promissory-note].
sign: The person who owes.
state: Every state | gives you a few years to sue on a written promise, often four to six, and sometimes less on a spoken one.
law: Why "I owe you" isn't quite a promise to pay | UCC § 3-103 | https://www.law.cornell.edu/ucc/3/3-103
q: Is an IOU legally binding? | An old-fashioned one that only says "I owe you $500" just shows that there's a debt. This one also says that you'll pay it and when, and that's what makes it useful.
with: promissory-note, family-loan-agreement, payment-plan
---
@ The basics
who: Who owes | Theo Marchetti
to: Who's owed | Priya Raman
amount: Amount | 650 | money
date: Date | 2027-06-04 | date
for: What for | concert tickets and a hotel in Chicago
by: Pay it back by | 2027-08-31 | date
how? How | *once: All at once | parts: In parts
parts: The parts | $325 on July 15 and $325 on August 31
---
# IOU
^ {date}
I, **{who}**, owe **{to}** **{amount}** for {for}.
**I promise to pay it back by {by}.**{how=parts: I'll pay it in parts: {parts}.} There's no interest.
> Add "I promise to pay". Without those words, it's only a memory of a debt.
If I'm going to be late, I'll say so before the day, not after.
+sign who | {who}
Paid back on ____________. Signed by {to}: ______________________
`;
