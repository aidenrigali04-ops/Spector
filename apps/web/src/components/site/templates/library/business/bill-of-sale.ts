export default String.raw`
slug: bill-of-sale
title: Bill *of sale*
name: Bill of sale
also: general bill of sale, receipt for sale, proof of purchase, personal property bill of sale, used item sale, gun bill of sale, firearm bill of sale, furniture bill of sale, equipment bill of sale
use: Proof that one person sold something to another: what it was, what was paid, and in what condition.
kind: contract
area: business
when: You're selling or buying a tractor, tools, furniture, a machine or anything else worth writing down.
when: You're closing a business sale and need the paper that moves its equipment.
not: It's a car, truck or motorcycle. Use the [vehicle-bill-of-sale], which covers mileage and title.
sign: Both sides sign, and each keeps a copy. A notary isn't usually needed, though some states want one for boats and trailers.
state: Some states | want a notarized bill of sale to register a boat, trailer or off-road vehicle. Ask your motor vehicle office.
law: Sales of $500 or more need a writing | U.C.C. § 2-201 | https://www.law.cornell.edu/ucc/2/2-201
law: What "as is" does | U.C.C. § 2-316 | https://www.law.cornell.edu/ucc/2/2-316
q: What does "as is" mean? | The buyer takes it with whatever's wrong with it, and can't come back later. It doesn't cover a seller who lied about a problem.
q: Do I need one for a private sale? | The law may not ask for it, but if the thing turns out to be stolen, broken or taxed, it's the only proof of who sold what to whom, and when.
q: Can I use it to sell a gun? | It's a good record of the serial number, the date and both names. But many states want a licensed dealer or a background check even between friends, and you can't sell to someone from another state without a dealer. Ask one first.
with: vehicle-bill-of-sale, asset-purchase-agreement, equipment-rental
---
@ Buyer and seller
seller: Seller | Walter Amundsen
seller_address: Seller's address | 2204 County Road 9, Decorah, IA 52101 | long
buyer: Buyer | Lucia Ferrante
buyer_address: Buyer's address | 90 Ridge Lane, Decorah, IA 52101 | long
@ What's sold
item: Item, with make, model and serial number | 1978 Massey tractor, model 230, serial 9A 214873, with a six-foot mower deck | long
price: Price | 4800 | money
paid: How it's paid | cashier's check
date: Date | 2027-04-10 | date
@ Its condition
as_is? The seller promises | *asis: Nothing about its condition; it's sold as is | works: That it works on the day of the sale
known: Problems the seller knows about | Slow leak in the left rear tire; hour meter doesn't work | long
---
# Bill of sale
On {date}, **{seller}** of {seller_address} (the **"Seller"**) sells this to **{buyer}** of {buyer_address} (the **"Buyer"**):
{item}
> Write the serial number from the plate and not from memory. It's what proves this paper is about this thing.
## Price {#price}
The Buyer has paid {price} by {paid}, and the Seller has received it. It's the full price.
## Ownership {#title}
The Seller promises that they own the item, that nobody else has a claim or loan on it, and that they have the right to sell it. If someone proves otherwise, the Seller will pay the Buyer back.
## Condition {#condition}
a) The Seller knows of these problems: {known}.
b) {as_is=asis:Apart from that, the Buyer has looked at the item and takes it **as is, with all faults**. The Seller makes no promise, spoken or implied, about its condition or whether it's fit for any use.}{as_is=works:Apart from that, the Seller promises that the item works on the day of the sale. If it doesn't, and the Buyer says so within seven days, the Seller will repair it, or take it back and return the price.}
> {as_is=asis:"As is" has to be easy to see. Leave it in bold.}{as_is=works:Try it out together before you sign. A minute with the engine running is worth more than a page of promises.}
## Handing it over {#handover}
The Buyer takes the item today, with its keys, manuals and papers. From then on it's the Buyer's responsibility.
+sign seller | {seller}
+sign buyer | {buyer}
`;
