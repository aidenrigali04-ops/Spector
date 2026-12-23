export default String.raw`
slug: snow-removal
title: *Snow removal* contract
name: Snow removal contract
also: snow plowing contract, snow and ice management agreement, commercial snow removal contract, driveway plowing agreement, salting and deicing contract
use: Says how many inches bring out the plow, by what hour it's clear, where the piles go, and who answers for ice.
kind: contract
area: business
when: You plow, or you have a driveway, a parking lot or a sidewalk in a place with winter.
not: You want lawn care too. Add the [landscaping-contract] for the rest of the year.
sign: The owner or manager, and the plower, before the first storm.
state: Sidewalks | many towns fine the owner, not the plower, if snow stays too long after a storm. Look up how many hours you have.
state: Colorado | if the client tells the plower in writing not to plow or salt something, neither can make the other pay for its own carelessness there. Illinois has a law like it.
law: Colorado's rule for snow contracts | Colo. Rev. Stat. § 13-21-129 | https://colorado.public.law/statutes/crs_13-21-129
q: By the push or by the season? | By the push is cheaper in a mild winter. By the season lets you sleep. The plower feels the opposite, so some split the difference with a cap.
q: Who's responsible if someone slips? | Often both the owner and the plower, for what each did wrong. A log with times and photographs is the best defense for either.
with: landscaping-contract, property-management-agreement, commercial-lease
---
@ The people
plow: Plower | North Fork Plowing, Inc.
owner: Client | Cedar Commons Condominium Association
where: Address | 400 to 432 Cedar Way, Duluth, MN 55811
date: Date | 2027-09-15 | date
@ The season
from: From | 2027-11-01 | date
until: Until | 2028-04-15 | date
@ When and where
inches: Inches of snow that bring out the plow | 2 | number
clear: Clear by | 7:00 a.m.
hours: During the day, within this many hours after it stops | 4 | number
areas: What gets cleared | Main drive and 48 parking spaces\nSidewalks along Cedar Way\nSteps and ramps to all four entrances | lines
pile: Where the piles go | the north end of the lot, never on the hydrant or in the spaces for people with disabilities | long
ice? Salt or sand | *yes: After every plowing, and for ice alone | ask: Only when asked
@ The money
pay? Price | *push: For each visit | season: For the whole season
push: Price for each visit | 285 | money
season: Price for the season | 6400 | money
most: If there's more than this many inches in the season | 90 | number
over: Each extra visit after that | 240 | money
salt: Price of each salting | 95 | money
---
# Snow removal contract
**{plow}** (the **"Plower"**) will clear snow and ice for **{owner}** (the **"Client"**) at {where}, from {from} until {until}. This is dated {date}.
## When the Plower comes {#when}
a) The Plower watches the weather and comes **without being called when {inches} inches have fallen**.
b) Snow that falls overnight is cleared by **{clear}**. Snow that falls during the day is cleared within {hours} hours after it stops.
c) In a long storm, the Plower keeps one lane and the main walk open, and finishes when it's over.
d) If the wind blows it back, or the town's plow blocks the drive, the Client can call for another visit.
> Agree on where the inches are measured. A fixed board in the lot beats two people's memories.
## What gets cleared {#what}
a) The Plower clears:
- {areas}
b) The snow goes to {pile}. If the piles get too big, hauling them away costs extra, after the Client says yes.
c) {ice=yes:The Plower spreads salt or sand after every plowing, and also when there's ice and no snow.}{ice=ask:The Plower spreads salt or sand only when the Client asks. **The Client watches for ice.**} Below about 15 degrees ordinary salt stops working, so the Plower uses something that does.
d) Before the first snow, the Client moves things that could be hit, and the Plower puts up stakes along the edges.
> {ice=ask:This saves money and moves the risk to the client. Somebody has to look at the walk every cold morning.}{ice=yes:Melting snow freezes again at sunset. Ask the plower to come back on the first cold night after a thaw.}
## Money {#money}
[pay=push] a) Each visit costs **{push}**, and each salting {salt}.
[pay=season] a) The season costs **{season}**, in five equal parts from November to March, salt included. If more than {most} inches fall, each visit after that costs {over}.
b) The Client pays within 15 days after each bill. The Plower can stop, with three days' notice, if a bill is 30 days late.
## Keeping a log {#log}
**For every visit the Plower writes down when it came and left, how much snow there was, and what it did**, and takes a picture. It keeps this for four years, and the Client can have a copy.
## Who's responsible {#who}
a) The Plower can't promise dry pavement. Snow and ice are slippery even after good work.
b) Each side is responsible for its own carelessness, and neither has to pay for the other's.
c) The Client looks around too, and tells the Plower right away about ice, a bad drain or a fall.
d) The Plower fixes damage that it does to curbs, grass and fences by May 15. It isn't responsible for things under the snow that nobody marked.
e) The Plower carries at least $1,000,000 in liability insurance **that covers snow and ice**, and workers' compensation.
> Many ordinary policies leave snow work out. Read the certificate, not just the amount.
## Ending it {#end}
Either of us can end this if the other breaks it and doesn't fix that within 5 days after a written notice. If the Plower misses two storms, the Client can hire someone else, and the Plower pays the extra cost.
+disputes Minnesota | the state courts in St. Louis County, Minnesota
+general
+sign client | {owner} | by
+sign plower | {plow} | by
`;
