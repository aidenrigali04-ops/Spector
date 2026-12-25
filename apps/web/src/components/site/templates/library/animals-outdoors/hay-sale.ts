export default String.raw`
slug: hay-sale
title: *Hay* sale contract
name: Hay sale contract
also: hay purchase agreement, hay bill of sale, forage sale contract, standing hay agreement, straw sale contract, baled hay contract
use: Sells hay by the bale or the ton, with the cut, the test, the moisture, and who eats the moldy ones.
kind: contract
area: business
when: More than a pickup load changes hands, or it's paid for before it's all delivered.
not: You're renting the field that it grows in. Use the [farmland-lease].
sign: The seller and the buyer.
state: $500 or more | a sale of goods for that much needs something in writing, signed, if you ever want to enforce it.
state: Weed-free hay | national forests and many parks in the West let in only hay that's certified free of weeds.
law: When a sale has to be in writing | UCC § 2-201 | https://www.law.cornell.edu/ucc/2/2-201
law: What a buyer can do with goods that aren't as promised | UCC § 2-601 | https://www.law.cornell.edu/ucc/2/2-601
q: Bale or ton? | By the ton, with a scale ticket, if it's a lot. "A round bale" can weigh 700 pounds or 1,600.
q: Why does moisture matter? | Over about 18 percent it can mold. Over 20, it can heat up and burn the barn down.
with: farmland-lease, purchase-agreement-goods, grazing-lease
---
@ The people
seller: Seller | Kettle Bottom Farm, Ray Dufresne
buyer: Buyer | Windrow Stables, LLC
date: Date | 2027-07-06 | date
@ The hay
what: Kind, and which cutting | second cutting orchard grass and alfalfa, cut June 28, 2027
bale: Bales, and about how heavy | small square bales, about 50 pounds
count: How much | 600 bales, about 15 tons
wet: Most moisture, in percent | 16 | number
test: Test results | protein 14.1 percent, relative feed value 118, tested July 2 by Valley Forage Lab
weeds? Certified weed-free? | *no: No | yes: Yes
@ The deal
price: Price | 6.75 | money
per: That's for each | bale
total: About, in total | 4050 | money
hold: Paid now | 1000 | money
who? Who hauls it | *seller: The seller delivers | buyer: The buyer picks it up
where: Where it goes | the hay barn at 4400 County Line Road, unloaded onto pallets
by: All of it by | 2027-08-15 | date
---
# Hay sale contract
**{seller}** (the **"Seller"**) sells hay to **{buyer}** (the **"Buyer"**). This is dated {date}.
## The hay {#hay}
a) **{count}** of {what}, in {bale}.
b) When it's loaded, it's dry (no more than {wet} percent moisture), green inside, smells good, and has no mold, dust, trash, wire or poisonous weeds that a careful farmer would have seen.
c) Test: {test}.
[weeds=yes] d) It's certified weed-free, and the tags stay on.
> Cut one bale open before you pay. Color, smell and dust tell you more than the lab does, and it takes one minute.
## Getting it there {#delivery}
a) {who=seller:The Seller delivers it to {where}.}{who=buyer:The Buyer picks it up at the Seller's barn.} All of it changes hands by **{by}**.
b) The one who isn't driving helps to load or unload.
c) Until the Buyer has it, the Seller carries the risk of rain, fire and theft. After that, the Buyer does.
## Money {#money}
a) The price is **{price} for each {per}**, about {total}. The final amount is what's counted or weighed.
b) The Buyer pays {hold} now, and pays for each load when it comes.
c) If a load isn't paid for within 10 days, the Seller can stop, and sell the rest to someone else.
## If it's not right {#wrong}
a) The Buyer looks at each load when it comes, and says within **7 days** if something's wrong. A hot, moldy or wrong bale that couldn't be seen can still be turned down for 30 days, if it was kept dry.
b) The Seller replaces it or takes it off the price, and hauls it away.
c) If the weather ruins the crop before it's baled, the Seller gives back the money for what can't be delivered, and neither owes more.
## What hay can do {#horse}
The Seller promises what's written here, and not that the hay suits a certain animal. The Buyer decides that, changes feed slowly, and asks a vet about horses with special needs.
+law Florida | the state courts in Marion County, Florida
+sign seller | {seller}
+sign buyer | {buyer}
`;
