export default String.raw`
slug: consulting-agreement
title: *Consulting* agreement
name: Consulting agreement
also: consultant agreement, independent consultant contract, business consulting contract, advisory services agreement
use: An expert advises a company for a while, by the hour, the month or the project.
kind: contract
area: business
when: You're bringing in an expert for their judgment, and not to fill a job.
not: They'll make something, like a website or a design. Use the [independent-contractor-agreement].
not: They're a friend of the company paid in a little stock. Use the [advisor-agreement].
sign: The consultant signs, and someone with authority signs for the company.
state: California, New Jersey, Massachusetts | presume that someone who works for you is an employee unless you can show three things, including that the work is outside your usual business.
law: How the IRS tells a contractor from an employee | IRS, Independent contractor (self-employed) or employee? | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
q: Hourly or monthly? | Hourly when nobody can say how much is needed. Monthly when the company wants someone on call. For a monthly fee, write down how many hours it covers and what happens to the ones not used.
q: Can a former employee be a consultant? | Yes, but it gets a second look from tax authorities, above all if they do the same work at the same desk. Change what they do and how they're managed.
with: independent-contractor-agreement, mutual-nda, statement-of-work
---
@ Who
client: Company | Pinnacle Grain Cooperative
client_address: Company's address | 700 Elevator Road, Salina, KS 67401 | long
contractor: Consultant | Renata Silva
contractor_address: Consultant's address | 45 Prospect Avenue, Lawrence, KS 66044 | long
date: Start date | 2027-02-15 | date
end: End date | 2027-08-15 | date
@ The advice
work: What the consultant will do | Review how grain is graded and stored at all four sites\nRecommend changes, with costs, in a written report by May 15\nHelp the managers put the approved changes in place | lines
contact: Who they'll report to | Walt Jensen, general manager
@ The pay
pay? Paid by | hour: The hour | *month: The month | project: The project
rate: Hourly rate | 175 | money
max: Hours a month, at most, without approval | 20 | number
fee: Monthly fee | 4500 | money
covers: Hours the monthly fee covers | 30 | number
total: Price for the project | 25000 | money
notice: Days' notice to end it early | 15 | number
cap: The most either side can owe | what the Company paid under this agreement | long
---
# Consulting agreement
This agreement starts on {date} and ends on {end}, unless it's ended sooner or extended in writing. It is between **{client}** of {client_address} (the **"Company"**) and **{contractor}** of {contractor_address} (the **"Consultant"**).
## The work {#work}
a) The Consultant will:
- {work}
b) The Consultant will do this personally, with the care an expert in the field would take, and will give honest opinions, including unwelcome ones.
c) The Consultant reports to {contact}. The Company decides what to do with the advice and is responsible for the result.
> Ask for something you can hold: a report, a plan, a set of numbers. Otherwise "advice" never quite ends.
## Pay {#pay}
[pay=hour] a) The Company pays {rate} for each hour worked, in tenths of an hour. The Consultant won't work more than {max} hours in a month without written approval.
[pay=month] a) The Company pays {fee} a month, which covers up to {covers} hours. Hours not used don't carry over. More hours need written approval, at the same rate per hour.
[pay=project] a) The Company pays {total} for all of the work: a third when this is signed, a third at the halfway point, and a third when it's finished.
b) The Consultant will send an invoice each month with a short description of the work. The Company will pay it within 30 days.
c) The Company will repay travel and other costs it approved in writing beforehand, at cost and with receipts.
## Who owns the results {#ownership}
a) When it has paid for them, the Company owns the reports and other things the Consultant makes for it under this agreement. The Consultant assigns to it all rights in them.
b) The Consultant keeps their own methods, templates and general know-how. The Company may use any that end up in the work, for good and free of charge.
+confidential
+whistleblower-notice
## Other clients {#others}
The Consultant may work for others. They'll tell the Company before taking work from a direct competitor on the same subject while this agreement is in force. They confirm that nothing they've signed stops them from doing this work.
+independent
+liability
## Ending it early {#ending}
a) Either party may end this agreement with {notice} days' written notice, or at once if the other breaks it seriously and doesn't fix that within 10 days of being told.
b) The Company then pays for the work done up to that day, and the Consultant hands over what's been made so far.
+disputes Kansas | the state courts in Saline County, Kansas
+general
+sign company | {client} | by
+sign consultant | {contractor}
`;
