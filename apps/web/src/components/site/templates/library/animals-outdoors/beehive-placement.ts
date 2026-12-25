export default String.raw`
slug: beehive-placement
title: *Beehives* on someone's land
name: Beehive placement agreement
also: apiary agreement, beekeeper landowner agreement, hive hosting contract, apiary lease, honey bee yard agreement, bee hive land use agreement, pollination hive agreement
use: Lets a beekeeper keep hives on a landowner's field, pays the rent in honey, and plans for sprays, stings and bears.
kind: contract
area: real-estate
when: You have bees and no meadow, or a meadow and no bees.
not: A grower is renting hives to pollinate a crop. That needs the number of frames, dates and a price for each hive.
sign: The landowner and the beekeeper, before the first hive comes.
state: Registration | most states make beekeepers register, and inspect hives for disease. Florida does.
state: Towns | many limit how many hives there can be, and how close to a fence or a road.
state: Taxes | in some states bees help land count as a farm, with a lower tax. Ask your county.
law: One state's rule on registering hives | Fla. Stat. § 586.045 | https://m.flsenate.gov/Statutes/586.045
law: Sprays and bees | EPA, Protecting pollinators | https://www.epa.gov/pollinator-protection
q: How much honey is fair? | Often a jar or two for each hive every year, or 5 to 10 percent of the crop. Most landowners would do it for the visit and the tomatoes.
q: What if someone is allergic? | Tell the beekeeper before the hives come. Put them far from doors, paths and play areas, and have a plan.
with: farmland-lease, grazing-lease, maple-tapping, hunting-lease
---
@ The people
land: Landowner | Agnes and Rolf Tanner
bee: Beekeeper | Silas Whitcombe, Long Meadow Honey
reg: Beekeeper's registration number | VT-3318
date: Date | 2027-04-10 | date
@ The place
where: Address of the land | 602 Tunbridge Road, Royalton, Vermont
spot: Where the hives will stand | along the south hedge of the upper meadow, about 200 yards from the house
count: Most hives | 12 | number
way: How the beekeeper gets there | by the farm gate on Tunbridge Road, and along the edge of the field
when: When the beekeeper can come | any day between 7 a.m. and dusk, and at night to move hives
@ What the landowner gets
rent? Rent | *honey: Honey | money: Money | none: Nothing but the bees
honey: How much honey | 12 one-pound jars every September
rent_sum: Rent a year | 150 | money
@ Living together
spray: Hours' notice before spraying anything | 48 | number
bears? Bears nearby? | *yes: Yes, so the beekeeper puts up an electric fence | no: No
know: What the beekeeper should know | A neighbor, Mrs. Pell, is allergic to stings. Cows use the lower meadow from June. | long
@ How long
from: From | 2027-05-01 | date
until: Until | 2029-11-15 | date
leave: Days' notice to end it early | 60 | number
---
# Beehive placement agreement
**{land}** (the **"Landowner"**) lets **{bee}** (the **"Beekeeper"**) keep up to **{count} hives** at {where}. This is dated {date}.
## The spot {#spot}
a) The hives stand {spot}.
b) The Beekeeper comes in {way}, {when}. The Beekeeper leaves gates the way they were, and doesn't drive on wet ground.
c) The Beekeeper can move the hives a little within the spot. Another place, or more hives, needs a yes.
> Go there together at noon. Bees want morning sun, a windbreak, water close by, and a flight path that doesn't cross your clothesline.
## What the Landowner gets {#rent}
[rent=honey] The rent is honey: **{honey}**, or the same value in money if it's a bad year for bees.
[rent=money] The rent is **{rent_sum} a year**, paid by June 1.
[rent=none] There's no rent. The bees are thanks enough.
The hives, the bees, the honey and the wax belong to the Beekeeper, always.
## Taking care of the bees {#care}
a) The Beekeeper is registered (no. {reg}), follows the state's rules, and treats or removes sick hives right away.
b) The Beekeeper checks on them at least every two weeks from April to September, keeps water near the hives, and leaves the place tidy.
c) The Beekeeper picks up a swarm within a few hours of a call, if it can be reached safely.
d) The Beekeeper puts up a sign with a name and a phone number{bears=yes:, and an electric fence, with a warning on it}.
> A water source from day one keeps the bees out of the neighbor's pool. Once they've chosen a pool, they won't change their minds.
## Sprays {#spray}
**The Landowner tells the Beekeeper at least {spray} hours before anyone sprays** weeds or insects within sight of the hives, says what it is, and sprays after sunset, when the bees are home. If a neighbor plans to spray and the Landowner hears about it, the Landowner passes it on.
## Stings {#stings}
a) Good to know: {know}
b) The Landowner tells visitors and workers where the hives are, and keeps children, dogs and mowers at least 30 feet away.
c) The Beekeeper brings calm bees, and replaces the queen of a hive that turns mean.
d) Bees sting, even good ones. Each side accepts that, for itself.
## Who's responsible {#who}
a) The Beekeeper pays for harm that comes from the Beekeeper's carelessness, and carries liability insurance of at least $500,000 that covers bees.
b) The Landowner isn't responsible for hives that are hurt by weather, bears, thieves or disease. The Landowner pays if the Landowner, or someone working for them, sprays without notice or knocks them over.
## How long {#term}
a) From **{from}** until **{until}**.
b) Either side can end it with {leave} days' notice. **Hives can't be moved in deep winter**, so if that time ends between December and March, the Beekeeper has until April 30.
c) If the Landowner sells the land, the Landowner tells the buyer about the hives, and the Beekeeper has at least {leave} days.
d) When it ends, the Beekeeper takes everything away and leaves the meadow as it was.
+law Vermont | the state courts in Windsor County, Vermont
+sign landowner | {land}
+sign beekeeper | {bee}
`;
