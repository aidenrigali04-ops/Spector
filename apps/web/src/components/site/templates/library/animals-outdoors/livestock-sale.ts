export default String.raw`
slug: livestock-sale
title: *Livestock* sale agreement
name: Livestock sale agreement
also: livestock bill of sale, cattle bill of sale, goat bill of sale, sheep sale contract, pig sale agreement, cow sale contract, chicken sale agreement, alpaca sale agreement
use: Sells cattle, goats, sheep, pigs or other farm animals, with the tags, the health papers and who carries the risk on the road.
kind: contract
area: business
when: You're selling or buying farm animals directly, not through an auction barn.
not: It's a horse. Use the [horse-sale].
not: It's a puppy or a cat. Use the [puppy-sale].
sign: Both sides, when the animals are paid for. Many states want a bill of sale in the truck.
state: Montana, Wyoming, Colorado and other western states | want a brand inspector to look at cattle before they change hands. Call yours a few days ahead.
state: Across a state line | most animals need a vet's certificate, and many cattle need an official ear tag that can be read by eye and by machine.
state: Several states | leave out the usual promises about health for livestock, unless you write them in. This does.
law: Tags and papers for animals that cross a state line | 9 C.F.R. § 86.4 | https://www.law.cornell.edu/cfr/text/9/86.4
law: The dollar a head on cattle | 7 C.F.R. § 1260.310 | https://www.law.cornell.edu/cfr/text/7/1260.310
law: "As is" sales | U.C.C. § 2-316 | https://www.law.cornell.edu/ucc/2/2-316
q: Who pays if one dies on the way? | Whoever has the risk then. Here it passes when the animals are loaded, unless you choose delivery.
q: What tests should I ask for? | Ask your vet. For breeding stock, people often want a pregnancy check and tests for diseases that empty a herd, such as Johne's or brucellosis.
with: horse-sale, grazing-lease, hay-sale, bill-of-sale
---
@ Who
seller: Seller | Coldwater Angus, LLC
seller_at: Seller's address | 2100 Ranch Road, Miles City, MT 59301
buyer: Buyer | June and Walt Espinoza
buyer_at: Buyer's address | 86 Creek Lane, Forsyth, MT 59327
date: Date | 2027-10-08 | date
@ The animals
what: Kind and number | 12 bred Angus heifers
ids: Tags, brands or marks, and ages | Tags 401 to 412, branded Bar C on the left hip, all born in spring 2025\nBred to calve between March 20 and May 1, 2028 | lines
use? What they're for | *breed: Breeding | meat: Meat | milk: Milk, wool or eggs | pet: Company
faults: Health problems and treatments, or "none known" | none known. Dewormed on September 14, and vaccinated on September 28, with a list attached | long
hold: Medicines that mean waiting before slaughter, or "none" | none
@ The price
way? How it's priced | *head: By the head | weight: By weight
each: Price for each animal | 3150 | money
pound: Price for each pound | $2.65
scale: Where they're weighed | the certified scale at Miles City, on the day, empty stomachs not assumed
total: Total, or your best estimate | 37800 | money
now: Paid now | 7800 | money
rest: The rest is paid | by bank transfer, before the animals are loaded
@ Moving them
move? Who moves them | *pick: The buyer picks them up | bring: The seller delivers
when: Moving day | 2027-10-16 | date
---
# Livestock sale agreement
**{seller}** (the **"Seller"**), of {seller_at}, sells **{what}** to **{buyer}** (the **"Buyer"**), of {buyer_at}. This is dated {date}.
## The animals {#animals}
- {ids}
a) They're the Seller's to sell, and nobody else has a claim on them, including a bank.
> Ask about the bank. Herds are often pledged for a farm loan, and a lender's claim can follow the animal to your field.
## The price {#price}
[way=head] a) The price is **{each} for each animal**, {total} in all.
[way=weight] a) The price is **{pound} for each pound**, weighed at {scale}. That's about {total}.
b) The Buyer pays {now} now, and the rest {rest}.
c) Where cattle are sold, the Buyer keeps back the national beef checkoff, a dollar a head, and sends it in for the Seller, plus anything that the state adds.
## Health {#health}
a) As far as the Seller knows, the animals are healthy and sound, except for this: {faults}.
b) **Waiting time after medicine before slaughter:** {hold}.
[use=breed] c) They're sold for breeding. If a vet finds within 60 days that one was unable to breed when it was sold, the Seller replaces it or gives back its price.
[use=meat] c) They're sold for meat, and the Seller hasn't given them anything that isn't allowed in food animals.
[use=milk] c) They're sold for {what} to give what such animals usually give. The Seller has told the Buyer about any trouble with that.
[use=pet] c) They're sold for company. The Seller makes no promise about how big they'll grow, or about breeding.
d) Beyond this, they're sold **as they are**. The Buyer has seen them, or had the chance to, and can bring a vet before pick-up.
> Keep new animals apart from your own for at least two weeks, whatever the papers say.
## Papers {#papers}
a) The Seller gets the brand inspection, the vet's certificate and the official tags that the law asks for, and pays for them.
b) The Buyer finds out what its own state wants before the animals cross the line.
## Moving them, and the risk {#move}
[move=pick] The Buyer picks them up on {when}. **The risk passes to the Buyer once they're loaded.** If the Buyer is late, it pays for feed from the third day.
[move=bring] The Seller delivers them on {when}. **The risk passes to the Buyer once they're unloaded.** Both count them and look them over together.
## If something goes wrong {#wrong}
a) If the Seller can't deliver, it returns the money already paid.
b) If the Buyer doesn't pay or doesn't come within 10 days, the Seller can sell to someone else, and keep from the first payment what it lost.
+law Montana | the state courts in Custer County, Montana
+general
+sign seller | {seller} | by
+sign buyer | {buyer}
`;
