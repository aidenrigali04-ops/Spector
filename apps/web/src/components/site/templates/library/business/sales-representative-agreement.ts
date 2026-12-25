export default String.raw`
slug: sales-representative-agreement
title: *Sales representative* agreement
name: Sales representative agreement
also: independent sales rep agreement, commission agreement, commission sales contract, manufacturer's rep agreement, sales agent agreement
use: An independent rep sells your products for a commission, in a territory you agree on.
kind: contract
area: business
when: You make something and want an independent rep to sell it to shops or companies.
not: The rep is your employee. Use the [offer-letter] with a [commission-plan].
not: They'll buy your goods and resell them. Use the [distribution-agreement].
sign: Both sides sign before the rep starts. Some states ask for the commission terms in writing and a signed copy for the rep.
state: Most states | have a law that protects sales reps. Many ask for commissions to be paid within 30 days or so after the contract ends, and some give double or triple damages when they aren't.
law: How the IRS tells a contractor from an employee | IRS, Independent contractor (self-employed) or employee? | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
q: When is a commission earned? | When this agreement says so: here, when the customer pays. If a contract says nothing, a rep can argue it was earned the day the order came in.
q: What about sales after the rep leaves? | Say it now. This agreement pays for orders already placed, and for ones from customers the rep was working on, for a set time.
with: commission-plan, referral-agreement, distribution-agreement
---
@ Who
company: Company | Bluestem Milling Company
rep: Representative | Coastal Pantry Reps, LLC
date: Start date | 2027-04-01 | date
@ What and where
products: Products | stone-ground flours and baking mixes
territory: Territory | Washington, Oregon and Idaho
exclusive? In that territory the rep is | *only: The only rep | one: One of several reps
house: Customers the company keeps for itself | Cascade Natural Grocers
@ The commission
rate: Commission, as a percentage | 8 | number
day: Day of the month commissions are paid | 15 | number
tail: Days of sales after the end that still count | 90 | number
goal: Sales expected in the first year | 200000 | money
notice: Days' notice to end it | 30 | number
---
# Sales representative agreement
This agreement starts on {date}. {company} (the **"Company"**) appoints {rep} (the **"Rep"**) to find buyers for its {products} (the **"Products"**) in {territory} (the **"Territory"**).
## The appointment {#appointment}
a) {exclusive=only:The Rep is the Company's only representative in the Territory. The Company won't appoint another there while this agreement is in force.}{exclusive=one:The Company may appoint others in the Territory.}
b) The Company keeps these customers for itself, and pays no commission on them: {house}.
c) The Rep won't sell products that compete directly with the Products without the Company's written consent.
## What the Rep does {#rep}
a) The Rep will visit and call on buyers, send the Company their orders, and tell it what it learns about the market.
b) Orders are at the Company's prices and terms. Only the Company can accept one, and it may turn one down for a good reason.
c) The Rep aims for sales of {goal} in the first year. Missing that isn't a breach, but the Company may then end {exclusive=only:the Rep's exclusive right}{exclusive=one:this agreement} with 30 days' notice.
> {exclusive=only:An exclusive territory with no goal can leave you with a rep who does nothing and a market nobody else may touch.}{exclusive=one:Say how you'll decide which rep gets credit when two of them call on the same buyer.}
## What the Company does {#company}
The Company will supply samples and price lists free of charge, fill the orders it accepts promptly, send the Rep a copy of every order from the Territory, and give 30 days' notice of price changes.
## Commission {#commission}
a) The Company pays the Rep {rate}% of what customers in the Territory actually pay for the Products, not counting tax, shipping, discounts and returns.
b) A commission is earned when the customer pays. It's due on the {day}th of the next month, with a statement of each sale it covers.
c) If a customer later returns goods or gets a refund, the Company may take back that part of the commission.
d) The Rep may have an accountant check the Company's records of these sales once a year. If the Rep was underpaid by more than 5%, the Company pays for the check.
> "Actually pay" protects the company from paying commission on bad debts. "Every order from the Territory" protects the rep from being cut out.
## The Rep's own business {#independent}
The Rep is an independent business. It sets its own hours and routes, pays its own costs, taxes and insurance, and can't sign contracts or make promises for the Company.
+confidential
## Ending it {#ending}
a) Either party may end this agreement with {notice} days' written notice, or at once if the other breaks it seriously and doesn't fix that within 10 days of being told.
b) After it ends, the Company still pays commission on orders placed before the end, and on orders placed within {tail} days after it by customers the Rep was working on and had named in writing before it ended.
c) The Company will send a last statement and payment within 30 days after the last of those customers pays, or sooner if the law asks.
d) The Rep will return samples and price lists.
+disputes Washington | the state courts in King County, Washington
+general
+sign company | {company} | by
+sign representative | {rep} | by
`;
