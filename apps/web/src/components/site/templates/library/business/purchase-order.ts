export default String.raw`
slug: purchase-order
title: *Purchase order*
name: Purchase order
also: PO template, purchase order form, purchase order terms and conditions, supplier order form, buying order, blanket purchase order
use: Orders goods from a supplier with the price, the date and your own terms on one page.
kind: form
area: business
when: You're buying things for your business, and want it in writing before they ship.
not: It's a big or repeated deal. Sign a [purchase-agreement-goods] once, then send orders under it.
not: You're buying work, not things. Use the [statement-of-work].
sign: Someone at your company who's allowed to spend that much. The supplier signs too, or just ships.
state: Every state except Louisiana | uses the same basic rules for selling goods, the Uniform Commercial Code, with small changes.
law: When a supplier says yes by shipping | U.C.C. § 2-206 | https://www.law.cornell.edu/ucc/2/2-206
law: When your terms and theirs don't match | U.C.C. § 2-207 | https://www.law.cornell.edu/ucc/2/2-207
law: Orders of $500 or more need something in writing | U.C.C. § 2-201 | https://www.law.cornell.edu/ucc/2/2-201
q: Is it a contract? | Yes, once the supplier says yes, or ships. Until then you can take it back.
q: Their invoice has different terms. Whose count? | Usually both sets where they agree, and the law's own rules where they fight. That's why this one says so up front.
q: What's a PO number for? | It ties the order, the box and the invoice together. Don't pay a bill without one.
with: purchase-agreement-goods, notice-of-breach, equipment-rental, manufacturing-agreement
---
@ The order
number: Order number | PO-2027-0148
date: Date | 2027-05-04 | date
buyer: Buyer, with address | Larkspur Bakery Supply, LLC, 812 Mill Street, Allentown, PA 18102
person: Your contact, with email | Denise Pratt, denise@larkspur.example
seller: Supplier, with address | Hudson Tin & Paper, Inc., 40 Pier Road, Newburgh, NY 12550
@ What you're buying
one: First item | Cake box, 10 inch, white, item CB-10W | long
one_n: How many, and the unit price | 5,000 at $0.42
one_t: Total for the first item | 2100 | money
two: Second item | Kraft bag, small, with window, item KB-SW | long
two_n: How many of the second, and the unit price | 8,000 at $0.19
two_t: Total for the second item | 1520 | money
ship: Shipping | 185 | money
tax: Sales tax, or say why there's none | none, bought for resale. Certificate attached
total: Total | 3805 | money
@ Delivery and payment
to: Deliver to | the dock at 812 Mill Street, weekdays from 7:00 a.m. to 2:00 p.m.
by: Deliver by | 2027-05-24 | date
risk? The supplier carries the risk until | *arrive: It reaches your door | leave: It's handed to the carrier
pay: Pay within, in days | 30 | number
---
# Purchase order {number}
**Date:** {date}
**Buyer:** {buyer}
**Contact:** {person}
**Supplier:** {seller}
### What we're ordering
|| Item | Quantity and price | Total |
| {one} | {one_n} | {one_t} |
| {two} | {two_n} | {two_t} |
| Shipping | | {ship} |
| Tax | | {tax} |
| **Total** | | **{total}** |
> Use the supplier's item numbers, and yours if you have them. Most wrong deliveries start with a missing one.
### Delivery
**Deliver to:** {to}
**By:** {by}
Put {number} on every box, packing slip and invoice.
### Terms
1) **Saying yes.** The Supplier accepts this order by signing it, saying so in writing, or shipping. **Only these terms apply.** We don't agree to different or extra terms in a quote, a confirmation or an invoice, unless we sign them.
2) **Price.** The price is fixed, and covers packing. Nothing gets added later.
3) **Time.** The date matters. If it will be late, tell us at once. If it's more than 5 working days late, we can cancel what hasn't shipped, at no cost.
4) **Risk.** {risk=arrive:The goods are the Supplier's risk until they reach our door.}{risk=leave:The goods are the Supplier's risk until it hands them to the carrier. After that they're ours.}
5) **Looking them over.** We have 15 days after delivery to check the goods. If something's wrong, broken or missing, we can send it back at the Supplier's cost, for a new one or our money.
6) **Quality.** The goods are new, match this order and any sample, are fit for their ordinary use, follow the law, and are free of anyone else's claims.
7) **Payment.** We pay within {pay} days after we have both the goods and a correct invoice.
8) **Changes.** We can change or cancel this in writing before it ships. If you've already spent money on something made only for us, we pay for that.
9) **If someone's hurt, or says the goods copy theirs,** the Supplier defends us and pays, unless we caused it.
10) **Law.** The law of the state in the Buyer's address applies.
> Number 1 is the point of the page. Without it, the last form to change hands may win.
+sign buyer | {buyer} | by
+sign supplier | {seller} | by
`;
