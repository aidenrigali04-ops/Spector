export default String.raw`
slug: non-compete-sale-of-business
title: *Noncompete* for the sale of a business
name: Noncompete for the sale of a business
also: covenant not to compete, seller non-compete agreement, restrictive covenant, business sale noncompete
use: The person selling a business promises not to open a rival one nearby for a while.
kind: contract
area: business
when: You're buying a business and part of what you're paying for is that the old owner won't take the customers back.
not: You want to stop an employee from joining a rival. Use the [non-compete-agreement], which is far more limited.
sign: The person who sold the business signs, personally and not only for their company. So does the buyer.
state: California, Minnesota, North Dakota, Oklahoma | ban most noncompetes, but allow a reasonable one from someone selling a business.
state: Every state | will ask whether the time, the area and the kind of work are no more than the buyer needs.
law: Minnesota's ban, and its exception for a sale | Minn. Stat. § 181.988 | https://www.revisor.mn.gov/statutes/cite/181.988
q: How long can it last? | Three to five years is commonly upheld when a business is sold, longer than for an employee, because the seller was paid for it. Tie the area to where the customers really are.
q: Does it need a price of its own? | It helps. Tax is worked out separately on what's paid for the promise, and a court is happier when it can see something was paid.
with: asset-purchase-agreement, stock-purchase-agreement, non-compete-agreement
---
@ Who
buyer: Buyer | Vega Coffee Company, LLC
seller: Person who sold the business | Theo Brandt
business: The business | a coffee roastery and café called Highline Coffee, at 88 South Broadway, Denver, Colorado
sold: Date of the sale | 2027-05-14 | date
@ The promise
kind: What they won't do | roast coffee for sale, or run a café or coffee shop
where: Where | within 10 miles of 88 South Broadway
years: For how many years | 3 | number
paid: What was paid for this promise | 30000 | money
---
# Noncompete agreement
On {sold}, {buyer} (the **"Buyer"**) bought {business} (the **"Business"**), which {seller} (the **"Seller"**) owned and ran. This agreement is part of that sale.
## Why {#why}
The Buyer paid for the Business's customers and good name as well as its equipment. Those would be worth much less if the Seller could compete for them. {paid} of the price was paid for these promises, and the Seller agrees that's fair.
> A court will look for a reason. This paragraph gives it one.
## What the Seller won't do {#promise}
For {years} years from {sold}, the Seller won't, {where}, alone or with others, as an owner, employee, lender or adviser:
a) {kind}; or
b) let their name be used by anyone who does.
Anywhere, for the same time, the Seller won't:
c) ask a customer or supplier of the Business to buy from, or sell to, someone else in its place; or
d) hire its employees, or encourage them to leave, except someone who answers a public advertisement.
## What the Seller may still do {#allowed}
The Seller may own up to 2% of a company whose shares are publicly traded, work in any other line of business, and do what's listed here: ______________________________.
## Secrets {#secrets}
The Seller will keep the Business's recipes, prices, customer lists and other private information private for as long as they stay private.
## If it's broken {#remedies}
a) The Seller agrees that money may not make up for a breach, and that the Buyer may ask a court to stop one. If a court finds one, the {years} years are extended by the time it went on.
b) If a court finds any limit here longer or wider than the law allows, it should cut it down to what's allowed and enforce that.
> Some states won't trim a promise that goes too far; they throw it out. Ask only for what you'd need.
+law Colorado | the state courts in Denver, Colorado
+general
+sign seller | {seller}
+sign buyer | {buyer} | by
`;
