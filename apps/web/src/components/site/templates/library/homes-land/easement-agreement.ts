export default String.raw`
slug: easement-agreement
title: *Easement* agreement for a shared driveway or path
name: Easement agreement
also: driveway easement, shared driveway agreement, right of way agreement, utility easement, well sharing agreement, access easement
use: Lets a neighbor cross or use part of your land for good, and says who fixes it and who pays.
kind: record
area: real-estate
when: A driveway, path, pipe or well serves one property and sits on another.
not: You only want to let someone cross for a while. A short letter you can take back is enough.
sign: Every owner of both properties, before a notary. Record it, or a later buyer may not be bound by it.
state: Most states | can give someone a right of way without any paper after 10 to 20 years of open use. An agreement ends that argument.
law: An interest in land must be in writing, in one state's words | Fla. Stat. § 689.01 | https://m.flsenate.gov/Statutes/689.01
q: Does it end when I sell? | Not this one. It belongs to the land, so the next owners on both sides have the same rights and duties. That's also why it has to be recorded.
q: Will the bank mind? | Ask it. A lender with a loan on the land may have to agree, or a foreclosure could wipe the easement out.
with: quitclaim-deed, home-purchase-agreement
---
@ The land that gives
giver: Owners | Leonard and Faye Dupree
giver_land: Their property | 118 Ridge Road, Berea, KY 40403, parcel 0047-22, recorded in Deed Book 611, page 204, Madison County | long
@ The land that gets
getter: Neighbors | Simone Achterberg
getter_land: Neighbors' property | 120 Ridge Road, Berea, KY 40403, parcel 0047-23, recorded in Deed Book 702, page 88, Madison County | long
@ The easement
date: Date | 2027-06-07 | date
part: The part that can be used | a strip 14 feet wide along the north edge of the Duprees' land, from Ridge Road to the neighbor's garage, as shown on the attached survey | long
for: What it's for | driving and walking to and from the neighbor's home, and one buried power line | long
paid: What's being paid | $1,500
@ Upkeep
split: Neighbors' share of upkeep, in percent | 70 | number
big: Repairs that need both to agree, above | 500 | money
snow: Who clears snow | whoever needs it first
---
# Easement agreement
This agreement is made on {date} between **{giver}** (the **"Owners"**), who own {giver_land} (the **"Owners' Land"**), and **{getter}** (the **"Neighbors"**), who own {getter_land} (the **"Neighbors' Land"**).
## The easement {#easement}
a) For {paid}, the Owners grant the Neighbors a permanent easement over {part} (the **"Easement Area"**), for {for}, and for nothing else.
b) It isn't exclusive. The Owners can use the Easement Area too, in any way that doesn't get in the Neighbors' way.
c) The Neighbors' family, guests, deliveries and repair people may use it. The public may not.
> Attach a survey or at least a drawing with measurements. "The old driveway" means something different after it's been repaved twice.
## Keeping it clear {#clear}
Nobody parks in the Easement Area, puts up a fence, gate or shed there, or plants anything that blocks it. A trailer that has to unload may stop for up to 30 minutes.
## Upkeep {#upkeep}
a) The parties keep the Easement Area safe and in the condition it's in today. The Neighbors pay {split} percent of what that costs and the Owners pay the rest.
b) Work that costs more than {big} needs both to agree first, except in an emergency. Neither will refuse work that's really needed.
c) Whoever damages it, with a heavy truck for example, pays for that repair alone.
d) Snow is cleared by {snow}.
> Take pictures on the day you sign. "The condition it's in today" is only useful if you can show it.
## If someone's hurt {#harm}
Each party pays for harm caused by its own carelessness or its guests'. Each keeps home insurance that covers the Easement Area.
## Changes and moving it {#changes}
a) The Owners may move the Easement Area at their own cost, once, if the new way is as good and the Neighbors agree in writing. They won't refuse without a good reason.
b) If the Neighbors' Land is ever divided or its use changes so much that many more people would cross, the parties will first agree on new terms.
## It stays with the land {#runs}
This agreement belongs to both properties. It binds and helps everyone who owns either of them later. It ends only if the owners of both sign and record a paper that says so, or if nobody uses the Easement Area for 10 years in a row.
## If there's a problem {#disputes}
The parties will talk, and then try a mediator, before going to court. A party that has to repair the other's share after 30 days' written notice may collect that share, with interest.
## A lender {#lender}
If there's a loan on the Owners' Land, the Owners will ask the lender to agree in writing that this easement stays even if the land is foreclosed.
+sign owner | Owner:
+sign owner_two | Owner:
+sign neighbor | {getter}
+witness 2
+notary {giver} and {getter}
`;
