export default String.raw`
slug: hunting-lease
title: *Hunting* lease
name: Hunting lease agreement
also: deer lease agreement, hunting land lease, hunting club lease, duck lease contract, hunting permission form paid, waterfowl lease, turkey lease
use: Rents land for a season to hunters who follow the rules: how many, which game, where the stands go, and who's insured.
kind: contract
area: real-estate
when: Hunters will pay to use your land, or you're tired of public land on opening day.
not: You're letting a friend hunt for free. Still write down your yes, but a paid lease can cost you legal protection.
sign: The landowner, and every hunter by name.
state: Free or paid | nearly every state protects owners who let people hunt for free. Many take that away once you charge.
state: Texas | an owner who rents land for hunting needs a hunting lease license from the state.
state: Blaze orange, seasons, limits and Sundays | are the state's business. No lease can change them.
law: Texas's license for hunting leases | Tex. Parks & Wild. Code § 43.042 | https://statutes.capitol.texas.gov/Docs/PW/htm/PW.43.htm#43.042
law: How one state protects free access | N.Y. Gen. Oblig. Law § 9-103 | https://newyork.public.law/laws/n.y._general_obligations_law_section_9-103
law: Ducks, geese and doves | 16 U.S.C. § 703 | https://www.law.cornell.edu/uscode/text/16/703
q: What's it worth? | It depends on the land, the game and who lives nearby. Call two people who lease in your county, or ask its extension office.
q: Do the hunters need insurance? | Yes. Hunting clubs and landowner groups sell policies made for leases, and they can cover the landowner, too.
with: fishing-access, grazing-lease, farmland-lease, activity-waiver
---
@ The people
land: Landowner | Karin Halvorsen
lead: Hunter in charge | Travis Boone
group: All the hunters, by name | Travis Boone\nEli Boone, age 15\nMarcy Holt\nDel Whitaker | lines
date: Date | 2027-07-15 | date
@ The land
where: The land, with acres | 160 acres north of County Road 30, Story County, Iowa, as shown on the map attached | long
off: Where nobody goes | within 300 yards of the house and barns, and in the east field until the beans are out | long
@ The season
game: What may be hunted | white-tailed deer and wild turkey
how: With what | bow, muzzleloader and shotgun with slugs. No rifles. | long
from: From | 2027-09-15 | date
until: Until | 2028-01-31 | date
@ The money
rent: Rent | 2400 | money
half: Paid now | 1200 | money
rest: The rest by | 2027-09-01 | date
hold: Deposit for gates, fences and trash | 300 | money
@ The rules
guest: Guests | one at a time, with a hunter from the list, after a text to the landowner
stand: Stands and blinds | portable ones only, up from September 1 to February 15, with a name on each
cars: Vehicles | on the lane and the field edge, and not when it's muddy
---
# Hunting lease
**{land}** (the **"Landowner"**) lets the hunters named here (the **"Hunters"**) hunt on {where} (the **"Land"**). **{lead}** speaks for them and is responsible for the group. This is dated {date}.
## Who {#who}
- {group}
Guests: {guest}. **Nobody else hunts here.** The Hunters can't rent this to others, or sell hunts.
## What, where and when {#what}
a) The Hunters can hunt **{game}**, with {how}
b) From {from} until {until}, during legal hours.
c) Off limits: {off}
d) The Landowner can still use the Land, and won't let anyone else hunt this game there during that time, except: ____________________.
> Mark houses, roads, cattle and property lines on the map, and give every hunter a copy. The neighbor's land starts sooner than they think.
## The rules {#rules}
Every Hunter:
- has the licenses and tags that the state wants, and follows every season and limit
- **knows the target and what's behind it**, and never shoots toward a house, a road, animals or another hunter
- wears orange when the state says so, and a harness in every tree stand
- drinks no alcohol until the guns are put away
- unloads before getting into a car, crossing a fence or climbing a tree
- closes gates, takes out trash and shells, and lights no fires
- stays off standing crops
- tells the Landowner before going after a wounded animal onto someone else's land, and asks that neighbor
Someone under 18 hunts only within reach of an adult from the list.
Stands: {stand}. Vehicles: {cars}. No nails or screws in trees.
## Money {#money}
a) The rent is **{rent}**: {half} now, and the rest by {rest}.
b) The Hunters also leave a deposit of {hold}. It comes back within 30 days after the season, less the cost of what was broken or left behind.
c) There's no refund if the hunting is poor. The Landowner promises a place, not a deer.
## Risk and insurance {#risk}
a) Hunting is dangerous: guns, falls from stands, cold, holes, old wire, other hunters. Each Hunter knows that, and accepts it.
b) As far as the law allows, the Hunters won't sue the Landowner for injuries that come from those ordinary dangers. The Landowner has told them about these hidden ones: ____________________.
c) **The Hunters carry liability insurance of at least $1,000,000** that covers hunting on leased land and names the Landowner. They show proof before the first hunt.
d) The Hunters pay for harm that they or their guests do to people, animals, crops, fences and buildings.
> Fill in the blank about hidden dangers, honestly: the old well, the sinkhole, the bull. A release rarely covers what you knew and didn't say.
## If a rule is broken {#broken}
The Landowner can send anyone home that day for an unsafe act, drinking or breaking the game laws. If it's serious, or happens twice, the Landowner can end this for everyone, and keep the rent.
+law Iowa | the state courts in Story County, Iowa
+sign landowner | {land}
+sign lead_hunter | {lead}
+sign hunter | Another hunter:
+sign hunter_two | Another hunter:
+sign parent | Parent, for a hunter under 18:
`;
