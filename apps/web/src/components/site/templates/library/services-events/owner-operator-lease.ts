export default String.raw`
slug: owner-operator-lease
title: *Owner-operator* lease agreement
name: Owner-operator lease agreement
also: truck lease agreement with carrier, trucking lease agreement, lease on to a carrier contract, owner operator agreement, independent trucker contract, motor carrier lease
use: Leases a trucker's own truck and driving to a carrier, with everything federal law says the lease must contain.
kind: contract
area: business
when: You own a truck and will haul under someone else's authority, or you're the carrier taking one on.
not: You just want to rent out a truck, with nobody driving it. Use the [equipment-rental].
sign: The owner-operator and the carrier. A copy rides in the truck.
state: California, New Jersey and some others | test hard whether a driver is really an employee, whatever a lease says. Get advice there first.
state: Trips inside one state | aren't covered by the federal rules, though many states have copied them.
law: What the lease must say | 49 C.F.R. § 376.12 | https://www.law.cornell.edu/cfr/text/49/376.12
law: What a carrier must do before it uses the truck | 49 C.F.R. § 376.11 | https://www.law.cornell.edu/cfr/text/49/376.11
law: Suing a carrier that breaks the rules | 49 U.S.C. § 14704 | https://www.law.cornell.edu/uscode/text/49/14704
q: How fast do I have to be paid? | Within 15 days after you turn in the logs and the papers the carrier needs to bill for the load.
q: Can they make me buy the truck, the fuel or the insurance from them? | No. A carrier can offer them. It can't make them a condition of the lease.
q: What can they take out of my pay? | Only what the lease lists, with how it's worked out. You're entitled to see the papers behind each one.
with: independent-contractor-agreement, equipment-rental, vehicle-bill-of-sale, security-agreement
---
@ Who
carrier: Carrier | Red Mesa Freight, Inc.
dot: Carrier's USDOT and MC numbers | USDOT 0000321, MC-000654
owner: Owner-operator | Ray Dominguez, doing business as Dominguez Hauling
date: Date of the lease | 2027-04-01 | date
start: The truck goes to work, date and time | April 5, 2027, 6:00 a.m.
@ The truck
truck: Truck: year, make and plate | 2021 Freightliner Cascadia, New Mexico plate 00-DHX-4
vin: Truck VIN | 1FUJHHDR5MLXX0412
trailer? Trailer | *carrier: The carrier's | own: The owner-operator's
@ The pay
pay? How pay is worked out | *share: A share of what the customer pays | mile: By the mile
share: Share of the freight bill, in percent | 76 | number
mile: Pay for each mile, loaded or empty | $1.42
fuel: Fuel surcharge | all of what the carrier collects goes to the owner-operator
@ Who pays for what
own: The owner-operator pays for | fuel and fuel taxes, tolls, repairs and tires, plates, and the heavy vehicle use tax | long
theirs: The carrier pays for | the permits for its authority, trailer upkeep, and lumpers who load and unload | long
take: What can be taken out of pay, and how it's worked out | Fuel bought on the carrier's card, at the pump price with its discount\nCash advances, at the amount advanced\nTruck damage insurance bought through the carrier, $210 a month | lines
@ The deposit held back
hold? Does the carrier hold an escrow deposit? | *yes: Yes | no: No
sum: Escrow deposit | 1500 | money
build: How it's built up | $100 from each week's pay, until it's full
uses: What it can be used for | Advances not yet paid back\nThe return of plates, permits and the carrier's logging device | lines
@ Insurance and ending
theircover: Carrier's liability insurance | 1000000 | money
mycover: Insurance the owner-operator carries | liability when driving without a load, $1,000,000, and damage to the truck | long
notice: Days' notice to end the lease | 30 | number
---
# Owner-operator lease agreement
**{carrier}** (the **"Carrier"**), {dot}, leases a truck and the driving of it from **{owner}** (the **"Owner-Operator"**). This is dated {date}.
## The truck {#truck}
a) The truck is a {truck}, VIN {vin}. The trailer is {trailer=carrier:the Carrier's}{trailer=own:the Owner-Operator's, and is part of this lease}.
b) The lease starts on {start}, when the Carrier gives a receipt for the truck, and runs until one side ends it as set out below.
c) **While it lasts, the Carrier has exclusive possession, control and use of the truck, and takes full responsibility for how it's operated**, as federal rules require.
> That line has to be there. The rules also say it doesn't, by itself, make the driver an employee.
d) The truck carries the Carrier's name and USDOT number. When the lease ends, the Owner-Operator takes them off and returns them, and the Carrier gives a receipt for the truck's return.
e) A copy of this lease stays in the truck.
## The pay {#pay}
[pay=share] a) The Carrier pays **{share} percent of what the customer is charged** for each load. With each payment, it gives a copy of the rated freight bill, or a computer printout that shows the same thing. Names of customers can be blacked out.
[pay=mile] a) The Carrier pays **{mile} for each mile**, loaded or empty, by the route in its mileage guide. The Owner-Operator can see that guide.
b) **Fuel surcharge:** {fuel}.
c) **The Carrier pays within 15 days** after the Owner-Operator turns in the logs and the papers that the Carrier needs to be paid by its customer. It can't wait until the customer has paid.
d) The Owner-Operator may see the Carrier's rates and tariffs at any time, however pay is worked out.
> Fifteen days is federal law, and so is the freight bill. If a carrier says "that's not how we do it," that's worth knowing now.
## Who pays for what {#costs}
a) **The Owner-Operator pays for:** {own}.
b) **The Carrier pays for:** {theirs}. It also pays any fine for a load that was too heavy or too big, unless the Owner-Operator caused it.
c) If the Carrier gets a refund or a credit for a plate that the Owner-Operator paid for, it passes on that share.
## What can come out of pay {#take}
a) The Carrier can take out only these:
- {take}
b) It explains each one, with the papers behind it, when it takes it.
c) **Damage to freight or property:** the Carrier can take it out only after it has given a written explanation of the damage, how it was worked out, and why the Owner-Operator is responsible.
d) **The Owner-Operator doesn't have to buy or rent anything from the Carrier** as a condition of this lease.
[hold=yes] ## The escrow deposit {#escrow}
[hold=yes] a) The Carrier holds a deposit of {sum}, built up by taking {build}. It can use it only for these:
[hold=yes] - {uses}
[hold=yes] b) It gives an account of every use on each pay statement, or once a month, and at any time the Owner-Operator asks.
[hold=yes] c) It pays interest every quarter, at no less than the average yield on 91-day Treasury bills.
[hold=yes] d) **It returns what's left, with a final account, within 45 days after the lease ends.**
## Insurance {#insurance}
a) The Carrier carries the liability insurance that federal law requires to protect the public, of at least {theircover}. It can't pass that duty on.
b) The Owner-Operator carries {mycover}.
c) If the Owner-Operator buys insurance through the Carrier, it gets a certificate for each policy, and a copy if it asks.
> "Bobtail" insurance covers you between loads. The carrier's policy usually doesn't.
## The driving {#driving}
a) The Owner-Operator has the right license and medical card, keeps true logs, takes the drug and alcohol tests that federal rules require, and keeps the truck safe.
b) **Nobody will make the Owner-Operator drive tired, sick, over hours or in an unsafe truck**, or punish them for refusing.
c) The Owner-Operator can turn down any load.
## Independent business {#business}
The Owner-Operator runs their own business. They choose routes, hours, repairs and whom to hire to drive, if that person qualifies. They pay their own taxes and workers' compensation or occupational accident insurance. Nothing here is meant to make them an employee.
> What happens on the road counts for more than this paragraph. A carrier that sets the hours and bars other work is building an employee.
## Ending it {#end}
a) Either side can end this with {notice} days' written notice, or at once if the other breaks it badly or it isn't safe to go on.
b) Loads under way are finished and paid for. The Owner-Operator returns the Carrier's plates, permits, cards and devices, and the Carrier gives the last pay within 15 days after the papers are in.
+law New Mexico | the state courts in Bernalillo County, New Mexico
+general
+sign carrier | {carrier} | by
+sign owner_operator | {owner}
`;
