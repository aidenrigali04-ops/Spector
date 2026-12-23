export default String.raw`
slug: grazing-lease
title: *Grazing* lease
name: Pasture grazing lease
also: pasture lease agreement, pasture rental agreement, cattle grazing agreement, cow calf pasture lease, sheep grazing contract, targeted grazing agreement goats
use: Rents a pasture for a season, by the head or by the acre, with the fences, the water and the grass agreed on.
kind: contract
area: real-estate
when: Your cattle, sheep or goats will eat someone else's grass.
not: You'll plant and harvest crops. Use the [farmland-lease]. For one horse at a barn, use the [horse-boarding].
sign: The landowner and the livestock owner. For more than a year, every state wants it in writing.
state: Fences | some western states make you fence cattle out. Most others make their owner fence them in.
state: Disease | animals that cross a state line usually need a vet's certificate and tags.
law: Pasture rent, and the tax on it | IRS, Farmer's Tax Guide | https://www.irs.gov/publications/p225
q: By the head or by the acre? | By the head for each month, if the owner of the land wants to be paid for what's eaten. By the acre, if the owner wants a check and no counting.
q: What's a "pair"? | A cow with a calf under about six months. Count it as one, and say so.
with: farmland-lease, horse-boarding, hay-sale, hunting-lease
---
@ The people
land: Landowner | Dorothea Lindqvist
stock: Livestock owner | Two Rivers Cattle, LLC
date: Date | 2027-03-15 | date
@ The pasture
where: Pasture, with acres and fields | 86 acres in three paddocks on County Road 9, Fergus Falls, Minnesota
from: Animals can come from | 2027-05-15 | date
until: Animals are gone by | 2027-10-15 | date
@ The animals
what: What kind | Angus cows with spring calves
most: Most animals | 40 | number
mark: Brands or ear tags | yellow tags numbered 200 to 239
@ The money
by? Price | *head: For each animal, each month | acre: For each acre, for the season
head: For each animal, each month | 34 | money
acre: For each acre, for the season | 48 | money
acres: Number of acres | 86 | number
hold: Paid when the animals come | 1360 | money
@ Who does what
check? Who checks the animals | *stock: Their owner | land: The landowner
often: Days between checks | 2 | number
fence? Who mends the fences | *stock: The livestock owner, once they start out sound | land: The landowner
water: Water | a stock tank and a hydrant by the road, plus the creek in the north paddock
low: Move them when the grass is down to, in inches | 4 | number
---
# Grazing lease
**{land}** (the **"Landowner"**) lets **{stock}** (the **"Livestock Owner"**) graze **{what}** on {where} (the **"Pasture"**). This is dated {date}.
## The season {#season}
a) Animals can come from **{from}** and are gone by **{until}**.
b) No more than **{most}** at a time, marked {mark}. A cow with a calf under six months counts as one.
c) If it's too wet or too dry, we'll talk about coming later or leaving sooner. In a drought, the Landowner can ask for the animals to leave with 14 days' notice, and the rent stops that day.
## The grass {#grass}
a) **When the grass is down to {low} inches, the animals move** to the next paddock, or go home.
b) The Livestock Owner feeds minerals and salt away from the water, and brings hay only from fields without noxious weeds.
c) Nobody plows, sprays or fertilizes without the other's yes.
> "Take half, leave half" is the old rule. A pasture that's eaten to the ground in July feeds nobody in September.
## Fences and water {#fences}
a) The Landowner hands over fences that hold this kind of animal. We walk them together before the animals come.
b) After that, {fence=stock:the Livestock Owner mends them, and the Landowner pays for new posts and wire}{fence=land:the Landowner mends them}.
c) Water: {water}. If it fails, whoever sees it calls the other that hour.
## The animals {#animals}
a) {check=stock:The Livestock Owner checks the animals at least every {often} days}{check=land:The Landowner checks the animals at least every {often} days, counts them, and calls about any that are sick, hurt or missing}, and brings only healthy animals, with the shots and papers that the state wants.
b) If animals get out, both sides help right away. The Livestock Owner pays for the harm they do, unless a fence failed that the Landowner was supposed to mend.
c) A dead animal is removed within 24 hours, by the Livestock Owner.
d) The Landowner isn't responsible for animals that are lost to illness, lightning, bloat, thieves or wolves.
> Tell the neighbors whose animals they are, and give them a phone number. They'll see the open gate before you do.
## Money {#money}
[by=head] a) The price is **{head} for each animal, each month**. The Livestock Owner pays {hold} when the animals come, and the rest on the 1st of each month. Part of a month is counted by the day.
[by=acre] a) The price is **{acre} for each acre, for {acres} acres**. The Livestock Owner pays {hold} when the animals come, and the rest by August 1.
b) The Livestock Owner keeps a list of the days when animals came and went, and shows it.
c) If the rent isn't paid, the Landowner has any lien on the animals that the state's law gives.
## Other people on the land {#others}
The Landowner keeps the right to walk the land, hunt, and let others hunt, and warns the Livestock Owner before anyone shoots. The Livestock Owner uses the Pasture only for grazing.
## Insurance {#insurance}
The Livestock Owner carries farm liability insurance of at least $1,000,000 and names the Landowner on it.
+law Minnesota | the state courts in Otter Tail County, Minnesota
+general
+sign landowner | {land}
+sign livestock | {stock} | by
`;
