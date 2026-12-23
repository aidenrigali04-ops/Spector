export default String.raw`
slug: retainer-agreement
title: *Retainer* agreement for services
name: Retainer agreement for services
also: monthly retainer contract, agency retainer agreement, marketing retainer, ongoing services agreement, virtual assistant contract, bookkeeping contract, SEO contract, IT support contract, marketing agency contract
use: A client pays a set amount each month and gets a set amount of a professional's time.
kind: contract
area: business
when: A client wants you on hand every month for marketing, design, bookkeeping or IT.
not: You're a lawyer. Use the [engagement-letter-hourly], because client money has its own rules.
not: You're doing one project. Use the [independent-contractor-agreement].
sign: The provider signs, and someone with authority signs for the client.
state: Many states | have rules on contracts that renew by themselves, mostly to protect consumers. This one renews monthly and either side can stop it with notice.
law: Electronic signatures count | 15 U.S.C. § 7001 | https://www.law.cornell.edu/uscode/text/15/7001
q: Do unused hours roll over? | Usually not, or only for a month. Otherwise the client builds up a pile of hours and asks for all of them in the same busy week.
q: How do I raise my price? | With notice, as this agreement allows. A client who has to agree to a new contract each time will put it off.
with: master-services-agreement, statement-of-work, consulting-agreement
---
@ Who
provider: Provider | Birchbark Bookkeeping
client: Client | Harborview Dental Group, P.C.
date: Start date | 2027-02-01 | date
@ Each month
work: What's covered | Record and match all bank and card transactions\nSend invoices and follow up on late ones\nRun payroll twice a month\nSend a one-page summary by the 10th | lines
hours: Hours covered | 18 | number
fee: Monthly fee | 1450 | money
extra: Rate for more hours | 90 | money
roll? Unused hours | *lost: Don't carry over | one: Carry over for one month
@ The rules
reply: Answers questions within | one business day
least: Months to start with | 3 | number
notice: Days' notice to stop | 30 | number
cap: The most either side can owe | what the Client paid in the last six months | long
---
# Retainer agreement
This agreement starts on {date}. It is between {provider} (the **"Provider"**) and {client} (the **"Client"**).
## What's covered each month {#work}
a) Each month the Provider will:
- {work}
b) The monthly fee covers up to {hours} hours. {roll=lost:Hours not used in a month don't carry over.}{roll=one:Hours not used in a month can be used in the next one, and then they're gone.}
c) The Provider will answer messages within {reply}, and will tell the Client when three quarters of the month's hours are used.
> List the regular work. Then "can you also" has somewhere to go: extra hours, or a new project.
## The fee {#fee}
a) The Client pays {fee} on the first day of each month, in advance.
b) More hours cost {extra} each. The Provider will ask before using them.
c) If a payment is 10 days late, the Provider may stop work until it's paid.
d) The Provider may change the fee once a year, with 60 days' written notice.
> Paid in advance is the point of a retainer. The client is buying a place in your week.
## What the Client does {#client}
The Client will give the Provider the access, records and decisions the work needs, on time. If something is late or wrong because the Client didn't, that isn't the Provider's fault.
## Who owns what {#ownership}
What the Provider makes for the Client belongs to the Client once that month is paid for. The Provider keeps its own tools and templates, and the Client may go on using any that are part of the work.
+confidential
## How long {#term}
a) This agreement runs for at least {least} months. After that it goes on month by month.
b) Either party may stop it with {notice} days' written notice after those first months, or at any time if the other breaks it seriously and doesn't fix that within 10 days of being told.
c) When it ends, the Provider will hand over the Client's records and passwords within 10 days, and help someone new take over for up to two hours at no charge.
## Independent contractor {#independent}
The Provider is an independent contractor, pays its own taxes, may work for others, and can't sign anything for the Client.
+liability
+disputes Michigan | the state courts in Grand Traverse County, Michigan
+general
+sign provider | {provider} | by
+sign client | {client} | by
`;
