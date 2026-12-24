export default String.raw`
slug: parking-space-rental
title: *Parking space* rental agreement
name: Parking space rental agreement
also: parking agreement, driveway rental contract, garage parking lease, parking lot lease, parking permit agreement
use: Rents one parking space, driveway or garage spot, by the month.
kind: contract
area: real-estate
when: You have a spot you don't use, or you need one near home or work.
not: The person wants to keep other things there. Use the [storage-space-rental].
sign: The owner of the space and the driver.
state: Some cities | tax paid parking, or forbid renting out a home's driveway. Condo and homeowners' association rules may say no too.
law: A warehouse or garage that keeps your car owes it reasonable care; one that rents a space owes less | U.C.C. § 7-204 | https://www.law.cornell.edu/ucc/7/7-204
q: Can I tow a car that stops paying? | Not without checking first. Many places ask for a sign and a set notice, or a call to the police, before anyone can tow from private land.
with: storage-space-rental, month-to-month-lease
---
@ Who
owner: Owner of the space | Miriam Adeyemi
driver: Driver | Colin Farrow
phone: Driver's phone | (555) 010-0171
date: Start date | 2027-03-01 | date
@ The space
space: The space | the right-hand side of the driveway at 77 Beacon Street, Somerville, MA 02143 | long
car: Car and plate | a blue Subaru Outback, Massachusetts plate 4KX 210
hours? When it can be used | *all: Day and night | day: Weekdays only, during the day
@ The money
rent: Rent each month | 175 | money
due: Day of the month it's due | the 1st
notice: Days' notice to end it | 30 | number
snow: Who clears the snow | the Driver clears the space, and the Owner clears the rest of the driveway | long
---
# Parking space rental agreement
This agreement starts on {date} and goes on from month to month. **{owner}** (the **"Owner"**) rents **{driver}** (the **"Driver"**, {phone}) this parking space: {space} (the **"Space"**).
## Using it {#use}
a) The Driver may park {car} there {hours=all:at any time, day or night}{hours=day:from 7 a.m. to 7 p.m., Monday to Friday}. For another car, the Driver sends a message first.
b) The Driver parks inside the lines, doesn't block anyone, and doesn't wash, repair or live in the car there.
c) The car must run, and be registered and insured.
d) Snow and ice: {snow}.
> Trade phone numbers. Nearly every parking problem is solved by a text in the first five minutes.
## Rent {#rent}
The rent is {rent} a month, due on {due}. If the Owner can't offer the Space for more than a day, the Driver pays less in proportion.
## Risk {#risk}
The Driver parks at their own risk. The Owner isn't guarding the car and isn't responsible for theft or damage, unless the Owner's own carelessness caused it. The Driver pays for damage their car does, oil stains included.
## Ending it {#ending}
Either party may end this with {notice} days' written notice. If the rent is 10 days late, or the car is somewhere it shouldn't be, the Owner will call or text first and give two days to put it right. After that the Owner may have it towed, in the way local law allows, at the Driver's cost.
> Ask the towing company what your city requires before you need it: a sign, a form or a call to the police.
+law Massachusetts | the state courts in Middlesex County, Massachusetts
+sign owner | {owner}
+sign driver | {driver}
`;
