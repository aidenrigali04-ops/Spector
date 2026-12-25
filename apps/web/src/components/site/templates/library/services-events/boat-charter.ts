export default String.raw`
slug: boat-charter
title: *Boat* charter agreement
name: Boat charter agreement
also: bareboat charter agreement, yacht charter contract, fishing charter agreement, boat rental agreement, sailing charter contract, pontoon rental agreement
use: Hires a boat for a day or a week, with a captain or without, and says plainly who's in command.
kind: contract
area: business
when: You charter your boat, or you've promised the family a day on the water.
not: You're selling the boat. Use the [bill-of-sale]. For a slip or a mooring, use the [parking-space-rental] as a start.
sign: The owner, and whoever's chartering.
state: Coast Guard rules | anyone who carries paying passengers on a boat with an engine needs a captain's license.
state: Without a captain | the renter takes over the whole boat, and has to be free to choose the captain. If the owner insists on one, the Coast Guard sees a passenger boat.
state: Boater education | many states want a boating safety card from whoever's at the helm.
law: Who has to be licensed | 46 U.S.C. § 8903 | https://www.law.cornell.edu/uscode/text/46/8903
law: What a passenger for hire is | 46 U.S.C. § 2101 | https://www.law.cornell.edu/uscode/text/46/2101
law: Credentials for small passenger boats | 46 C.F.R. § 15.605 | https://www.law.cornell.edu/cfr/text/46/15.605
q: How many people can come? | With an ordinary boat and a captain, usually six paying passengers. More than that, and the boat itself must be inspected.
q: Who decides whether we go? | The captain, always. Nobody argues with a captain about weather.
with: equipment-rental, activity-waiver, bill-of-sale
---
@ The people
owner: Owner | Saltbox Charters, LLC
guest: Who's chartering | Winifred Hale
date: Date | 2027-06-02 | date
@ The boat
boat: Name, make and length | Second Wind, a 34-foot Catalina sloop
number: Documentation or registration number | official no. 1093348
most: Most people on board | 6 | number
crew? Who runs it | *captain: The owner's captain | bare: Whoever's chartering
captain: Captain, and license number | Eli Marchetti, Master 50 Ton, no. 3882014
helm: Who will be in command, and their experience | Winifred Hale, 14 years of sailing, two bareboat charters in Maine | long
@ The trip
from: From | July 17, 2027, at 9:00 a.m.
until: Until | July 17, 2027, at 5:00 p.m.
where: Leaves from, and where it can go | Dolphin Marina, Harpswell, Maine. Casco Bay only, by daylight. | long
@ The money
price: Price | 780 | money
hold: Paid now | 300 | money
damage: Damage deposit | 750 | money
in: What's included | fuel, ice, life jackets for everyone, and snorkel gear
@ Changing plans
days: Days' notice to cancel for free | 14 | number
---
# Boat charter agreement
**{owner}** (the **"Owner"**) charters **{boat}** (the **"Boat"**), {number}, to **{guest}** (**"you"**). This is dated {date}.
## The trip {#trip}
a) From {from} until {until}. {where}
b) No more than **{most} people**, children and babies included.
c) Included: {in}.
## Who's in command {#command}
[crew=captain] a) **{captain}, is the captain, and has the last word** on where the Boat goes, how fast, and whether it leaves the dock.
[crew=captain] b) The captain works for the Owner, and holds the license that carrying passengers takes.
[crew=bare] a) **You're taking over the whole Boat for this time.** You're in command, or you choose and pay a captain yourself. The Owner doesn't provide one or insist on one.
[crew=bare] b) At the helm: {helm}. The Owner can ask to see it done before you leave.
[crew=bare] c) You won't take money from anyone on board. If you did, you'd need a captain's license.
> {crew=captain:Ask to see the license and its date. A good captain is proud of it.}{crew=bare:Pay attention to who picks the captain. If the owner does, this isn't a bareboat charter, whatever the paper says, and the insurance may not pay.}
## Safe on the water {#safe}
a) Everyone hears a safety talk before leaving: life jackets, the radio, fire, and someone overboard.
b) Children under 13 wear a life jacket whenever the Boat is moving.
c) Nobody who runs the Boat drinks alcohol or uses drugs. There's a law for that, as there is for cars.
d) Nobody swims while the engine is running.
e) If someone is hurt, call the Coast Guard on channel 16, then the Owner.
## The Boat {#boat}
a) The Owner hands over a Boat that's clean, sound and equipped as the Coast Guard requires.
b) We go over it together, with a list and pictures, before and after.
c) You bring it back on time, clean, and as you found it. You pay for what's broken or lost, except for ordinary wear and things that would have failed anyway.
d) No pets, no red wine on the teak, and no shoes with black soles, unless the Owner says yes.
e) If it breaks down through no fault of yours, you get your money back for the time lost.
## Money {#money}
a) The price is **{price}**. You pay {hold} now, and the rest a week before.
b) You leave a damage deposit of {damage}. It comes back within 7 days, less the cost of any damage, with a list.
[crew=captain] c) A tip for the captain is customary, and up to you.
## Weather, and changing plans {#weather}
a) {crew=captain:The captain decides whether it's safe to go.}{crew=bare:Either of us can say that it isn't safe to go.} If it isn't, you choose a new date or get everything back.
b) If you cancel at least {days} days before, you get everything back. After that, the Owner keeps what was paid at signing, and the full price in the last 48 hours, unless someone else takes the day.
c) If the Owner cancels, you get everything back that day.
## Insurance, and who's responsible {#insurance}
a) The Owner insures the Boat for this kind of charter, for at least $1,000,000, and shows proof when asked.
b) Boating has risks: waves, slippery decks, sun, cold water and drowning. You accept the ordinary ones, for yourself. This doesn't cover the Owner's or the captain's carelessness.
c) Each side is responsible for what it does wrong.
+disputes Maine | the state courts in Cumberland County, Maine
+general
+sign guest | {guest}
+sign owner | {owner} | by
`;
