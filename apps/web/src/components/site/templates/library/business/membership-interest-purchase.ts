export default String.raw`
slug: membership-interest-purchase
title: LLC *membership interest* purchase agreement
name: LLC membership interest purchase agreement
also: MIPA, LLC buyout agreement, member buyout, sell my share of an LLC, LLC ownership transfer, assignment of membership interest, buy out a business partner
use: Sells one member's share of an LLC, to another member or to someone new.
kind: contract
area: business
when: A member is leaving and the others are buying them out.
when: Someone new is buying into the LLC, or buying the whole of it.
not: The company is a corporation. Use the [stock-purchase-agreement].
not: You're buying the equipment and customers and not the company with its debts. Use the [asset-purchase-agreement].
sign: The seller and the buyer. The other members sign too, wherever the operating agreement wants their consent.
state: Delaware | gives a buyer the money rights only, unless the operating agreement or the other members make them a full member.
state: Texas and most others | follow the same idea. Get the consent in writing, below.
law: What a buyer of an LLC interest gets | 6 Del. C. § 18-702 | https://delcode.delaware.gov/title6/c018/sc07/index.html
law: How the seller is taxed | 26 U.S.C. § 741 | https://www.law.cornell.edu/uscode/text/26/741
q: How do we set the price? | Look in the operating agreement first: it may already say how. If it doesn't, agree on a multiple of yearly profit, or split the cost of an appraiser.
q: Am I free of the company's debts once I sell? | Only from what you didn't sign for. If you guaranteed a loan or a lease, you're still on it until the bank or the landlord lets you go in writing.
q: What about this year's taxes? | You'll get a Schedule K-1 for the part of the year you owned your share, and owe tax on that part whether or not you were paid.
with: llc-operating-agreement, buy-sell-agreement, promissory-note, mutual-release
---
@ Who
seller: Who's selling | Paul Lindqvist
seller_address: Seller's address and email | 31 Alder Court, Austin, TX 78704, paul@lindqvist.example | long
buyer: Who's buying | Nadia Rahimi
buyer_address: Buyer's address and email | 5 Barton Hills Drive, Austin, TX 78704, nadia@rahimi.example | long
company: The LLC | Foxglove Bakery, LLC
company_is: Its state | Texas
others: Other members, if any | Theo Marchetti
@ The share
percent: Percentage being sold | 40% of the membership interests
whole? How much of the seller's share this is | *all: All of it. The seller is leaving | part: Part of it. The seller stays a member
@ The money
price: Price | 85000 | money
pay? How it's paid | *once: All at closing | time: Some now, the rest over time
down: Amount paid at closing | 25000 | money
rest: How the rest is paid | 24 monthly payments of $2,600, starting September 1, 2027, under a promissory note | long
close: Closing date | 2027-08-01 | date
@ Loose ends
guaranteed: What the seller guaranteed for the LLC, if anything | the lease of 210 South Lamar and the equipment loan from Hill Country Credit Union | long
apart: How long the seller won't compete, in months | 12 | number
near: Where | within 10 miles of the bakery
---
# LLC membership interest purchase agreement
**{seller}** (the **"Seller"**), of {seller_address}, sells to **{buyer}** (the **"Buyer"**), of {buyer_address}, {percent} in **{company}**, a {company_is} limited liability company (the **"Company"**). This is the **"Interest"**.
## What's sold {#sold}
a) The Interest includes the Seller's right to profits, losses, payments and votes that go with it, and the Seller's capital account for it, from {close} (**"Closing"**).
b) {whole=all:The Seller keeps nothing, and stops being a member and a manager at Closing.}{whole=part:The Seller keeps the rest of their share and stays a member.}
c) The Buyer has read the Company's operating agreement and will be bound by it.
## Price {#price}
The price is {price}. {pay=once:The Buyer pays it at Closing by wire or bank check.}{pay=time:The Buyer pays {down} at Closing by wire or bank check, and the rest like this: {rest}. If a payment is more than 15 days late, all of it is due, and the Seller may take the Interest back in the way the law allows.}
> Paying over time? Sign a promissory note too, and think about security: the Interest itself, or a personal guaranty.
## What the Seller promises {#seller}
The Seller promises that, today and at Closing:
- they own the Interest, and nobody else has a claim to it
- they can sell it without anyone's permission, apart from the consents below
- they've told the Buyer about every debt, lawsuit, tax bill and promise of the Company that they know of
- the Company's financial records that they've shown the Buyer are right, as far as they know
> A buyer of a share buys the company's past along with it. Ask for tax returns, bank statements, the lease and the loan papers before signing.
## What the Buyer promises {#buyer}
The Buyer is buying for themselves and not to resell, has seen the records they asked for, and knows that this interest isn't registered with any government and is hard to sell.
[others?] ## Consent {#consent}
{others} agrees to this sale, gives up any right to buy the Interest first, and accepts the Buyer as a full member of the Company from Closing.
> Without this, a buyer can end up with a right to money and no vote.
[guaranteed?] ## Debts the Seller guaranteed {#guaranteed}
The Seller guaranteed {guaranteed}. The Buyer and the Company will do what they reasonably can to have the lender or landlord release the Seller within 60 days after Closing. Until that happens, they'll cover anything the Seller has to pay on it.
## Taxes {#taxes}
a) The Company will send the Seller a Schedule K-1 for the part of the year before Closing, and split the year's income as of that day.
b) The Seller pays the tax on their own gain. Each side gets its own tax advice.
## After closing {#after}
[whole=all] a) For {apart} months the Seller won't run or work for a business like the Company's {near}, or ask its customers or staff to leave it. This is part of what the price pays for.
[whole=all] b) The Seller will hand over keys, passwords, records and anything else of the Company's at Closing, and come off its bank accounts.
[whole=part] a) The Seller and the Buyer will sign an updated operating agreement showing who owns what.
c) Everyone will sign whatever else is needed to make this work, including the notice to the state if it lists members or managers.
+general
+law Texas | the state courts in Travis County, Texas
+sign seller | {seller}
+sign buyer | {buyer}
[others?] +sign other_members | {others}
`;
