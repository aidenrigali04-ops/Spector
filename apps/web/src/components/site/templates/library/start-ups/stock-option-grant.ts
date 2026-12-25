export default String.raw`
slug: stock-option-grant
title: Stock option *grant*
name: Stock option agreement
also: option agreement, notice of stock option grant, option grant letter, ISO agreement, NSO agreement
use: Gives one person the right to buy a set number of shares at today's price, earned over time.
kind: contract
area: business
when: The board has approved an option for an employee, advisor or contractor under your stock plan.
not: You don't have a plan yet. Start with the [stock-option-plan].
sign: An officer signs for the company and the person receiving the option signs. Attach a copy of the plan.
state: Every state | has its own exemption for employee stock. California's also asks for a short notice after the first grant there.
law: What makes an option an "incentive stock option" | 26 U.S.C. § 422 | https://www.law.cornell.edu/uscode/text/26/422
law: The federal exemption, and the duty to hand over the plan | 17 C.F.R. § 230.701 | https://www.law.cornell.edu/cfr/text/17/230.701
q: Do I owe tax when I get the option? | No, not if the price is at least what a share is worth that day. Tax comes when you exercise or sell, and how much depends on the kind of option.
q: What happens if I leave? | You keep the part you've earned, but only for a limited time, usually three months, and you have to pay for the shares within it.
with: stock-option-plan, board-consent, offer-letter, option-exercise-notice
---
@ Who
company: Company's full name | Tidewater Robotics, Inc.
plan: Name of the stock plan | 2027 stock plan
holder: Person receiving the option | Daniel Osei
@ The option
granted: Date the board approved it | 2027-06-15 | date
kind? Kind of option | *iso: Incentive stock option (employees only) | nso: Nonqualified stock option
shares: Number of shares | 60000 | number
price: Price for each share | $0.12
expires: Date it expires | 2037-06-14 | date
@ Earning it
start: Day the clock starts | 2027-06-01 | date
schedule? Earned over | *four: Four years, with nothing for the first year | monthly: Two years, in equal parts each month
early? If the company is sold and they're let go | *no: Nothing extra is earned | yes: All of it is earned
---
# Stock option agreement
**{company}** (the **"Company"**) grants **{holder}** (the **"Holder"**) an option to buy shares of its common stock (the **"Option"**) under its {plan} (the **"Plan"**). The Plan is part of this agreement and wins if the two differ.
## The option {#terms}
|| Term | This option
| Granted on | {granted}
| Kind | {kind=iso:Incentive stock option, as far as tax law allows}{kind=nso:Nonqualified stock option}
| Number of shares | {shares}
| Price per share | {price}
| Clock starts | {start}
| Expires | {expires}, or sooner under {#leaving}
> Check that the number, price and date match the board's resolution exactly. A mismatch is hard to repair later.
## Earning it {#vesting}
a) {schedule=four:A quarter of the shares is earned one year after the clock starts. After that, 1/48 of the shares is earned each month, until all are.}{schedule=monthly:1/24 of the shares is earned each month after the clock starts, until all are.}
b) Shares are earned only while the Holder is an employee, director or consultant of the Company (**"in service"**).
[early=yes] c) If the Company is sold and, within 12 months after, the Holder is let go without cause, everything not yet earned is earned on that day.
## Using it {#exercise}
a) The Holder may buy any shares they've earned by sending the Company a signed notice, the price, and any tax the Company must withhold.
b) The Company will record the shares in the Holder's name promptly, if it can lawfully do so.
c) The Holder has no vote or dividend on a share until it's been bought.
## When service ends {#leaving}
Shares not yet earned are lost when the Holder's service ends. Earned ones can be bought for as long after that as the Plan allows. If service ends for cause, the whole Option ends at once.
> The deadline people miss. Put it in writing again on the day someone leaves.
## Limits on the shares {#limits}
a) The Option can't be sold, pledged or given away, except by will or inheritance.
b) Before selling shares bought with it, the Holder must offer them to the Company on the same terms. The Company, or someone it names, has 30 days to accept. This ends when the Company's shares are first sold to the public.
c) If the Company goes public, the Holder won't sell for up to 180 days, if its officers and directors must do the same.
d) If the board and holders of most of the common stock approve a sale of the Company, the Holder will go along with it on the same terms as other holders of common stock.
## Taxes {#taxes}
a) {kind=iso:The Option is meant to be an incentive stock option. To keep that treatment the Holder must not sell the shares within two years after the grant or one year after buying them, and must tell the Company if they do. Buying the shares may still trigger the alternative minimum tax.}{kind=nso:When the Holder buys shares, the difference between their value and the price is taxed as pay, and the Company must withhold on it if the Holder is an employee.}
b) The Company believes the price is at least what a share was worth on the day of the grant, but doesn't promise that the IRS will agree.
c) The Holder should talk to their own tax adviser and isn't relying on the Company's advice.
## No promise of a job {#job}
This agreement doesn't promise the Holder work for any length of time. Service can end at any time, subject to any other written agreement.
## What the Holder confirms {#confirms}
The Holder has received and read the Plan, is taking the Option for themselves, and knows that shares of a private company may be worth nothing and may be impossible to sell.
+law
+general
+sign company | {company} | by
+sign holder | {holder}
`;
