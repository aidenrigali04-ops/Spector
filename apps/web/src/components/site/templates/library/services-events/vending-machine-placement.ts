export default String.raw`
slug: vending-machine-placement
title: *Vending machine* placement agreement
name: Vending machine placement agreement
also: vending machine contract, vending machine location agreement, vending commission agreement, snack machine contract, claw machine placement, ice machine placement agreement
use: Puts a machine in someone's lobby, splits the money, and says who mops up when it leaks.
kind: contract
area: business
when: You own machines and need places, or your break room needs snacks.
not: You're renting out a corner for someone to run a shop. Use the [commercial-lease].
sign: The owner of the machine, and the owner or manager of the place.
state: Sales tax and licenses | most states tax vending sales, and many want a sticker or a permit on each machine. The machine's owner deals with that.
state: Wheelchair users | in a place that's open to the public, the coin slot and buttons have to be within reach.
law: Places open to the public, and people with disabilities | 42 U.S.C. § 12182 | https://www.law.cornell.edu/uscode/text/42/12182
law: Calories on the machine, for owners of 20 or more | 21 C.F.R. § 101.8 | https://www.law.cornell.edu/cfr/text/21/101.8
q: What's a normal share for the place? | Often between 5 and 20 percent of sales. Small places often get none, because the machine is the favor.
q: How does the place know what was sold? | Most machines now count every sale and can send a report. Ask for it.
with: consignment-agreement, equipment-rental, commercial-lease
---
@ The people
vend: Machine owner | Pocket Change Vending, LLC
place: Place | Ironside Climbing Gym, Inc.
date: Date | 2027-03-01 | date
@ The machine
what: What it is, with serial number | one snack and drink machine, Royal 660, serial no. RV-20418
spot: Where it stands | the front lobby, next to the water fountain
sells: What it sells | water, seltzer, nuts, fruit bars and chalk
@ The deal
share: The place's share of sales, in percent | 12 | number
pay: Paid every | month, by the 15th
fill: Filled at least | once a week
fix: Fixed within, in business days | 3 | number
only? The only machines of this kind? | *yes: Yes | no: No
@ How long
start: Starts on | 2027-03-15 | date
years: Years | 2 | number
low: Can be removed if sales in a month fall below | 150 | money
---
# Vending machine placement agreement
**{vend}** (the **"Vendor"**) will put this machine in **{place}** (the **"Place"**): {what} (the **"Machine"**). This is dated {date}.
## The spot {#spot}
a) The Machine stands in {spot}. The Place provides the space and ordinary electricity, free.
b) The Place doesn't move it, unplug it or cover it, and lets the Vendor in during opening hours.
c) {only=yes:The Place won't let anyone else put in a machine that sells the same kind of thing.}{only=no:The Place can have other machines.}
> Measure the door, the elevator and the outlet first. A full-size machine weighs 700 pounds and needs its own circuit.
## The Machine {#machine}
a) **The Machine and everything in it belong to the Vendor.** They never become part of the building, and nobody the Place owes money to can take them.
b) The Vendor sells {sells}. It sets the prices, and tells the Place before it changes them by more than a quarter.
c) It fills the Machine at least {fill}, keeps it clean, throws out anything that's past its date, and fixes it within {fix} business days.
d) It puts its phone number on the front. **People who lose money get it back from the Vendor**, not from the Place's front desk.
## Money {#money}
a) The Vendor pays the Place **{share} percent of sales**, after sales tax, every {pay}, with a report from the Machine's own counter.
b) The Vendor pays the taxes and permits for the Machine.
c) The Place can ask to see a year's records once a year.
## If it breaks, leaks or gets robbed {#damage}
a) The Vendor pays for damage or injury that the Machine causes, and carries at least $1,000,000 in liability insurance.
b) The Place takes ordinary care of it, and calls when something's wrong. It isn't responsible for theft or vandalism that it didn't cause.
## How long {#term}
a) This starts on {start} and lasts {years} years. After that it goes on month to month.
b) Either side can end it with 60 days' notice after the first year, or if the other breaks it and doesn't fix that within 15 days.
c) The Vendor can take the Machine out with 14 days' notice if sales stay below {low} a month for three months.
d) When it ends, the Vendor removes the Machine within 10 days, leaves the floor clean, and pays what's owed.
+law Utah | the state courts in Salt Lake County, Utah
+general
+sign vendor | {vend} | by
+sign place | {place} | by
`;
