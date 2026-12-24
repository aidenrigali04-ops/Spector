export default String.raw`
slug: grandparent-caregiver-agreement
title: *Grandparent* child care agreement
name: Grandparent child care agreement
also: family child care agreement, grandparent babysitting contract, relative caregiver agreement, kinship care agreement
use: A family settles the days, the money and the rules when a grandparent or aunt looks after the children every week.
kind: contract
area: family
when: A relative watches the children regularly, paid or not, and you'd like it to stay happy.
not: They'll live with the relative for months. Use the [temporary-guardianship].
not: You're hiring someone who isn't family. Use the [nanny-agreement].
sign: The parents and the relative. It's about being clear, not about going to court.
state: Many states | pay relatives for child care through the same program that helps with daycare costs, after a background check. Ask your local child care office.
law: When household pay means payroll tax, and the exception for parents | IRS, Topic no. 756 | https://www.irs.gov/taxtopics/tc756
law: Taking time off for a family member: who's covered | 29 U.S.C. § 2612 | https://www.law.cornell.edu/uscode/text/29/2612
q: Isn't a contract cold, between family? | It's only cold if you write it that way. Most hurt feelings here come from things nobody said: the hours that crept up, or the sweets.
q: Do we pay taxes on what we give Grandma? | A gift is a gift. Regular pay for regular hours is wages. There are special rules when you pay your own parent, so read the IRS page or ask someone.
with: child-medical-consent, nanny-agreement, caregiver-agreement
---
@ The family
parents: Parents | Yusuf and Hannah Demir
gran: Relative | Fatma Demir
rel: What the children call them | Nene
kids: Children and ages | Elif, 4, and Kerem, 1
start: Starts on | 2027-09-06 | date
@ The time
days: Days and hours | Mondays, Tuesdays and Thursdays, from 8 a.m. to 5 p.m. | long
where: Where | at the parents' home
off: Time off for the relative | four weeks a year, with a month's notice, and any day she's ill | long
@ Money
paid? Money | none: A gift of time | *some: A set amount | costs: Costs only
pay: Amount each week | 250 | money
costs: What the parents pay for | gas, a bus pass, outings, and a car seat for each car | long
@ How you'll do it
food: Food and treats | no nuts, no honey for Kerem until his birthday, and one sweet after lunch | long
screens: Screens | half an hour after the nap
sleep: Naps and bedtime | Kerem naps at 10 and 2, on his back in the crib. Elif has quiet time. | long
calm: When a child misbehaves | talk, a break, a hug. Nobody hits or shames. | long
---
# Grandparent child care agreement
**{parents}** and **{gran}**, known here as {rel}, love the same children: {kids}. Starting on {start}, {gran} will help look after them, and we'd like it to work for all of us.
## The days {#days}
a) {gran} looks after the children on {days}, {where}.
b) The parents are home on time, and call if they'll be late. An extra day is a favor to ask for, not something to assume.
c) Time off: {off}. The parents find someone else for those days.
> Hours creep. Say a number, and look at it together every few months.
## Money {#money}
{paid=none:{gran} does this as a gift, and doesn't want to be paid.}{paid=some:The parents pay {gran} {pay} a week, every Friday, and on weeks they go away. They handle any taxes that come with it.}{paid=costs:{gran} isn't paid for the time, but nothing should come out of {gran}'s pocket.} The parents also pay for {costs}.
## How we do things {#rules}
|| About | What we've agreed
| Food | {food}
| Screens | {screens}
| Sleep | {sleep}
| When it's hard | {calm}
The parents decide these. {gran} raised children too, so if something seems wrong, we talk about it when the children aren't listening.
> Safe sleep advice has changed since most grandparents had babies. Share the current advice, kindly, before the first nap.
## Safety {#safety}
a) The children ride in car seats that fit them. Medicine and cleaning things are locked up.
b) {gran} has a signed medical consent, the doctor's number and the insurance card, and calls 911 first and the parents second in an emergency.
c) Pictures of the children aren't posted online without asking.
## Looking after {gran} {#gran}
The parents watch for signs that this is too much. If it's tiring, painful or no longer fun, {gran} says so, and nobody is disappointed.
## Talking and stopping {#talk}
We'll sit down over a meal every three months and ask what's working. Any of us can end this with four weeks' notice, or sooner if someone is ill. We stay family either way.
+sign parent | Parent:
+sign parent_two | Parent:
+sign relative | {gran}
`;
