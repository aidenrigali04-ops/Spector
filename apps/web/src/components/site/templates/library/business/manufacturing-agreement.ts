export default String.raw`
slug: manufacturing-agreement
title: *Manufacturing* agreement
name: Manufacturing agreement
also: contract manufacturing agreement, production agreement, private label agreement, OEM agreement, factory agreement, white label agreement, supply agreement
use: A factory makes your product to your design, and you keep the design, the molds and the name.
kind: contract
area: business
when: A factory is about to make something you designed.
not: You're buying something the seller already makes. Use the [purchase-agreement-goods].
sign: Someone with authority signs for each side. If the factory is abroad, ask a lawyer there about language and courts first.
state: California | wants warnings on many products that contain certain chemicals, wherever they were made.
law: Children's products need testing and a certificate | 15 U.S.C. § 2063 | https://www.law.cornell.edu/uscode/text/15/2063
law: Imported goods must show where they were made | 19 U.S.C. § 1304 | https://www.law.cornell.edu/uscode/text/19/1304
q: Who owns the molds? | Whoever the contract says. If you paid for them, write that down and have them marked with your name, or you may find you can't move to another factory.
q: How many defects are too many? | Pick a number before you start. A common approach is to check a random sample of each batch and turn the whole batch away if more than a set percentage fails.
with: one-way-nda, purchase-agreement-goods, distribution-agreement
---
@ Who
brand: Brand | Fern & Field Garden Co.
maker: Manufacturer | Caldwell Precision Molding, Inc.
date: Start date | 2027-03-01 | date
@ The product
product: Product | a folding garden trellis in recycled plastic, as drawn in version 4
specs: Name and date of the specification | Trellis specification v4, February 20, 2027
price: Price for each unit | $6.40
moq: Smallest order | 2000 | number
lead: Weeks from order to shipping | 6 | number
@ Money and molds
tooling: Cost of molds and tools | 18500 | money
deposit: Paid with each order, as a percentage | 30 | number
@ Quality
defects: Defects allowed in a sample, as a percentage | 1.5 | number
warranty: Months the units are guaranteed | 12 | number
---
# Manufacturing agreement
This agreement starts on {date}. {maker} (the **"Manufacturer"**) will make {product} (the **"Product"**) for {brand} (the **"Brand"**).
## The Product {#product}
a) Every unit will match the {specs} (the **"Specification"**), which both have signed, and the sample the Brand approved.
b) The Manufacturer won't change the design, materials, suppliers of key parts or place of manufacture without the Brand's written consent.
c) Before full production, it will make a first batch of 20 units for the Brand to approve.
> Keep one approved, signed sample each. When a dispute comes, you'll both reach for it.
## Orders {#orders}
a) The Brand orders in writing, at least {moq} units at a time. The Manufacturer will confirm within three business days and ship within {lead} weeks.
b) On the first of each month the Brand will send a forecast for the next three months. It's a guide and not an order.
c) If an order is late for a reason within the Manufacturer's control, the Brand gets 1% off that order for each full week, up to 10%. After four weeks it may cancel and get its deposit back.
## Price and payment {#price}
a) The price is {price} a unit, packed and ready to ship. It can change once a year, with 60 days' notice and proof of what went up.
b) The Brand pays {deposit}% with the order, and the rest within 15 days after the units pass inspection.
## Molds and tools {#tooling}
a) The Brand pays {tooling} for the molds and tools: half now, and half when the first batch is approved. **They belong to the Brand from the first payment.**
b) The Manufacturer will mark them with the Brand's name, keep them insured and in good order, use them only for the Brand, and hand them over within 10 days when asked, whatever else is in dispute.
> This is what lets you leave. Take a photograph of the marked molds and keep it with this agreement.
## Checking quality {#quality}
a) The Manufacturer tests as it goes and keeps the records for five years.
b) The Brand, or an inspector it sends, may check a random sample of each order before it ships. If more than {defects}% of the sample is defective, the Brand may turn the whole order away. The Manufacturer will then sort, repair or remake it at its own cost within three weeks.
c) The Brand may visit the factory with two days' notice.
d) The Manufacturer guarantees each unit against defects in materials and work for {warranty} months after shipping, and will replace or refund a defective one and pay the shipping.
## Safety and the law {#compliance}
a) The Manufacturer will follow the laws on wages, child labor, forced labor, safety and the environment where the units are made, and will use the materials the Specification names.
b) The Brand is responsible for the design being safe, for warnings and labels, and for any testing or certificates the law asks for where the units are sold.
c) Either will tell the other within 24 hours of learning that a unit may be dangerous. A recall is paid for by whoever caused it.
## Who owns the design {#ownership}
a) The Brand owns the Product, its design, drawings, name and packaging, and any improvement either of them makes to it. The Manufacturer assigns to the Brand any right it might have in them.
b) The Manufacturer keeps its own general methods of manufacture.
c) **The Manufacturer won't make the Product, or anything copied from it, for itself or anyone else, and won't sell extra or rejected units.** It will destroy rejected units and send proof.
> Extra units sold out of the back door carry your name and undercut your price. Point (c) covers it in plain terms.
+confidential
+indemnity
## Insurance {#insurance}
Each will carry product liability insurance of at least $1,000,000 for each claim and name the other on it.
## Ending it {#ending}
a) Either party may end this agreement with 90 days' written notice, or at once if the other breaks it seriously and doesn't fix that within 20 days of being told.
b) Confirmed orders will be finished and paid for. The Manufacturer will hand over the molds, tools, drawings and finished units within 10 days.
+force
+disputes Ohio | the state courts in Summit County, Ohio
+general
+sign manufacturer | {maker} | by
+sign brand | {brand} | by
`;
