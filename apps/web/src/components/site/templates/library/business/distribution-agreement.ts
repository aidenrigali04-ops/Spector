export default String.raw`
slug: distribution-agreement
title: *Distribution* agreement
name: Distribution agreement
also: distributor agreement, wholesale distribution contract, exclusive distribution agreement, dealer agreement, reseller agreement
use: A distributor buys your products and resells them in its own territory, under its own name.
kind: contract
area: business
when: Someone wants to stock your product and sell it on to shops or customers.
not: They'll only bring you orders for a commission. Use the [sales-representative-agreement].
not: They'll put their own name on it. Use the [manufacturing-agreement] with a [trademark-license].
sign: Someone with authority signs for each side.
state: Many states | protect dealers of some products, such as beer, cars and farm equipment, from being cut off without good cause and notice. Check yours.
law: The federal test for when a deal is really a franchise | 16 C.F.R. § 436.1 | https://www.law.cornell.edu/cfr/text/16/436.1
law: Agreements that restrict trade | 15 U.S.C. § 1 | https://www.law.cornell.edu/uscode/text/15/1
q: Can I set the price my distributor sells at? | Be careful. You can suggest a price freely. Agreeing on a minimum one can break antitrust law in some states, so this agreement only suggests.
q: Could this be a franchise by accident? | It could, if the distributor uses your brand, you control how it runs its business, and it pays you a fee to start. Franchises need a long disclosure document first.
with: purchase-agreement-goods, trademark-license, sales-representative-agreement
---
@ Who
maker: Supplier | Wrenfield Garden Tools, Inc.
distributor: Distributor | Prairie States Supply Co.
date: Start date | 2027-03-01 | date
years: Years it runs | 2 | number
@ What and where
products: Products | hand tools, pruners and watering cans
territory: Territory | Iowa, Nebraska, Kansas and Missouri
exclusive? In the territory the distributor is | *only: The only distributor | one: One of several
minimum: Purchases expected each year | 150000 | money
@ Terms
discount: Discount off the price list, as a percentage | 40 | number
days: Days to pay | 45 | number
lead: Days from order to delivery | 21 | number
warranty: What the supplier promises customers | to repair or replace any tool that breaks in normal use within five years | long
---
# Distribution agreement
This agreement starts on {date} and runs for {years} years. {maker} (the **"Supplier"**) appoints {distributor} (the **"Distributor"**) to buy and resell its {products} (the **"Products"**) in {territory} (the **"Territory"**).
## The appointment {#appointment}
a) {exclusive=only:The Supplier won't sell the Products to anyone else for resale in the Territory. It may still sell on its own website and to customers it already serves, which it will list for the Distributor when this is signed.}{exclusive=one:The Supplier may sell the Products to others, and directly, in the Territory.}
b) The Distributor won't look for customers outside the Territory, or sell products that are direct copies of the Products.
c) The Distributor buys and sells for itself. It isn't the Supplier's agent or employee, sets its own resale prices, and runs its business as it sees fit.
> {exclusive=only:Exclusivity is worth something. That's what the yearly minimum below pays for.}{exclusive=one:Without exclusivity, most distributors will spend less on promoting you.}
## Orders and prices {#orders}
a) The Distributor buys at {discount}% off the Supplier's current price list. The Supplier may change the list with 60 days' notice. Orders already accepted keep the old price.
b) The Supplier will ship within {lead} days after it accepts an order, and will accept every reasonable one. The Products are at the Distributor's risk once they've been delivered to its warehouse.
c) Invoices are due in {days} days. After that, the unpaid part earns 1% a month, or the most the law allows if that's less.
d) The Distributor will buy at least {minimum} of Products a year, after discount. If it doesn't, the Supplier may {exclusive=only:end the exclusive right}{exclusive=one:end this agreement} with 30 days' notice. That's its only remedy for a missed minimum.
## Selling the Products {#selling}
a) The Distributor will promote the Products actively, keep enough stock for ordinary demand, store them properly and train its staff about them.
b) It won't change the Products or their labels, or say anything about them the Supplier hasn't.
c) The Supplier will provide pictures, samples and training material free of charge.
## The Supplier's name {#brand}
The Distributor may use the Supplier's names and logos only to sell the Products, and as the Supplier's guidelines say. It won't register them, or anything like them, as a trademark, company name or web address. The Supplier owns all the goodwill in them.
> Distributors do sometimes register a brand in their own name. This line is short and has saved whole export markets.
## Quality and returns {#warranty}
a) The Supplier promises that the Products are well made, match their descriptions, are lawful to sell, and don't infringe anyone's rights.
b) It promises the Distributor's customers {warranty}.
c) The Distributor will report any defect or safety complaint within two business days. The Supplier replaces or credits defective Products and pays for any recall.
+confidential
+indemnity
## Ending it {#ending}
a) After the first {years} years, this agreement goes on until either party ends it with 90 days' written notice.
b) Either may end it at any time if the other breaks it seriously and doesn't fix that within 30 days of written notice, or goes bankrupt.
c) When it ends, the Distributor may sell its remaining stock for 90 days. The Supplier may choose to buy it back at what the Distributor paid. Neither owes the other anything just because the agreement ended, unless the law says otherwise.
+force
+disputes Iowa | the state courts in Polk County, Iowa
+general
+sign supplier | {maker} | by
+sign distributor | {distributor} | by
`;
