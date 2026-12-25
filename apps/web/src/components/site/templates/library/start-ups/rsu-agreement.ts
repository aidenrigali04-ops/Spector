export default String.raw`
slug: rsu-agreement
title: Restricted *stock unit* agreement
name: Restricted stock unit (RSU) agreement
also: RSU grant, RSU award agreement, restricted stock units, double trigger RSU, equity award agreement
use: Promises someone shares later, once they've stayed a while and, in a private company, once the shares can be sold.
kind: contract
area: employment
when: Your shares are worth enough that paying for options would cost people real money.
not: The company is young and its shares are cheap. The [stock-option-grant] or the [founder-stock-purchase] usually means less tax.
sign: The company and the person. The board approves it first, under a stock plan that allows units.
state: California | taxes units by where the person worked while they were being earned, even if they've moved away since.
law: Giving shares to people who work for you | 17 C.F.R. § 230.701 | https://www.law.cornell.edu/cfr/text/17/230.701
law: Why the delivery dates are so strict | 26 U.S.C. § 409A | https://www.law.cornell.edu/uscode/text/26/409A
q: Is there tax when it's granted? | No. The shares are taxed as pay on the day they're delivered, at what they're worth that day, even if nobody can sell them yet.
q: Can I file an 83(b) election? | No. That's for real shares that can be taken back. A unit is only a promise, so there's nothing to elect on.
q: Why two conditions? | In a private company, time alone would hand someone a tax bill on shares nobody will buy. The second condition waits for a sale or a public offering.
with: stock-option-plan, stock-option-grant, 83b-election, board-consent
---
@ Who
company: Company | Northbeam Labs, Inc.
company_is: State and type of company | a Delaware corporation
person: Who gets the units | Imani Castellanos
plan: Name of the stock plan | the 2026 Stock Plan
date: Grant date | 2027-02-01 | date
@ Earning them
units: Number of units | 12000 | number
from: Date the clock starts | 2027-01-04 | date
schedule: How time earns them | a quarter on the first anniversary of that date, then a sixteenth every three months | long
second? What else has to happen | *both: A sale or a public offering, too | time: Nothing. Time is enough
years: Years before unearned units run out | 7 | number
---
# Restricted stock unit agreement
**{company}**, {company_is} (the **"Company"**), grants **{person}** {units} restricted stock units (the **"Units"**) on {date} under {plan} (the **"Plan"**). The Plan's terms are part of this agreement and win if the two disagree.
## What a unit is {#unit}
Each Unit is a promise to deliver one share of the Company's common stock once it's earned. Until then it isn't a share: it has no vote and pays no dividends, and nothing has to be paid for it.
## Earning them {#earning}
a) **Time.** The clock starts on {from}. While {person} keeps working for the Company, they meet the time condition for {schedule}.
[second=both] b) **A sale or a public offering.** A Unit is earned only when the time condition has been met and, within {years} years of the grant date, the Company is sold or its shares start trading publicly. Units that have met the time condition when {person} leaves stay open until then.
[second=time] b) A Unit is earned as soon as the time condition is met.
c) When {person} stops working for the Company for any reason, Units that haven't met the time condition end, without payment.
[second=both] d) Units that aren't earned within {years} years of the grant date end.
> {second=both:This is a double trigger. A merger only counts as a sale if the old owners lose control and get cash or tradable shares, so check how the Plan puts it.}{second=time:With time alone, tax falls due as each batch is earned. That suits a public company. In a private one, people may owe tax on shares they can't sell.}
## Getting the shares {#delivery}
The Company will deliver a share for each earned Unit within 30 days, and never later than March 15 of the year after it was earned.
> The March 15 date keeps the Units outside a tax rule, section 409A, whose penalty is an extra 20%.
## Tax {#tax}
a) The value of the shares on the day they're delivered is pay. The Company has to withhold tax on it.
b) The Company may do that by keeping back some of the shares, by selling some for {person}, or by taking cash or wages.
c) The Company hasn't given {person} tax advice. They should ask their own adviser.
## Limits on the shares {#limits}
Shares from a private company can't be freely sold. {person} accepts the Plan's limits on transfers, the Company's right to buy first, and a wait of up to 180 days after a public offering. The Units themselves can't be sold or given away, except by a will or the law of inheritance.
## Not a promise of a job {#job}
Nothing here is a promise to keep employing {person}, or changes either side's right to end the work at any time.
+general
+law Delaware | the state and federal courts in New Castle County, Delaware
+sign company | {company} | by
+sign employee | {person}
`;
