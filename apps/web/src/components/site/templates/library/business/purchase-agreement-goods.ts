export default String.raw`
slug: purchase-agreement-goods
title: Purchase agreement *for goods*
name: Purchase agreement for goods
also: sales contract, sale of goods agreement, supply agreement, purchase order terms, contract for sale
use: A business buys goods from a supplier, once or over time, with the price, delivery and quality written down.
kind: contract
area: business
when: You're buying or selling goods worth more than you'd shrug off losing.
not: Someone is making a product to your own design. Use the [manufacturing-agreement].
not: You're selling one used thing to one person. Use a [bill-of-sale].
sign: Both sides sign. In most states a sale of goods for $500 or more needs something in writing.
state: Every state except Louisiana | has adopted the part of the Uniform Commercial Code on selling goods, which fills any gaps you leave.
law: Sales of $500 or more need a writing | U.C.C. § 2-201 | https://www.law.cornell.edu/ucc/2/2-201
law: Promises about quality the law adds by itself | U.C.C. § 2-314 | https://www.law.cornell.edu/ucc/2/2-314
law: A buyer's time to inspect and turn goods away | U.C.C. § 2-602 | https://www.law.cornell.edu/ucc/2/2-602
q: Who pays if the goods are lost on the way? | Whoever the contract says holds the risk at that point. This one lets you pick: the seller until they arrive, or the buyer from the moment the carrier takes them.
q: Is a purchase order a contract? | It can be, once the seller accepts it. Trouble starts when the buyer's form and the seller's form say different things. A signed agreement like this one settles which terms apply.
with: distribution-agreement, manufacturing-agreement, equipment-rental
---
@ Buyer and seller
seller: Seller | Bluestem Milling Company
seller_address: Seller's address | 12 Mill Street, Lindsborg, KS 67456 | long
buyer: Buyer | Three Crows Bakery, Inc.
buyer_address: Buyer's address | 510 West 9th Street, Kansas City, MO 64105 | long
date: Date | 2027-02-01 | date
@ The goods
goods: Goods | stone-ground bread flour, type 85, in 50-pound bags
how_much: Quantity | 120 bags a month
price: Price | $38 a bag
term? It's for | once: One order | *year: Orders over a year
delivery: Where they're delivered | the Buyer's bakery, by 7:00 a.m. on the first Tuesday of each month
@ Risk and quality
risk? The buyer takes the risk | *arrive: When the goods arrive | ship: When the carrier picks them up
quality: What they must match | 13% to 14% protein, milled no more than 10 days before delivery, free of pests and foreign matter | long
inspect: Days to check a delivery | 5 | number
days: Days to pay | 30 | number
---
# Purchase agreement for goods
This agreement, dated {date}, is between **{seller}** of {seller_address} (the **"Seller"**) and **{buyer}** of {buyer_address} (the **"Buyer"**).
## What's being sold {#goods}
a) The Seller sells and the Buyer buys {goods} (the **"Goods"**). Quantity: {how_much}. Price: {price}.
[term=year] b) This goes on for one year from the date above. The Buyer may change the quantity by up to 20% with 10 days' notice.
[term=year] c) The Seller may change the price once, after six months, with 45 days' notice. If the Buyer doesn't accept it, the Buyer may end this agreement on the day it would start.
d) The price includes packing. Sales tax, if there is any, is extra.
> {term=year:A price that can't move for a year can hurt either side. One change, with notice and a way out, is a fair middle.}{term=once:Say the quantity exactly. "About 120" lets either side argue.}
## Delivery {#delivery}
a) The Seller will deliver the Goods to {delivery}.
b) If a delivery will be late, the Seller will say so as soon as it knows. If it's more than five days late, the Buyer may cancel it and buy elsewhere.
c) {risk=arrive:The Goods are the Seller's, and at the Seller's risk, until they've been delivered.}{risk=ship:The Goods become the Buyer's, and are at the Buyer's risk, once the Seller has handed them to the carrier in good order.}
## Quality {#quality}
a) The Goods will match this description: {quality}.
b) The Seller also promises that the Goods are fit for their ordinary use, are lawful to sell, and are free of anyone else's claims.
c) These promises last as long as the Goods' stated shelf life or one year from delivery, whichever is shorter.
> The law adds some promises about quality by itself. Writing down exact numbers is better, because then nobody has to argue about what's "ordinary".
## Checking and returning {#inspect}
a) The Buyer has {inspect} days after delivery to check the Goods and tell the Seller about anything that doesn't match. For a defect that couldn't be seen then, it has 10 days after finding it.
b) The Seller will replace those Goods within five days, or refund the price, as the Buyer chooses, and will collect them at its own cost.
## Paying {#paying}
The Buyer pays each correct invoice within {days} days after the Goods arrive. After that, the unpaid part earns 1% a month, or the most the law allows if that's less. The Seller may hold further deliveries while a payment is more than 15 days late.
## Recalls and claims {#claims}
a) If the Goods have to be recalled, whichever finds out first will tell the other within 24 hours. The Seller pays for a recall caused by the Goods.
b) If someone is hurt because the Goods were defective, the Seller will cover the Buyer for the claim and reasonable attorney's fees. The Buyer will do the same for harm it caused by how it stored, changed or sold them.
c) The Seller will carry product liability insurance of at least $1,000,000 for each claim.
+force
## Ending it {#ending}
Either party may end this agreement if the other breaks it seriously and doesn't fix that within 10 days of written notice.{term=year: Either may also end it for any reason with 60 days' notice.} Goods already ordered and matching this agreement will still be delivered and paid for.
+disputes Kansas | the state courts in McPherson County, Kansas
+general
+sign seller | {seller} | by
+sign buyer | {buyer} | by
`;
