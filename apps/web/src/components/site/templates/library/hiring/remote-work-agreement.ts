export default String.raw`
slug: remote-work-agreement
title: *Remote* work agreement
name: Remote work agreement
also: telecommuting agreement, work from home agreement, hybrid work agreement, telework policy, remote employee agreement
use: An employee works from home some or all of the time, and both know the hours, costs and rules.
kind: contract
area: employment
when: Someone will work from home regularly, or from another state.
not: They're a contractor who already works where they like.
sign: The employee and their manager sign. Add it to the offer letter for a new hire.
state: California, Illinois and several others | make you repay what employees reasonably spend to do their job, which can include part of a home internet bill.
state: The state where the person works | usually sets the taxes, wage rules and leave rights. One employee in a new state can mean registering there.
law: Hours spent working at home count | 29 C.F.R. § 785.12 | https://www.law.cornell.edu/cfr/text/29/785.12
law: Working from home as help for a disability | 42 U.S.C. § 12111(9) | https://www.law.cornell.edu/uscode/text/42/12111
q: Do I have to pay for emails at 9 p.m.? | For someone paid by the hour, yes, if you know or should know they're working. Say in writing when they should stop.
q: What if they're hurt at home? | It may be a workers' compensation claim if it happened while working. A set place and set hours make it easier to tell.
with: equipment-agreement, offer-letter, employee-confidentiality-agreement
---
@ Who
company: Company | Lakeshore Benefits Group, LLC
employee: Employee | Hannah Voss
manager: Manager | Patrick Doyle
date: Starts on | 2027-02-01 | date
@ Where and when
place: Where they'll work | 603 Maple Court, Traverse City, Michigan
days: Days at home | Monday, Tuesday, Thursday and Friday
office: Days at the office | Wednesday
hours: Hours they can be reached | 9:00 a.m. to 5:00 p.m. Eastern time
hourly? They're paid | hourly: By the hour | *salary: A salary, without overtime
@ Costs
gives: What the company provides | Laptop, monitor and headset\nA phone line over the internet | lines
monthly: Paid toward internet and phone each month | 50 | money
trial: Trial period, in days | 60 | number
---
# Remote work agreement
From {date}, {employee} (the **"Employee"**) will work for {company} (the **"Company"**) from home some of the time. Apart from what's here, their job, pay and benefits stay the same.
## Where and when {#where}
a) The Employee works from {place} on {days}, and at the office on {office}.
b) They can be reached between {hours}, except at lunch, and will come in on other days when there's a good reason and reasonable notice.
c) They'll ask before working from another state or country for more than five days, because it can change taxes and insurance.
> Point (c) surprises people. A month at a beach house can make the company owe tax there.
## Hours {#hours}
{hourly=hourly:The Employee records all the time they work, takes the breaks the law gives, and asks before working overtime. **All time worked is paid, even if nobody approved it first.**}{hourly=salary:The Employee is paid a salary and manages their own time around the hours above.} Nobody expects an answer in the evening or on days off, except in a real emergency.
## Equipment and costs {#equipment}
a) The Company provides:
- {gives}
b) It pays {monthly} a month toward internet and phone, and repays other costs it approves first, or that the law says it must.
c) The Employee looks after the equipment, uses it for work, and returns it within seven days after the job or this arrangement ends.
## Keeping things safe {#security}
The Employee will lock the screen, use the Company's sign-in and updates, keep papers out of sight of others in the home, and tell the Company the same day if something is lost or looks wrong.
## A safe place to work {#safety}
The Employee will set up a safe, comfortable place to work, and report any injury that happens while working right away. The Company may ask for a photograph of the space, and won't visit without asking.
## If it isn't working {#ending}
The first {trial} days are a trial. After that, either may ask to change or end this arrangement with 30 days' notice, or sooner if the work is suffering. If working from home is a reasonable accommodation for a disability, the two will talk about that separately.
> Judge the work, and not the green dot beside someone's name.
+sign company | {manager}, for {company}
+sign employee | {employee}
`;
