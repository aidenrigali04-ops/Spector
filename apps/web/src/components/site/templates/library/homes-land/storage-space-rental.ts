export default String.raw`
slug: storage-space-rental
title: *Storage space* rental agreement
name: Storage space rental agreement
also: garage rental agreement, storage unit agreement, shed rental contract, barn storage agreement, boat or RV storage agreement
use: Rents out a garage, shed, barn or basement so someone can keep their things there, and nothing else.
kind: contract
area: real-estate
when: You're renting space in a private garage, barn or basement for boxes, a boat, a car or tools.
not: Someone will work or sleep there. That needs a real lease.
not: You run a self-storage business. State laws give you special rights and set the words you must use.
sign: The owner of the space and the person storing things.
state: Every state | has a law for self-storage businesses that lets them sell what's left behind, after set notices. A private owner usually doesn't get that shortcut.
law: Selling someone's things that you're holding, under one common law | U.C.C. § 7-210 | https://www.law.cornell.edu/ucc/7/7-210
q: Whose insurance covers the things? | The owner of the things. Your homeowner's policy probably covers yours only. Ask the renter to add this address to their policy.
q: Can I open the boxes? | Only in an emergency, or if you have a real reason to think there's something dangerous or illegal inside. Say so in writing afterwards.
with: parking-space-rental, bill-of-sale
---
@ Who
owner: Owner of the space | Curtis Boyle
owner_address: Owner's address | 330 Quarry Road, Montpelier, VT 05602 | long
renter: Person storing things | Annika Strand
renter_address: Their address and phone | 5 Elm Terrace, Montpelier, VT 05602, (555) 010-0159 | long
date: Start date | 2027-10-01 | date
@ The space
space: The space | the left-hand bay of the barn at 330 Quarry Road, about 12 by 24 feet | long
things: What will be kept there | a 19-foot sailboat on its trailer, and two boxes of sails | long
power? Power and light | *light: A light only | power: A light and an outlet | none: Neither
hours: When the renter can come | any day from 8 a.m. to 8 p.m.
@ The money
rent: Rent each month | 90 | money
due: Day of the month it's due | the 1st
deposit: Deposit | 90 | money
notice: Days' notice to end it | 30 | number
---
# Storage space rental agreement
This agreement starts on {date} and goes on from month to month. It is between **{owner}** of {owner_address} (the **"Owner"**) and **{renter}** of {renter_address} (the **"Renter"**).
## The space {#space}
a) The Owner rents the Renter {space} (the **"Space"**) to store {things} (the **"Goods"**), and for nothing else. Nobody may live, sleep, work or repair engines there.
b) {power=light:There's a light, but no outlet for the Renter to use.}{power=power:There's a light and an outlet for small tools. Nothing may be left plugged in.}{power=none:There's no light or power.}
c) The Renter can come {hours}, and will say so beforehand when it's outside those hours. The Owner gives them a key or a code, and they lock up each time.
## Rent {#rent}
The rent is {rent} a month, due on {due}. The Renter also pays a deposit of {deposit}, returned within 14 days after they leave the Space empty and clean, less what they owe.
## What can't go in {#banned}
The Renter won't store:
- gasoline, gas bottles, paint thinner, fireworks or anything else that burns easily, apart from what's in a vehicle's own tank
- food, plants or animals
- weapons, ammunition, or anything illegal or stolen
- cash, jewelry, papers or anything that can't be replaced
> Drain the tank or fill it and add a stabilizer, and take the battery out. A stored engine is a common way for a barn to burn.
## Who's responsible {#risk}
a) **The Renter's things are there at the Renter's own risk.** The Renter insures them. The Owner's insurance doesn't cover them.
b) The Owner keeps the roof, the doors and the lock in good order, and tells the Renter right away about a leak, a break-in or a fire. The Owner pays for harm caused by their own carelessness.
c) The Renter pays for damage that they or their things cause.
## Coming into the Space {#entry}
The Owner may come in for repairs with two days' notice, or at once in an emergency. The Owner won't move, use or lend the Goods.
## Ending it {#ending}
a) Either party may end this with {notice} days' written notice. The Renter takes everything out by the last day.
b) If the rent is more than 30 days late, the Owner writes to the Renter by mail and by text, and gives 30 days to pay and collect the Goods.
c) If the Goods are still there after that, the Owner may sell or remove them only in the way state law allows, uses the money for the unpaid rent and the cost of the sale, and gives the Renter what's left.
> Don't sell or throw anything out without checking your state's steps. Doing it wrong can cost more than the rent you're owed.
+law Vermont | the state courts in Washington County, Vermont
+sign owner | {owner}
+sign renter | {renter}
`;
