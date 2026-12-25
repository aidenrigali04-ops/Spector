export default String.raw`
slug: child-support-modification-letter
title: Letter asking to change *child support*
name: Child support change request
also: child support modification request, request to lower child support, request to raise child support, child support review letter
use: Asks the support agency, or the other parent, to look at child support again because something has changed.
kind: letter
area: family
when: You've lost a job, earn much more or less, the children's time has changed, or it's been three years.
not: You can't pay this month. Write this and call the agency today. Support you already owe usually can't be lowered later.
sign: You sign. Send it so that you can prove the date.
state: Most states | look again at an order every three years if a parent asks, or sooner after a big change, often a difference of 10 to 20 percent.
law: Support already owed can't be cut back later, only from the day you file | 42 U.S.C. § 666(a)(9) | https://www.law.cornell.edu/uscode/text/42/666
law: Reviews every three years | 42 U.S.C. § 666(a)(10) | https://www.law.cornell.edu/uscode/text/42/666
q: We've agreed on a new amount between us. Isn't that enough? | No. Until a judge or the agency changes the order, the old amount keeps adding up, whatever you two agreed. Get your deal approved.
q: Should I stop paying while I wait? | No. Pay as much as you can and keep proof. The amount usually changes only from the day you file, so file quickly.
with: parenting-plan, separation-agreement
---
@ You
name: Your name | Peter Drummond
address: Your address, phone and email | 214 Canal Street, Apartment 6, Roanoke, VA 24011, (555) 010-0141, peter@example.com | long
date: Date | 2027-10-04 | date
@ Them
to: Who it's going to | Virginia Division of Child Support Enforcement, Roanoke office
to_address: Their address | 1351 Hershberger Road, Roanoke, VA 24012 | long
@ The order
case: Case number | 0007 482 110
order: Court and date of the order | Roanoke Juvenile and Domestic Relations Court, June 11, 2027
kids: Children | Claire and Benjamin Drummond
now: Support now, each month | 740 | money
@ What changed
why: What changed, and when | The plant where I worked closed on September 17, 2027. I now earn $2,150 a month from part-time work, down from $4,900. | long
which? You're asking to | *less: Lower it | more: Raise it | look: Have it reviewed
proof: Papers with this letter | My last pay stub and the notice from my employer\nMy new pay stubs\nMy unemployment benefit letter | lines
---
{name}
{address}
{date}
{to}
{to_address}
**Request to {which=less:lower}{which=more:raise}{which=look:review} child support: case {case}**
To whom it may concern:
I'm a parent of {kids}. Child support is now {now} a month, under this order: {order}. I'm asking you to {which=less:lower it}{which=more:raise it}{which=look:review it}, because my circumstances have changed.
**What changed.** {why}
> Say what changed, when, and by how much, in numbers. "Things are hard" can't be put into a formula.
**What I'm asking for.** Please review the order using the state's formula and what both parents earn now, and make any change start from the day you receive this letter, or the earliest day the law allows. If I need to file a form or a motion with the court, please send it to me or tell me where to find it.
**What I'm enclosing.** Copies of:
- {proof}
I know that the current order stays in force until it's changed, and I'll keep paying what I can.
> Ask the clerk what makes the date count. In many places it's a motion filed with the court, and a letter isn't enough.
Please write or call to confirm that you've received this, and tell me what happens next.
Sincerely,
+sign parent | {name}
`;
