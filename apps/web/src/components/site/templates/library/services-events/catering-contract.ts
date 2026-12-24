export default String.raw`
slug: catering-contract
title: *Catering* contract
name: Catering contract
also: catering agreement template, food service agreement event, caterer contract, wedding catering contract, private chef agreement, corporate catering contract, personal chef contract
use: Fixes the menu, the head count, the staff, the bar and the bill, so dinner is the easy part.
kind: contract
area: business
when: Someone is cooking for your event, or you cook for other people's.
not: It's a truck that parks and sells to the crowd. Use the [food-truck-event].
sign: The host and the caterer.
state: Permits | caterers need a health permit nearly everywhere, and a separate license to serve or sell alcohol.
state: A "service charge" | isn't a tip, and in most states it's taxed. In a few, a bill has to say who gets it.
law: Service charges are wages, not tips | IRS, Tip recordkeeping and reporting | https://www.irs.gov/businesses/small-businesses-self-employed/tip-recordkeeping-and-reporting
q: When do we have to give the final number? | About ten days before. After that the food has been ordered, so you can go up a little, but you can't go down.
q: Can we take the leftovers home? | Often not, for health reasons. This contract says what happens to them.
with: venue-rental, wedding-planner, dj-contract
---
@ The people
cook: Caterer | Saltmarsh Kitchen, Inc.
host: Host | The Whitcombe Foundation
date: Date you're signing | 2027-03-04 | date
@ The event
what: What it is | annual dinner
day: Date | 2027-05-21 | date
where: Place | Meeting House, 40 Water Street, Newburyport, Massachusetts
serve: Dinner is served at | 7:00 p.m.
style? How it's served | *plate: At the table | buffet: Buffet | family: Big plates to share
@ The food
menu: Menu | Oysters and pickled ramps, passed\nSpring greens with goat cheese\nRoast cod with new potatoes, or mushroom pie\nRhubarb tart\nCoffee and tea | lines
allergy: Allergies and special meals | six vegetarian, two without gluten, and one guest with a severe nut allergy | long
bar? Alcohol | none: None | *cook: The caterer brings and serves it | host: The host brings it, the caterer serves it
@ The people serving
staff: Staff | one chef, two cooks, eight servers and two bartenders
bring: What the caterer brings | plates, glasses, cutlery, linens and serving dishes | long
@ The money
guests: Guests you expect | 120 | number
least: Least you'll pay for | 100 | number
head: Price for each guest | 118 | money
charge: Service charge, in percent | 20 | number
hold: Paid now | 3500 | money
final: Final head count by | 2027-05-11 | date
cap: The most either side can owe | the price in this contract, unless insurance covers more | long
@ What's left
left? Leftover food | *give: Goes to a food bank, if safe | take: Packed for the host | none: Thrown away
---
# Catering contract
**{cook}** (the **"Caterer"**) will cook for the {what} of **{host}** (the **"Host"**) on **{day}** at {where}. This is dated {date}.
## The food {#food}
a) The menu:
- {menu}
b) Dinner is served at {serve}, {style=plate:at the table}{style=buffet:from a buffet}{style=family:on big plates to share}.
c) If something can't be found fresh, the Caterer can swap in something as good after telling the Host.
d) **Allergies and special meals:** {allergy}. The Caterer takes care, but its kitchen handles nuts, milk, eggs, wheat, fish and shellfish, and it can't promise that a trace won't be there.
> Give names and table numbers for severe allergies, and have the chef meet that guest. A list in an email isn't enough.
## How many {#count}
a) The Host expects {guests} guests, and gives the final number by **{final}**.
b) **The Host pays for the final number or for {least}, whichever is more**, even if fewer come.
c) The Caterer brings enough for 5 percent more than the final number. Extra guests cost the same as the others.
## The people and the things {#staff}
a) The Caterer sends {staff}, dressed for the occasion, and brings {bring}.
b) The Host makes sure that the Caterer can get in four hours ahead, with running water, power, light, and a place for trash.
c) The Caterer cleans up its kitchen, takes its things away, and leaves the place as it was. Things of the Caterer's that guests break or take are charged at cost.
## The bar {#bar}
[bar=none] There's no alcohol. If the Host changes this, it needs a new agreement.
[bar=cook] The Caterer brings and serves the alcohol, has the license and the insurance for it, and buys only what the Host approved.
[bar=host] The Host brings the alcohol and gets any permit that's needed. The Caterer serves it, and has the insurance for that.
[bar!=none] **The Caterer checks ages, and can stop serving anyone.** The bar closes 30 minutes before the event ends.
> {bar=none:Even a champagne toast can need a permit at some venues. Ask.}{bar!=none:Ask for the insurance certificate, and look for the words "liquor liability". Ordinary policies leave it out.}
## The money {#money}
a) The price is **{head} for each guest**, plus a service charge of {charge} percent and any sales tax.
b) The service charge is part of the price. It isn't a tip, and it doesn't go straight to the servers. Tips are welcome and never expected.
c) The Host pays {hold} now, half of what's expected 30 days before, and the rest within 7 days after the event.
## If plans change {#change}
a) If the Host cancels more than 60 days before, the Caterer keeps what was paid at signing. Between 60 and 14 days, the Host pays half of the expected price. After that, the Host pays all of it, less what the Caterer saves.
b) If the Caterer can't come, it finds another caterer whom the Host accepts, at no extra cost, or gives back everything at once.
+force
## Food safety and insurance {#safety}
a) The Caterer has the permits that it needs, follows the health code, and carries at least $1,000,000 in liability insurance.
b) {left=give:Food that has been kept safe goes to a food bank.}{left=take:Food that has been kept safe is packed for the Host. After that, keeping it safe is up to the Host.}{left=none:The Caterer throws away what's left.}
+liability
+disputes Massachusetts | the state courts in Essex County, Massachusetts
+general
+sign host | {host} | by
+sign caterer | {cook} | by
`;
