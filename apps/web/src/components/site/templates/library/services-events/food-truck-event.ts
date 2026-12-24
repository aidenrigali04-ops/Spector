export default String.raw`
slug: food-truck-event
title: *Food truck* event contract
name: Food truck event contract
also: food truck catering contract, food truck vendor agreement, mobile food vendor contract, food truck booking agreement, festival food vendor agreement, coffee cart contract
use: Books a truck for a party, a brewery or a festival, whether you pay, your guests pay, or it's a bit of both.
kind: contract
area: business
when: You run a truck or a cart, or you want one to turn up at six with tacos.
not: You need servers, plates and three courses. Use the [catering-contract].
sign: The host and the truck.
state: Permits | trucks need a health permit for the county they're in that day, not only the one they're from. Festivals often need a fire inspection as well.
state: Private land | many towns want a permit for the event itself, even in your own driveway.
q: What's a minimum? | The least that the truck has to earn to make the trip worth it. If your guests spend less, you pay the difference.
q: How many people can one truck feed? | About 50 to 80 in an hour with a short menu. For 200 people, book two, or start earlier.
with: catering-contract, venue-rental, dj-contract
---
@ The people
truck: Truck | Lupita's Tacos, LLC
host: Host | Copper Kettle Brewery, Inc.
date: Date you're signing | 2027-05-03 | date
@ The event
what: What it is | the brewery's fifth birthday
day: Date | 2027-06-19 | date
where: Place | 77 Foundry Street, Asheville, North Carolina
from: Serving from | 5:00 p.m.
until: Until | 9:00 p.m.
count: People expected | 200 | number
@ The food
menu: Menu | Tacos: carnitas, chicken tinga, or squash and beans\nElote\nHorchata | lines
allergy: Allergies and diets to plan for | at least one vegan and one gluten-free choice, marked on the board
@ The money
who? Who pays for the food | guests: Guests pay for their own | *host: The host pays | mix: Guests pay, and the host promises a minimum
head: Host pays for each person | 14 | money
least: Least the truck will earn | 1200 | money
fee: Fee that the truck pays to be there | 0 | money
hold: Paid now | 500 | money
@ The site
power? Power | *own: The truck's own generator | site: From the site
only? The only food there? | *yes: Yes | no: No
rain: If the weather's bad | We decide together by noon that day, and move to June 26 if both are free. | long
---
# Food truck event contract
**{truck}** (the **"Truck"**) will serve food at {what} for **{host}** (the **"Host"**) on **{day}** at {where}. This is dated {date}.
## The day {#day}
a) The Truck serves from **{from}** until **{until}**, arrives at least an hour before, and leaves within an hour after.
b) The Host expects about {count} people, and tells the Truck a week before if that changes by more than a quarter.
c) {only=yes:The Truck is the only one selling food.}{only=no:There may be other food. The Host says who they are, and doesn't book a second truck with the same menu.}
## The food {#food}
a) The menu:
- {menu}
b) Please plan for {allergy}. The Truck answers questions about ingredients, but it cooks in one small kitchen and can't promise that there are no traces.
> A short menu is a fast line. Five things, not fifteen.
## Money {#money}
[who=host] a) The Host pays **{head} for each person served**, and at least {least}. Guests pay nothing.
[who=guests] a) Guests pay for their own food, at the Truck's usual prices. The Host doesn't owe anything.
[who=mix] a) Guests pay for their own food, at the Truck's usual prices. **If sales come to less than {least} before tax, the Host pays the difference** by the end of the night. The Truck shows its sales report.
[who!=guests] b) The Host pays {hold} now, which counts toward the total. The rest is due that night.
c) The Truck pays the Host a fee of {fee} for the spot, and pays its own sales tax.
## The spot {#spot}
a) The Host provides a flat, firm place of about 30 by 15 feet, with a clear way in and out, at least 10 feet from buildings and tents.
b) {power=own:The Truck brings its own generator, and keeps it where people won't breathe the fumes.}{power=site:The Host provides power that the Truck has checked beforehand.}
c) The Host provides trash cans and takes the trash away. The Truck takes its own grease and dirty water with it.
> Drive the route once. Low branches and soft grass have ended more bookings than rain.
## Permits and insurance {#permits}
a) The Truck has the health permit, the fire inspection and the licenses that this place needs, and carries at least $1,000,000 in liability insurance.
b) The Host gets any permit that the event needs, and permission from whoever owns the land.
## If plans change {#change}
a) Weather: {rain}
b) If the Host cancels less than 14 days before, the Truck keeps what's been paid{who=guests:, if anything}. If it's less than 48 hours, the Host also pays for food that was bought and can't be used.
c) If the Truck breaks down or can't come, it says so right away, helps to find another, and gives back everything.
+disputes North Carolina | the state courts in Buncombe County, North Carolina
+general
+sign host | {host} | by
+sign truck | {truck} | by
`;
