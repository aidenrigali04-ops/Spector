export default String.raw`
slug: partnership-agreement
title: *Partnership* agreement
name: Partnership agreement
also: general partnership agreement, business partnership contract, 50/50 partnership, small business partnership
use: Two or more people run a business together without forming a company, and agree on money, work and endings.
kind: contract
area: business
when: You're already in business with someone. In most states that's a partnership, whether you meant it or not.
not: You'd rather your house weren't at risk for the business's debts. Form an LLC and use the [llc-operating-agreement].
sign: Every partner signs. No witness or notary. Many counties want the partnership's trade name registered.
state: Most states | follow a version of the Uniform Partnership Act. Without an agreement, partners share profits equally, whatever they put in.
law: How partnerships are taxed | 26 U.S.C. § 701 | https://www.law.cornell.edu/uscode/text/26/701
law: Partnerships file their own yearly return, Form 1065 | IRS, About Form 1065 | https://www.irs.gov/forms-pubs/about-form-1065
q: Am I really liable for my partner's mistakes? | In a general partnership, yes. Each partner can sign for the business, and each can be made to pay all of its debts from personal money. That's the strongest reason to form an LLC.
q: Do we need to register a partnership? | Usually not to exist, but you'll need a tax number, a local license, and often a registered trade name.
with: llc-operating-agreement, buy-sell-agreement, founders-agreement
---
@ The business
name: Name of the partnership | Two Rivers Landscaping
business: What it does | design, plant and look after gardens
state: State it works in | Pennsylvania
date: Start date | 2027-03-01 | date
@ The partners
p1: First partner | Owen Castellano
p1_in: What the first partner puts in | $8,000 in cash
p1_share: First partner's share of profits, as a percentage | 50 | number
p2: Second partner | Beth Nakamura
p2_in: What the second partner puts in | A truck and trailer worth $8,000
p2_share: Second partner's share of profits, as a percentage | 50 | number
@ Money and decisions
draw: What each partner can take each month | 3000 | money
limit: Spending that needs both, from | 1000 | money
bank: Bank | Riverbend Savings Bank
---
# Partnership agreement
{p1} and {p2} (the **"Partners"**) are starting a business together on {date} in {state} to {business}. They'll call it {name} (the **"Partnership"**).
> There's no wall between this business and your own money. If a customer sues it and wins, your savings are within reach. Insurance helps, and an LLC helps more.
## What each Partner puts in {#capital}
|| Partner | Puts in | Share of profits and losses
| {p1} | {p1_in} | {p1_share}%
| {p2} | {p2_in} | {p2_share}%
a) These belong to the Partnership from the day they're put in.
b) If it needs more, the Partners will each add the same proportion, or agree in writing on a loan.
c) No one earns interest on what they put in, or can take it out while the business is running, unless both agree.
## Work {#work}
a) Each Partner will work full time in the business, unless both agree otherwise in writing.
b) Neither will take on outside work in the same trade without the other's written consent.
c) Each will deal honestly and openly with the other, and will tell the other about anything that affects the business.
## Money {#money}
a) Everything the business earns goes into its account at {bank}, and everything it spends comes out of it. Neither Partner will mix it with their own.
b) Each may take up to {draw} a month against their share of the profit. The Partners will settle up within 60 days after each year ends.
c) They'll keep proper books that either can see at any time, and file the Partnership's tax return each year.
> Settling once a year stops a slow month from turning into an argument.
## Decisions {#decisions}
a) Either Partner may handle everyday matters alone and sign for them.
b) Both must agree in writing to: spend {limit} or more on one thing; borrow, or guarantee anyone's debt; sign a lease; hire or let go an employee; take on a new partner; settle a lawsuit; or do something new.
c) If they can't agree, nothing changes until they do. If it can't wait, they'll ask a person they both trust to decide, and will follow that decision.
## Insurance {#insurance}
The Partnership will carry liability insurance of at least $1,000,000 for each claim, and insurance on its vehicles. It will carry workers' compensation insurance as soon as the law asks for it.
## If a Partner leaves {#leaving}
a) A Partner may leave with 90 days' written notice. The Partnership also ends for a Partner who dies, goes bankrupt, or can't work for six months.
b) The other may carry on the business alone, and must then buy the leaving Partner's part. The price is that Partner's share of what the business would sell for as a going concern, after its debts. If they can't agree on it within 30 days, an independent accountant they both accept decides.
c) It's paid a quarter within 30 days, and the rest in 24 equal monthly payments.
d) Whoever carries on will pay the business's debts, tell its customers, suppliers and bank within 10 days, and cover the leaving Partner for anything that happens afterward.
> Tell the bank and suppliers in writing. Until they know, a partner who has left can still be billed.
## Ending the business {#ending}
If both decide to close it, or neither wants to carry on, they'll finish the work in hand and sell what it owns. They'll pay debts first, then what each put in, then share what's left by the percentages above. If there isn't enough, they'll share the shortfall in the same way.
+disputes Pennsylvania | the state courts in Lancaster County, Pennsylvania
+general
+sign first_partner | {p1}
+sign second_partner | {p2}
`;
