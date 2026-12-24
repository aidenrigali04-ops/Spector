export default String.raw`
slug: firewood-timber-sale
title: Selling *firewood* or standing trees
name: Firewood and timber sale contract
also: timber sale contract, standing timber agreement, logging contract, firewood sale agreement, cord wood contract, tree cutting agreement, stumpage contract
use: Sells split wood by the cord, or trees that are still standing, with the measuring and the mess settled first.
kind: contract
area: business
when: You heat with wood, sell it, or a logger has knocked on your door.
not: Someone only wants to tap the trees. Use the [maple-tapping].
sign: The seller and the buyer. For standing trees, everyone on the deed.
state: A cord | is 128 cubic feet, stacked: 4 by 4 by 8. Most states ban selling by the "truckload" or the "face cord."
state: Cutting over the line | many states make a logger pay two or three times what the neighbor's trees were worth.
state: Moving firewood | it carries insects that kill trees. Many states ban taking it across county or state lines.
law: Minnesota's measure of a cord | Minn. Stat. § 239.33 | https://www.revisor.mn.gov/statutes/cite/239.33
law: Three times the damage for taking someone's trees | Minn. Stat. § 548.05 | https://www.revisor.mn.gov/statutes/cite/548.05
law: Standing timber as goods | UCC § 2-107 | https://www.law.cornell.edu/ucc/2/2-107
law: Tax on timber | 26 U.S.C. § 631 | https://www.law.cornell.edu/uscode/text/26/631
q: A logger offered me $4,000 for my woods. Is that good? | You can't know until a forester who works for you has marked and measured it. Owners who hire one often get far more, even after paying them.
q: How dry should firewood be? | Under 20 percent moisture. That takes six months to two years after it's split.
with: maple-tapping, purchase-agreement-goods, easement-agreement
---
@ The people
seller: Seller | Agnes and Rolf Tanner
buyer: Buyer | Whetstone Logging, Inc.
date: Date | 2027-10-20 | date
@ What's being sold
what? What it is | wood: Split firewood | *trees: Standing trees
kind: Kinds of wood | red oak, white ash and black cherry
cords: Number of cords | 6 | number
dry: How dry | split at least a year ago, and under 20 percent moisture
drop: Where and when it's delivered | by the barn at 602 Tunbridge Road, by November 15, not stacked
@ The trees
marked: Which trees, and how they're marked | 212 trees, marked with blue paint at chest height and at the stump, on the 30 acres east of the brook | long
from: Cutting can start | 2027-12-01 | date
until: Everything's finished by | 2028-03-15 | date
way: Roads and landing | the log road from Tunbridge Road, with the landing by the gate. Work only on frozen or dry ground. | long
@ The money
price: Price | 14800 | money
hold: Paid now | 3700 | money
rest: The rest is due | before any tree is cut
bond: Deposit for roads and cleanup | 2000 | money
---
# {what=wood:Firewood sale contract}{what=trees:Standing timber sale contract}
**{seller}** (the **"Seller"**) sells {what=wood:firewood}{what=trees:standing trees} to **{buyer}** (the **"Buyer"**). This is dated {date}.
[what=wood] ## The wood {#wood}
[what=wood] a) **{cords} cords** of {kind}, {dry}, in pieces of about 16 inches.
[what=wood] b) A cord is 128 cubic feet of stacked wood: four feet high, four feet deep and eight feet long.
[what=wood] c) The Seller delivers it {drop}.
[what=wood] d) The Buyer stacks it within two weeks and measures it. If it's short, wet or rotten, the Seller makes it right within 7 days.
[what=wood] > Stack it, then measure. A cord that's thrown in a heap looks like a third more.
[what=trees] ## The trees {#trees}
[what=trees] a) The Seller owns the land and the trees, and sells only these: **{marked}**. Kinds: {kind}.
[what=trees] b) The Seller has marked the property lines, and answers for that. **For each unmarked tree that the Buyer cuts, the Buyer pays three times what it was worth.**
[what=trees] c) Cutting can start on {from}, and everything's finished by **{until}**. Trees that are still standing then belong to the Seller.
[what=trees] d) The trees become the Buyer's when they've been paid for and cut. Until then, the risk of fire and wind is the Seller's.
[what=trees] > Walk every line with the logger before the first cut, and take pictures of the paint at the stump. That's the mark that's still there when the tree is gone.
[what=trees] ## How the work is done {#work}
[what=trees] a) Roads: {way}
[what=trees] b) The Buyer follows the state's rules for logging near water, keeps out of streams, and crosses only where we agreed.
[what=trees] c) Tops are cut to lie within four feet of the ground. No tops are left in fields, trails, brooks or on fences.
[what=trees] d) When it's done, the Buyer smooths the roads, puts in water bars, seeds the landing, and takes out every can, cable and tire.
[what=trees] e) **The Seller can stop the work if the ground is too wet.** The end date moves by the same number of days.
## Money {#money}
a) The price is **{price}**. The Buyer pays {hold} now, and the rest {rest}.
[what=trees] b) The Buyer also leaves {bond}, which comes back within 30 days after the cleanup, once we've walked it together.
[what=trees] ## Safety and insurance {#insurance}
[what=trees] a) Logging is among the most dangerous jobs there is. The Buyer is an independent business, trains its own people, and pays for harm that comes from the work.
[what=trees] b) The Buyer carries at least $1,000,000 in liability insurance and **workers' compensation**, and shows proof before the first tree falls.
[what=trees] c) The Buyer doesn't hand this job to anyone else without a written yes.
+law Vermont | the state courts in Windsor County, Vermont
+sign seller | {seller}
+sign buyer | {buyer} | by
`;
