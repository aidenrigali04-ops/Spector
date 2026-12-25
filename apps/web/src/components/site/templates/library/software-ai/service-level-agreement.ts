export default String.raw`
slug: service-level-agreement
title: *Service level* agreement
name: Service level agreement (SLA)
also: SLA, uptime agreement, support agreement, service credits schedule
use: Puts numbers on a promise: how often a service is up, how fast you answer, and what you owe when you miss.
kind: contract
area: business
when: A customer depends on your service and wants more than "we'll do our best".
not: There's no main contract yet. Sign the [saas-agreement] or the [master-services-agreement] first, then attach this.
sign: The same people who signed the main agreement.
law: A customer may cap what's owed for a breach in advance, if the amount is reasonable | U.C.C. § 2-718 | https://www.law.cornell.edu/ucc/2/2-718
q: What does 99.9 percent mean in real life? | About 43 minutes down in a 30-day month. 99.5 percent allows about three and a half hours, and 99.99 percent about four minutes. Every extra 9 costs a lot more to keep.
q: Are credits the only thing a customer gets? | For ordinary misses, usually yes. That's why this one lets the customer leave after several bad months: a credit doesn't help if the service never works.
with: saas-agreement, master-services-agreement
---
@ Who
provider: Provider | Northlight Hosting, LLC
customer: Customer | Cedar County Library District
main: Main agreement | the hosting agreement dated January 12, 2027 | long
date: Start date | 2027-02-01 | date
@ Uptime
service: What it covers | the library's catalog, its website and the sign-in system for both | long
uptime: Share of each month it will be up, in percent | 99.9
window: When maintenance happens | Sundays from 2 a.m. to 5 a.m. Central time
ahead: Days' notice before maintenance | 5 | number
@ Support
hours: When people answer | 8 a.m. to 6 p.m. Central time, Monday to Friday | long
reach: How to reach them | help@example.com, or (555) 010-0144 for an outage at any hour | long
a1: Minutes to answer an outage | 30 | number
f1: Hours to fix an outage | 4 | number
a2: Hours to answer a serious problem | 2 | number
f2: Hours to fix a serious problem | 24 | number
a3: Business days to answer anything else | 2 | number
f3: Business days to fix anything else | 10 | number
@ When it falls short
c1: Credit for a month just under the line, in percent | 10 | number
c2: Credit for a month under 99 percent, in percent | 25 | number
c3: Credit for a month under 95 percent, in percent | 50 | number
bad: Bad months in a year before the customer can leave | 3 | number
---
# Service level agreement
This agreement starts on {date} and is part of {main} between **{provider}** (the **"Provider"**) and **{customer}** (the **"Customer"**). If the two disagree about service levels, this one decides.
## What's covered {#covered}
This agreement covers {service} (the **"Service"**).
## Uptime {#uptime}
a) The Service will be up at least {uptime} percent of every calendar month.
b) It counts as down when most of the Customer's users can't sign in or can't use a main feature, from the moment the Provider's own monitoring or the Customer's report shows it until it works again.
c) These don't count as downtime: maintenance under {#maintenance}, a failure of the Customer's own equipment or internet, and something the Customer did after being told not to.
> In a 30-day month, 99.9 percent allows about 43 minutes down, 99.5 percent about three and a half hours, and 99.99 percent about four minutes.
## Maintenance {#maintenance}
The Provider does planned maintenance {window}, and tells the Customer {ahead} days ahead. An urgent security fix can't always wait. The Provider will then give as much notice as it can.
## Getting help {#support}
a) People answer {hours}. Reach them at {reach}.
b) The Customer says how serious a problem is. The Provider may suggest a different level and will explain why.
|| How serious | What it means | An answer within | A fix or a workaround within
| Outage | Nobody can use the Service, or data is at risk | {a1} minutes, day or night | {f1} hours
| Serious | A main feature fails and there's no way around it | {a2} working hours | {f2} working hours
| Everything else | Something is wrong, but work goes on | {a3} business days | {f3} business days
c) A promise to answer means a person who can work on it, and not an automatic message.
d) During an outage, the Provider sends news at least every hour until it's over.
## Credits {#credits}
a) If a month falls short, the Customer gets a credit against the next invoice:
|| The Service was up | Credit, as a share of that month's fee
| Less than {uptime} percent of the month | {c1} percent
| Less than 99 percent | {c2} percent
| Less than 95 percent | {c3} percent
b) The Customer asks for the credit within 30 days after the month ends. The Provider pays it in money if there is no next invoice.
c) Except for {#leaving}, a credit is all the Customer gets for downtime, unless the Provider caused it on purpose or through serious carelessness.
> A credit won't make up for a lost day. Its real job is to make the outage cost the provider something.
## Leaving after bad months {#leaving}
If the Service falls short in {bad} months out of any 12, or is up less than 95 percent of any one month, the Customer may end the main agreement with 30 days' written notice. It then gets back any fees it paid for the time left.
## Reports {#reports}
a) By the 10th of each month, the Provider sends the uptime and the answer times for the month before.
b) Within five business days after an outage, it sends a short explanation: what happened, how long it lasted, and what will stop it from happening again.
> Ask for the explanation every time. It tells you more about a provider than the percentage does.
## Changes {#changes}
This agreement can be changed only in writing, signed by both parties. Everything else in the main agreement stays the same.
+sign provider | {provider} | by
+sign customer | {customer} | by
`;
