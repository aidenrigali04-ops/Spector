export default String.raw`
slug: letter-of-intent
title: Letter *of intent*
name: Letter of intent
also: LOI, intent to purchase, offer to buy a business, heads of terms, indication of interest, term sheet
use: A buyer and a seller put the main terms of a deal on paper before paying anyone to write the contract.
kind: contract
area: business
when: You've agreed on a price for a business, or most of one, and want time to look closely before you commit.
not: You're ready to sign the real contract. Use the [asset-purchase-agreement] or the [stock-purchase-agreement].
not: Two organizations want to work together. Use a [memorandum-of-understanding].
sign: Someone with authority signs for each side. Only the parts marked binding bind anyone.
state: Every state | can treat a letter as a binding contract if it reads like one. Keep the sentence that says which parts bind, and don't act as if the deal were done.
law: Notice that whistleblowers are protected, if secrets are shared with a person | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
q: Is a letter of intent legally binding? | Only the parts that say so. This one binds the parties to confidentiality, exclusivity and paying their own costs, and says plainly that nobody has to buy or sell.
q: Why sign something that isn't binding? | It finds the deal-breakers early, and gives a buyer time to spend money on checking without someone else stepping in.
with: asset-purchase-agreement, mutual-nda, stock-purchase-agreement, diligence-request-list
---
@ Buyer and seller
buyer: Buyer | Marisol Vega
buyer_address: Buyer's address | 1420 Cherry Street, Denver, CO 80220 | long
seller: Seller | Highline Coffee Roasters, LLC
seller_address: Seller's address | 88 South Broadway, Denver, CO 80209 | long
owner: Who runs the seller | Theo Brandt
date: Date | 2027-03-08 | date
@ The deal
what? What's being bought | *assets: The business's assets | ownership: The company itself
business: The business | a coffee roastery and café at 88 South Broadway
price: Price | 385000 | money
how: How it's paid | $300,000 in cash at closing, and $85,000 over three years with 6% interest | long
included: What's included | the roaster and other equipment, the lease, the brand and website, recipes, supplier contracts and about $20,000 of stock | long
excluded: What the seller keeps | cash in the bank, the delivery van, and all debts | long
@ Getting there
days: Days to look into the business | 45 | number
closing: Date you hope to close | 2027-05-14 | date
help: How long the seller will stay to help | eight weeks, without extra pay
---
# Letter of intent
{date}
From {buyer}, {buyer_address}
To {owner}, {seller}, {seller_address}
This letter sets out the terms on which {buyer} (the **"Buyer"**) would like to buy {what=assets:the assets of}{what=ownership:all the ownership of} {seller} (the **"Seller"**), which runs {business} (the **"Business"**). **Except for the section called "{#binding}: What's binding", this letter isn't a contract, and neither of us has to go ahead until we've both signed a final purchase agreement.**
> Keep that sentence where it is, near the top and in bold. It's what a judge would look for first.
## The main terms {#terms}
|| Term | What we have in mind
| Price | {price}
| How it's paid | {how}
| Included | {included}
| Not included | {excluded}
| Closing | On or about {closing}
| Handover | The Seller's owner will help for {help}
{what=assets:The Buyer takes on only the debts and contracts named in the purchase agreement. Everything else stays with the Seller.}{what=ownership:The Buyer takes the company with everything it owns and owes, so the purchase agreement will include promises about its debts, taxes and disputes.}
> {what=assets:Buying assets is usually safer for a buyer, because old debts stay behind.}{what=ownership:Buying the company itself keeps its contracts and licenses in place, and its old problems too.}
## Before we sign the real thing {#conditions}
The Buyer will go ahead only if:
a) they're satisfied, after looking at the Business's books, contracts, equipment, staff and permits, that it's what they understood it to be;
b) they can get the financing they need, on terms they find reasonable;
c) the landlord, and anyone else whose consent is needed, agrees; and
d) both sides sign a purchase agreement with the usual promises, including that the Seller and its owner won't compete nearby for a reasonable time.
## Looking into the Business {#diligence}
For {days} days after both have signed, the Seller will let the Buyer and their advisers see its records and premises at reasonable times. The Buyer won't speak to the Business's staff, customers or suppliers without the Seller's consent.
> Ask for three years of tax returns, and not only the accounts. The returns are what someone signed under penalty of perjury.
## What's binding {#binding}
Whether or not the deal goes ahead, these points bind both sides from the day they sign:
a) **Exclusivity.** For those {days} days, the Seller and its owner won't offer the Business to anyone else, or discuss selling it.
b) **Confidentiality.** Neither side will tell anyone about these talks, or use what they learn for anything else, except with advisers and lenders who'll keep it private. If the deal doesn't go ahead, everything shared goes back or is destroyed. This lasts two years.
c) **Costs.** Each side pays its own, whatever happens.
d) **Running the Business.** Until these talks end, the Seller will run it as usual and won't sell anything important or take on unusual debts.
e) **Ending the talks.** Either side may end them at any time by written notice. Points (b), (c) and the law below go on.
+law Colorado | the state courts in Denver, Colorado
If this matches your understanding, please sign below. This letter lapses if you haven't signed it within 10 days of its date.
+sign buyer | {buyer}
+sign seller | {seller} | by
`;
