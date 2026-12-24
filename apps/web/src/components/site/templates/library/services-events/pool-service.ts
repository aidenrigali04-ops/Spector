export default String.raw`
slug: pool-service
title: *Pool* service agreement
name: Pool service agreement
also: pool cleaning contract, swimming pool maintenance agreement, pool maintenance contract, pool opening and closing contract, spa service agreement
use: Weekly cleaning and chemicals, what costs extra, and who watches the gate.
kind: contract
area: business
when: You service pools and spas, or you'd like to swim in yours and not study its chemistry.
not: You're building or replastering one. Use the [home-improvement-contract].
sign: The owner and the pool company.
state: Licenses | Florida, California and Connecticut license some or all pool work, and other states do too. Ask which kind yours needs.
state: Fences and gates | nearly every state or town has a rule about them, because small children drown quietly and fast.
state: Pools that the public or tenants use | have extra rules, on drain covers, testing and records.
q: Why pay when it's raining? | Rain is when a pool goes green. It dilutes the chlorine and washes in leaves.
q: Who's responsible for the gate? | You are, always. The crew latches it when it leaves, but it's there for twenty minutes a week.
with: landscaping-contract, handyman-agreement, short-term-rental
---
@ The people
crew: Pool company | Clearwater Pool Care, LLC
owner: Client | Ernesto and Paula Vidal
where: Address | 7714 Desert Willow Drive, Scottsdale, AZ 85255
date: Date | 2027-04-05 | date
@ The work
often? How often | *week: Every week | two: Every two weeks
day: Day | Wednesday
pool: The pool | 14,000 gallons, salt water, with a spa and an automatic cover
does: Every visit | Test the water and balance it\nSkim, brush the walls and vacuum if needed\nEmpty the baskets\nCheck the pump, filter, heater and salt cell\nLeave a note with the readings | lines
filter: Clean the filter every, in months | 3 | number
@ The money
price: Price a month | 165 | money
chem? Chemicals | *in: Ordinary ones are included | out: Charged at cost
fix: Repair without asking up to | 100 | money
green: Bringing back a green pool | 350 | money
---
# Pool service agreement
**{crew}** (the **"Company"**) will look after the pool of **{owner}** (the **"Client"**) at {where}: {pool}. This is dated {date}.
## Every visit {#visits}
a) The Company comes {often=week:every week}{often=two:every two weeks}, on {day}, and will:
- {does}
b) It cleans the filter every {filter} months.
c) If there's lightning or a holiday, it comes within two days.
d) **It latches the gate and closes the cover every time**, and takes a picture of it.
> The photograph protects both of you. It takes three seconds.
## What the Client does {#client}
a) Keeps the water at the middle of the tile, and the pump running for as long as the Company says.
b) Keeps the fence, the gate and the alarms working, and the dog inside on {day}.
c) Tells the Company before a party, a long trip, or adding any chemical.
d) **Is responsible for the safety of everyone in and around the pool.** The Company cleans it. It doesn't watch it.
## Swimming afterward {#swim}
The Company leaves a note if nobody should swim yet, and until when. If the drain cover is ever loose, broken or missing, nobody swims until it's fixed.
## Money {#money}
a) The price is **{price} a month**, paid on the first. {chem=in:Ordinary chemicals are included. Special treatments are charged at cost, after asking.}{chem=out:Chemicals are charged at cost, with a list each month.}
b) The Company can fix small things that cost up to {fix} without asking. For anything more, it sends a price and waits for a yes.
c) If the pool goes green because the pump was off, the water was low or visits were canceled, bringing it back costs {green}. If it's the Company's fault, it's free.
## If something breaks {#breaks}
a) The Company pays for what it damages. It isn't responsible for old pumps, cracked plaster, ground movement, or stains that were there before.
b) It takes pictures of the pool and equipment on the first visit, and gives the Client a copy.
c) It carries at least $1,000,000 in liability insurance, has the license that the state wants, and stores chemicals off the property.
## Ending it {#end}
Either of us can end this with 30 days' notice. The Company leaves the last readings and gives back keys and codes.
+disputes Arizona | the state courts in Maricopa County, Arizona
+general
+sign client | {owner}
+sign company | {crew} | by
`;
