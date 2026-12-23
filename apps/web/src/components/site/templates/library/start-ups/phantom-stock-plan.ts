export default String.raw`
slug: phantom-stock-plan
title: *Phantom stock* agreement
name: Phantom stock agreement
also: phantom equity agreement, phantom shares, shadow stock plan, stock appreciation rights, SAR agreement, profits interest alternative, LLC employee equity
use: Pays a key person as if they owned a piece of the company, without giving them shares, votes or a tax bill today.
kind: contract
area: business
when: You want someone to share in the value they build, and you run an LLC or a family company where real shares don't fit.
not: You're a start-up that investors will fund. People will expect the [stock-option-grant].
not: You want to offer it to most of the staff. That can turn it into a pension plan under federal law. Ask a lawyer.
sign: The company and the person, after the owners approve it.
state: Every state | treats the payout as wages. Some make you pay it within days after someone leaves.
law: Dates and events that can trigger a payment | 26 C.F.R. § 1.409A-3 | https://www.law.cornell.edu/cfr/text/26/1.409A-3
law: What goes wrong if you change them | 26 U.S.C. § 409A | https://www.law.cornell.edu/uscode/text/26/409A
q: When is it taxed? | When it's paid, as ordinary pay. Nothing's due when the units are given or when they vest, if the payment dates are fixed the way this does it.
q: What's the difference from options? | Options cost money to use, and turn into shares. These cost nothing, turn into cash, and never make anyone an owner.
q: Where does the money come from? | The company. That's the catch: put the likely payout in your budget long before a sale.
with: stock-option-grant, offer-letter, membership-interest-purchase, employee-confidentiality-agreement
---
@ Who
company: Company | Blackwater Millwork, LLC
person: Person | Teodor Lindh
job: Their job | general manager
date: Date | 2027-01-04 | date
@ The units
units: Units given | 5,000
whole: Units that stand for the whole company | 100,000
kind? What a unit is worth | *growth: Only growth from today | full: The full value
start: Value of the whole company today | 4200000 | money
@ Vesting
vest: How it vests | 20 percent on January 4 of each year from 2028 to 2032
sale? If the company is sold first | *all: Everything vests | some: Only what has vested counts
@ Payment
fixed: If there's no sale by this date, it's paid out then | 2034-01-04 | date
how: How the value is worked out without a sale | an independent appraiser, chosen by the company and paid by it | long
---
# Phantom stock agreement
**{company}** (the **"Company"**) gives **{person}**, its {job}, the units below. This is dated {date}.
## What you get {#units}
a) You get **{units} units**. Each one stands for 1/{whole} of the Company's value.
[kind=growth] b) The Company is worth {start} today. **A unit pays its part of any growth above that**, and nothing if there isn't any.
[kind=full] b) A unit pays its part of the Company's **full value** on the day it's paid.
c) **A unit isn't a share.** You don't own part of the Company, vote, get profits, or have a say in what it does.
> Say the percentage out loud when you hand this over: "This is 5 percent of the growth." People can't value 5,000 of something.
## Vesting {#vesting}
a) Your units vest {vest}, if you still work here on each date.
b) {sale=all:If the Company is sold while you work here, all of your units vest.}{sale=some:If the Company is sold, only the units that have vested by then are paid.}
c) If you die or can't work because of a disability, the next year's units vest.
## When it's paid {#paid}
a) Vested units are paid once, on the **first** of these:
i) A sale of the Company, meaning a sale of most of its ownership or nearly all of what it owns.
i) {^fixed}.
b) If you leave before then, you keep the units that have vested, and they're paid at the same time as everyone else's.
c) Nobody can move these dates, sooner or later, except as the tax law allows.
> The dates are fixed for a reason. Under section 409A, a payment "when we feel like it" brings a 20 percent extra tax, and your key person pays it.
## How it's worked out {#value}
a) **In a sale,** the value is what the owners really get, after debts and costs. You're paid on the same dates and terms as the owners, but never later than five years after the sale.
b) **On {fixed},** the value is set by {how}, and the Company pays within 60 days.
c) The Company takes out taxes, as with any pay.
## Losing them {#lose}
You lose all of your units, vested or not, if you steal from the Company, commit a serious crime against it, or badly break your promises to keep its secrets.
## If the Company changes {#change}
If owners put in new money, take out more than the usual profits, or split the Company up, it adjusts your units fairly, so that you're neither better nor worse off.
## The fine print {#print}
a) This is a promise to pay, and nothing has been set aside for it. If the Company fails, you're one of the people it owes.
b) You can't sell, pledge or give away your units. If you die, they go to your estate.
c) This isn't a promise of a job.
d) Both sides mean this to follow section 409A of the tax code, and it's read that way.
+law Pennsylvania | the state courts in Lancaster County, Pennsylvania
+general
+sign company | {company} | by
+sign team_member | {person}
`;
