export default String.raw`
slug: drone-services
title: *Drone* services agreement
name: Drone services agreement
also: drone photography contract, aerial photography agreement, UAV services contract, drone pilot contract, real estate drone contract, drone inspection agreement, Part 107 contract
use: Hires a licensed drone pilot, and covers airspace, neighbors, wind and who owns the footage.
kind: contract
area: business
when: You fly for pay, or you need a roof, a field, a house or a wedding seen from above.
not: You want ordinary photographs. Use the [wedding-photography] or a [consulting-agreement].
sign: The client and the pilot. If someone else owns the land, get their yes as well.
state: Anyone who flies for pay | needs the FAA's remote pilot certificate, whatever the drone weighs.
state: Privacy | many states ban filming people where they expect to be alone, or flying low over someone's land.
state: Parks, stadiums, prisons and airports | have rules of their own, and some places are off limits.
law: The pilot's certificate | 14 C.F.R. § 107.12 | https://www.law.cornell.edu/cfr/text/14/107.12
law: 400 feet, and other limits | 14 C.F.R. § 107.51 | https://www.law.cornell.edu/cfr/text/14/107.51
law: Flying over people | 14 C.F.R. § 107.39 | https://www.law.cornell.edu/cfr/text/14/107.39
law: Night, crowds and controlled airspace | FAA, Commercial operators | https://www.faa.gov/uas/commercial_operators
q: Can they fly over my guests? | Only with certain drones, or if the guests are taking part in the flight. Plan the big aerial shot for before everyone sits down.
q: Do I need to ask the neighbors? | The law often doesn't say so. A knock on the door the day before does wonders.
with: wedding-photography, consulting-agreement, location-release
---
@ The people
pilot: Pilot | Skylark Aerial, LLC
who: Who'll fly, and their certificate | Renata Olsen, FAA remote pilot no. 4471902
client: Client | Ridgeline Realty Group
date: Date | 2027-05-10 | date
@ The job
what: What to film or photograph | the house, barn and 22 acres at 118 Ridge Road, for a sales listing | long
where: Where, and who owns the land | 118 Ridge Road, Stowe, Vermont, owned by Andrea Whitlock, who has agreed in writing | long
day: Date and time | May 18, 2027, at 7:00 a.m.
spare: Spare day, if the weather's bad | 2027-05-20 | date
get: What the client gets | 25 edited photographs in full size\nOne video of 90 seconds, with licensed music\nA map view of the property lines | lines
due: Ready within, in days | 5 | number
@ The money
price: Price | 650 | money
again: Coming back, if the client changes the plan | 200 | money
@ The footage
own? Who owns it | *pilot: The pilot, and the client can use it | client: The client
show? May the pilot show it? | *yes: Yes | no: No
---
# Drone services agreement
**{client}** (the **"Client"**) hires **{pilot}** (the **"Pilot"**) to fly a drone and film or photograph {what}. This is dated {date}.
## The flight {#flight}
a) {who} will fly, on **{day}**, at {where}.
b) If it's too windy, wet or foggy, we use the spare day: {spare}.
c) **The Pilot decides whether, when and how to fly.** If it isn't legal or safe, the answer is no, and nobody pushes.
> Morning light, no wind, and fewer people about. There's a reason that pilots like seven o'clock.
## The rules in the air {#rules}
a) The Pilot has the FAA certificate, and the drone is registered.
b) The Pilot checks the airspace and gets any permission that's needed near an airport.
c) The Pilot stays below 400 feet and keeps the drone in sight. The Pilot flies over people or moving cars only when the FAA's rules allow it.
d) The Client gets a yes from whoever owns the land where the drone takes off and lands, and tells the people who'll be there.
## Other people's privacy {#privacy}
The Pilot doesn't film into windows, yards or other places where people expect to be alone. If a neighbor or a face ends up in the picture by accident, the Pilot cuts it or blurs it when asked.
## What the Client gets {#get}
a) Within {due} days:
- {get}
b) One round of small changes is included. If the Client changes the plan and the Pilot has to come back, that costs {again}.
c) If the Pilot's equipment fails, the Pilot does it again free, or gives the money back.
## Whose footage {#own}
[own=pilot] a) The Pilot owns the copyright. **Once it's paid for, the Client can use the footage anywhere, forever, for its own business and for this property.** The Client can't sell it to others.
[own=client] a) Once it's paid for, the Client owns the footage, copyright included, and the Pilot signs it over in this agreement.
b) {show=yes:The Pilot can show it in a portfolio.}{show=no:The Pilot won't show it to anyone else.}
## Money {#money}
The price is **{price}**: half when booking, and half when the Client gets the files. If the weather keeps us grounded on both days, the Client chooses a new day or gets the money back.
## Insurance {#insurance}
a) The Pilot carries at least $1,000,000 in **aviation** liability insurance, and shows proof when asked.
b) The Pilot is responsible for damage or injury that the drone causes, unless the Client caused it.
> Ask to see the word "aviation" or "unmanned aircraft" on the policy. Ordinary business insurance leaves drones out.
+disputes Vermont | the state courts in Lamoille County, Vermont
+general
+sign client | {client} | by
+sign pilot | {pilot} | by
`;
