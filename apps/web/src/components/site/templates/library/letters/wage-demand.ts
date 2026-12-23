export default String.raw`
slug: wage-demand
title: Demand for *unpaid wages*
name: Unpaid wages demand letter
also: final paycheck letter, unpaid overtime letter, letter to employer for unpaid wages, last paycheck demand, wage claim letter, withheld wages letter
use: Asks an employer for pay you've earned, with the hours, the sum, a date, and the law that can double it.
kind: letter
area: employment
when: A last paycheck never came, overtime wasn't paid, or money was taken out of your pay.
not: You worked for yourself and sent an invoice. Use the [demand-for-payment].
sign: You. Send a copy to yourself, and keep your own record of the hours.
state: Time runs out | after two years under federal law, or three if the employer knew. Some states give you longer.
state: California | a day's pay for every day that a last paycheck is late, for up to 30 days.
state: The last paycheck | is due on the last day in some states, and on the next payday in others.
state: A complaint is free | with the U.S. Labor Department's Wage and Hour Division, or your state's labor office. You don't need a lawyer or papers to file one.
law: Overtime: time and a half after 40 hours a week | 29 U.S.C. § 207 | https://www.law.cornell.edu/uscode/text/29/207
law: What's owed, the same again, and your lawyer's fees | 29 U.S.C. § 216(b) | https://www.law.cornell.edu/uscode/text/29/216
law: How long you have | 29 U.S.C. § 255 | https://www.law.cornell.edu/uscode/text/29/255
law: California's penalty for a late last paycheck | Cal. Labor Code § 203 | https://california.public.law/codes/labor_code_section_203
q: Can they fire me for asking? | Not lawfully. Federal law forbids punishing a worker for a wage complaint, and most states add their own penalties.
q: They say that I'm on salary. Do I still get overtime? | Maybe. A salary alone doesn't settle it. It depends on what you really do, and on how much you're paid.
q: What if they never gave me pay stubs? | Write down the hours as well as you can remember. When an employer kept no records, a court can go by a worker's honest estimate.
with: demand-for-payment, small-claims-statement, personnel-file-request, resignation-letter
---
@ You
me: Your name and address | Luis Ferreira\n940 Mission Street, Apartment 6\nSan Jose, CA 95112 | lines
signer: Who signs | Luis Ferreira
date: Date | 2027-08-09 | date
@ The employer
to: Name and address | Copper Kettle Kitchen, Inc.\nAttention: Owner or payroll\n12 Market Street\nSan Jose, CA 95113 | lines
job: Your job | line cook
from: First day | 2026-02-02 | date
until: Last day | 2027-07-23 | date
still? Do you still work there? | *no: No | yes: Yes
@ What's owed
list: Each unpaid item | Last paycheck, July 12 to 23: 80 hours at $24.00, $1,920.00\nOvertime, week of June 14: 9 hours at $36.00, $324.00\nOvertime, week of June 21: 11 hours at $36.00, $396.00 | lines
total: Total before taxes | 2640 | money
know: How you know | I have photos of the posted schedules, and texts asking me to stay late. | long
asked: How you've already asked | I texted the manager on July 26 and August 2, and was told that payroll was "looking into it." | long
@ Where
where? Where did you work? | *ca: California | other: Another state
@ What happens next
by: Pay by | 2027-08-20 | date
how: How to pay | by direct deposit to the same account as before, or by check to the address above | long
---
{me}
{date}
**By certified mail and email**
{to}
**Unpaid wages: {total}**
To whom it may concern:
[still=no] I worked for you as a {job} from {from} to {until}. I haven't been paid for all of it.
[still=yes] I've worked for you as a {job} since {from}. I haven't been paid for all of my work up to {until}.
### What I'm owed
- {list}
**Total, before taxes: {total}**
{know} {asked}
> Hours, rate, sum. If your hours changed each week, write one line for each week.
### What the law says
Federal law makes an employer who doesn't pay the minimum wage or overtime owe the unpaid amount, the same amount again, and the worker's lawyer's fees (29 U.S.C. § 216(b)).
[where=ca][still=no] California adds a day's pay for each day that a last paycheck is willfully late, for up to 30 days (Labor Code § 203). That clock is running.
Federal law also forbids punishing anyone for asking.
### What I'm asking
Please pay **{total}**, less the usual taxes, by **{by}**, {how}. Please send the pay stub with it.
If you think that a number is wrong, send me the time records for those weeks by the same day.
If I haven't been paid by then, I'll file a claim with the labor department, or in court, and ask for everything that the law adds.
> Cashing a check for part of it doesn't normally end your claim to the rest. Signing a "release" can, so read before you sign.
Sincerely,
+sign me | {signer}
Enclosed: copies of my records
`;
