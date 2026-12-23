export default String.raw`
slug: option-exercise-notice
title: Stock option *exercise* notice
name: Stock option exercise notice
also: notice of exercise, exercise stock options form, option exercise agreement, early exercise notice, buy my stock options after leaving, ISO exercise form
use: Tells the company that you're buying the shares behind your options, with the count, the price and how you'll pay.
kind: form
area: business
when: You have vested options, and you've decided to buy.
not: You're the company giving options. Use the [stock-option-grant].
not: You're getting shares as pay, with no price. That's an [rsu-agreement].
sign: The option holder. The company signs to say that it has it.
state: California and other high-tax states | tax the gain as pay too. Work out both before you sign.
law: When a stock option gets better tax treatment | 26 U.S.C. § 422 | https://www.law.cornell.edu/uscode/text/26/422
law: Tax on shares bought before they vest | 26 U.S.C. § 83 | https://www.law.cornell.edu/uscode/text/26/83
law: What each kind of option costs in tax | IRS, Topic 427 | https://www.irs.gov/taxtopics/tc427
q: I'm leaving. How long do I have? | Often 90 days from your last day, then they're gone. Look at your grant today.
q: Will I owe tax when I buy? | On ordinary options, yes, on the gap between your price and today's value, as if it were pay. On incentive options, maybe, through the alternative minimum tax.
q: Is it worth it? | Ask a tax adviser before, not after. You'd be paying cash for shares you may not be able to sell for years, or ever.
with: stock-option-grant, stock-option-plan, 83b-election, stock-transfer
---
@ You
holder: Your name | Wren Castillo
holder_at: Your address and email | 1450 Valencia Street, San Francisco, CA 94110, wren.castillo@mail.example
date: Date | 2027-08-16 | date
@ The options
company: Company | Fathom Robotics, Inc.
plan: Plan | 2025 Equity Incentive Plan
grant: Date of the grant | 2025-08-04 | date
kind? Kind of option | *iso: Incentive stock option (ISO) | nso: Ordinary option (NSO)
all: Options that have vested | 12,000
@ What you're buying
buy: Shares you're buying | 6,000
price: Price for each share | $0.38
total: Total price | 2280 | money
early? Are any of them not vested yet? | *no: No | yes: Yes, my plan allows it
pay: How you're paying | bank transfer on the same day
value: Value of a share now, from the company | $1.15
---
# Stock option exercise notice
**To:** {company}
**From:** {holder}, {holder_at}
**Date:** {date}
### What I'm doing
**I'm using my option to buy {buy} shares of common stock**, under the {plan} and my grant dated {grant}.
|| What | Details |
| Kind of option | {kind=iso:Incentive stock option}{kind=nso:Nonstatutory stock option} |
| Vested so far | {all} |
| Buying now | {buy} |
| Price for each share | {price} |
| **Total** | **{total}** |
| How I'm paying | {pay} |
> Ask the company for the latest 409A value before you send this. The tax depends on it, and it changes about once a year.
### Tax
[kind=iso] a) This is an incentive stock option. No regular income tax is due today, but the gap between {price} and {value} a share counts for the alternative minimum tax.
[kind=iso] b) To keep the better tax rate, I have to hold the shares for two years from the grant and one year from today. If I sell sooner, I'll tell the company within 30 days.
[kind=nso] a) The gap between {price} and {value} a share is taxed as pay. I'll pay the tax that the company has to withhold, before it gives me the shares.
[kind=nso] b) If I'm no longer an employee and never was one, I'll pay the tax myself.
[early=yes] c) Some of these shares haven't vested. The company can buy them back at my price if I leave. **I have 30 days from today to send the IRS a Section 83(b) election**, and nobody can extend that.
### What I understand
a) I've read the plan, the grant, and what the company has told me about its business.
b) I'm buying for myself, not to sell on. The shares haven't been registered with the SEC. I may not be able to sell them for a long time, and they may end up worth nothing.
c) The company, and sometimes others, can have the first chance to buy if I want to sell. I can't sell for up to 180 days after a public offering.
d) Any agreement that the plan makes shareholders sign, I'll sign.
e) I've talked to my own tax adviser, or decided not to.
> Point b is true of most start-ups. Pay with money that you can afford to lose.
+sign option_holder | {holder}
### Received by the company
The company has received this notice and {total}.
+sign company | {company} | by
`;
