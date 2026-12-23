export default String.raw`
slug: short-term-rental
title: *Short-term* rental agreement
name: Short-term rental agreement
also: vacation rental agreement, Airbnb house rules agreement, cabin rental agreement, holiday let contract, guest agreement
use: Rents a home for a few nights: the dates, the money, the house rules, and what happens if plans change.
kind: contract
area: real-estate
when: Guests book your cabin, apartment or guest house directly with you.
when: You list on a booking site and want guests to sign your own rules as well.
not: They'll stay longer than a month. In many states they then become tenants. Use the [month-to-month-lease].
sign: The guest who books, who must be an adult staying there.
state: Many cities and counties | require a license or permit, a lodging tax and a safety inspection. Some don't allow short stays at all in certain areas.
state: Florida, Arizona, Tennessee and others | limit how far cities can go in banning them, but still ask for registration.
law: When renting out your own home is tax free, and when it isn't | IRS, Topic no. 415 | https://www.irs.gov/taxtopics/tc415
law: Who you can't turn away | 42 U.S.C. § 3604 | https://www.law.cornell.edu/uscode/text/42/3604
q: Does my home insurance cover guests? | Usually not. Ask for a policy, or an addition to yours, written for short-term rentals before the first guest arrives.
q: Can I have cameras? | Outside, if you tell guests where they are. Never inside. Booking sites ban them, and it can be a crime.
with: move-in-checklist, activity-waiver
---
@ Who
owner: Owner | Patrice and Glen Hollis
guest: Guest who's booking | Renata Silva
others: Everyone else who's staying | Marco Silva, and Lena and Theo, ages 9 and 12 | long
phone: Guest's phone | (555) 010-0136
@ The stay
home: The home | the cabin at 91 Loon Point Road, Rangeley, ME 04970 | long
in: Arrival | 2027-07-10 | date
out: Departure | 2027-07-17 | date
times: Check-in and check-out times | 4 p.m. and 10 a.m.
most: Most people allowed at any time | 6 | number
@ The money
rent: Price for the stay | 1750 | money
clean: Cleaning fee | 120 | money
tax: Lodging tax | 168.30 | money
total: Total | 2038.30 | money
half: Paid now to hold the dates | 1019.15 | money
rest: The rest is due | 2027-06-10 | date
damage: Damage deposit | 300 | money
@ The rules
rules: House rules | No smoking inside, and no fires when there's a ban\nNo parties\nLife jackets for children on the dock\nQuiet on the water after 10 p.m.\nDogs are welcome, off the beds | lines
know: What guests should know | the water is from a well, the road isn't paved, and the phone signal is weak | long
urgent: Who to call if something breaks | Glen Hollis, (555) 010-0188, at any hour
---
# Short-term rental agreement
**{owner}** (the **"Owner"**) rents {home} (the **"Home"**) to **{guest}** (the **"Guest"**, {phone}) for a vacation stay.
## The stay {#stay}
| Arrival and departure | {in} to {out}
| Times | {times}
| Who's staying | {guest}, and {others}
| Most people at any time, visitors included | {most}
The Guest is a visitor, not a tenant, and must leave on the last day. The Owner may refuse more people than the number above.
## Price {#price}
| The stay | {rent}
| Cleaning | {clean}
| Lodging tax | {tax}
| **Total** | **{total}**
a) The Guest pays {half} now to hold the dates, and the rest by {rest}, with a damage deposit of {damage}.
b) The Owner returns the deposit within seven days after the stay, less the cost of any damage, with pictures.
## If plans change {#cancel}
a) If the Guest cancels 30 days or more before arrival, they get everything back except $50. From 14 to 29 days before, they get half. After that they get nothing, unless the Owner rents the dates to someone else.
b) If the Owner cancels, or the Home isn't as described and it can't be fixed within a day, the Guest gets everything back.
c) If an official order, a storm or a fire makes it impossible to travel there or stay, the Guest can choose a refund for the nights lost or new dates.
> Short, clear steps beat "no refunds". Guests who know the rules argue less, and leave kinder reviews.
## House rules {#rules}
- {rules}
The Guest answers for everyone in the group. If the group breaks these rules in a serious way, the Owner may ask them to leave without a refund.
## Good to know {#know}
{^know}.
If something breaks, call {urgent}. The Owner will fix anything that affects safety, water, heat or the kitchen as soon as it can be done, or give back part of the price.
## Safety {#safety}
a) The Home has working smoke and carbon monoxide alarms, a fire extinguisher and a first aid kit. The way out in a fire is on the back of the front door.
b) Water, docks, stairs, stoves and hot tubs can be dangerous. The Guest watches over children at all times, and uses these at their own risk. The Owner still answers for their own carelessness.
c) There are no cameras inside. If there are any outside, a sign shows where.
> Test the alarms between every stay and write the date down.
## Coming in {#entry}
The Owner comes in during the stay only to fix something, with notice, or in an emergency.
## When you leave {#out}
Wash the dishes, take out the trash, close the windows, and leave the key where you found it. The cleaning fee covers the rest.
+law Maine | the state courts in Franklin County, Maine
+sign owner | {owner}
+sign guest | {guest}
`;
