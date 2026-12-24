export default String.raw`
slug: car-rental-private
title: Renting out your *own car*
name: Private car rental agreement
also: personal vehicle rental agreement, car lease between individuals, rent my car contract, vehicle use agreement, truck rental agreement private, borrow my car agreement
use: Lends your car, van or truck for money, and settles the big question first: whose insurance pays.
kind: contract
area: business
when: You're renting to someone directly, with no app in between.
not: You're selling it. Use the [vehicle-bill-of-sale]. For tools and machines, use the [equipment-rental].
sign: The owner and the renter, after the owner has seen the license.
state: Insurance | most personal policies stop covering a car while it's rented out. Call your insurer first, and get the answer in writing.
state: Taxes and permits | some states treat even one rented car as a rental business.
state: If the renter hurts someone | federal law protects companies that rent out cars from being blamed just for owning one. It may not protect you if you do this once.
law: Who's protected when a rented car crashes | 49 U.S.C. § 30106 | https://www.law.cornell.edu/uscode/text/49/30106
q: Why not use an app? | It takes a cut, and in return it gives you insurance, checks and someone to call. For a stranger, that's usually worth it.
q: What do I check before I hand over the keys? | The license, the insurance card, and the car itself, with a video walk around it, inside and out.
with: vehicle-bill-of-sale, equipment-rental, demand-for-payment
---
@ The people
owner: Owner | Marcus Dell
renter: Renter | Ivy Sorrento
license: Renter's license number and state | S62014-7781, New Jersey
born: Renter's date of birth | 1991-05-04 | date
date: Date | 2027-07-01 | date
@ The car
car: Year, make, model and color | 2021 Ford Transit 250 van, white
plate: Plate, and identification number | NJ K44-LPD, 1FTBR1Y82MKA30415
miles: Miles now | 48210 | number
@ The time
from: From | July 3, 2027, at 9:00 a.m.
until: Until | July 6, 2027, at 6:00 p.m.
back: Where it comes back | 18 Fairmount Avenue, Jersey City
@ The money
price: Price for the whole time | 270 | money
limit: Miles included | 400 | number
extra: Each extra mile, in cents | 35 | number
hold: Deposit | 500 | money
late: Each hour late | 25 | money
@ Insurance
cover? Whose insurance covers it | *renter: The renter's | owner: The owner's
policy: Insurer and policy number | Garden State Mutual, policy no. PA-5507213
ded: Most the renter pays if insurance covers it | 1000 | money
@ The rules
others: Who else may drive | nobody else
where: Where it can go | New Jersey, New York and Pennsylvania
---
# Private car rental agreement
**{owner}** (the **"Owner"**) rents this vehicle (the **"Car"**) to **{renter}** (the **"Renter"**): **{car}**, {plate}, with {miles} miles on it. This is dated {date}.
## When {#when}
a) From {from} until {until}. The Renter brings it back to {back}.
b) Each hour late costs {late}. **After 24 hours without a word, the Owner can report the Car as stolen.**
## Insurance, before anything else {#insurance}
[cover=renter] a) The Renter's own insurance covers the Car while it's rented: {policy}. The Renter has asked the insurer, and it said yes in writing.
[cover=owner] a) The Owner's insurance covers the Car while it's rented: {policy}. The Owner has asked the insurer, and it said yes in writing.
b) If there's an accident and insurance pays, the Renter pays the part that it doesn't, up to {ded}. If insurance doesn't pay because the Renter broke a rule in this agreement, the Renter pays for all of it.
> Don't skip the call. "I'm sure it's covered" is the most expensive sentence in this whole business.
## Who drives {#who}
a) The Renter was born on {born}, and has a valid license, no. {license}. The Owner has seen it.
b) Who else may drive: {others}.
c) The Car stays in {where}.
## The rules {#rules}
The Renter won't:
- drive after drinking, using drugs, or without sleep, or use a phone while driving
- carry passengers for pay, race, tow, or teach someone to drive
- smoke in it, or bring an animal without asking
- take it off paved roads
- let anyone fix it without calling first, unless it's to be safe
## Money {#money}
a) The price is **{price}**, paid before the keys change hands. It includes {limit} miles. Each mile after that costs {extra} cents.
b) The Renter leaves a deposit of {hold}. The Owner gives it back within 3 days, less anything owed, with a list.
c) The Renter brings it back with as much fuel as it had, and as clean.
d) **Tickets, tolls and parking are up to the Renter**, even if the bill comes later.
## The Car itself {#car}
a) It's registered, inspected, and safe as far as the Owner knows. The Owner has told the Renter about every problem.
b) We've both walked around it and taken pictures, today and again when it comes back.
c) If it breaks down through no fault of the Renter, the Owner pays for the tow, and gives money back for the days lost.
> Film the dashboard with the engine on. It proves the miles, the fuel and the warning lights all at once.
## If there's an accident {#accident}
Get safe. Call 911 if anyone's hurt. Take pictures, names and plates. Call the Owner that hour. Don't promise anyone money.
+disputes New Jersey | the state courts in Hudson County, New Jersey
+sign renter | {renter}
+sign owner | {owner}
`;
