export default String.raw`
slug: event-services-contract
title: Event *services* contract
name: Event services contract
also: florist contract, photo booth contract, bartender contract, party rental agreement, tent rental contract, wedding officiant contract, entertainer contract, balloon artist contract, face painting contract, videographer contract
use: One contract for the people who make a party work: flowers, photo booths, bartenders, rentals, officiants and more.
kind: contract
area: business
when: You're hiring someone for one part of an event, or you're the one being hired.
not: There's a contract just for that: the [catering-contract], [dj-contract], [wedding-photography], [wedding-planner] or [hair-makeup-contract].
sign: The host and the business, before any money changes hands.
state: Alcohol | many states want a trained or licensed bartender, and some want a permit for the event itself.
state: Weddings | who may marry people differs by state. A few places make an officiant register first, and New York City is one.
law: Who can marry people in New York | N.Y. Dom. Rel. Law § 11 | https://newyork.public.law/laws/n.y._domestic_relations_law_section_11
law: When a server answers for a drunk guest in Texas | Tex. Alco. Bev. Code § 2.02 | https://statutes.capitol.texas.gov/Docs/AL/htm/AL.2.htm#2.02
q: Is the deposit gone if I cancel? | The first payment usually is: it holds the date, and other work gets turned away for it. The rest depends on how late you cancel.
q: What if they don't turn up? | You get everything back, and they pay what a last-minute replacement costs you above their price, up to the limit in the contract.
with: catering-contract, venue-rental, wedding-planner, equipment-rental
---
@ Who
pro: Business | Wild Rye Flowers, LLC
host: Host | Imani Brooks and Theo Lindqvist
date: Date you're signing | 2027-02-26 | date
@ The event
event: What it is | wedding
day: Date | 2027-09-18 | date
place: Place | Kestrel Barn, 91 Orchard Lane, Hudson, New York
start: Everything's ready by | 3:30 p.m.
end: It ends at | 11:00 p.m.
@ The job
job? What they do | *flowers: Flowers | booth: Photo booth | bar: Bartending | rent: Tents, tables and other rentals | marry: Officiant | other: Something else
list: What's included | Two bouquets and eight buttonholes\nAn arch of roses and wild grasses, ten feet wide\nFourteen table arrangements\nDelivery, set-up and pick-up of vases | lines
extra: What costs extra | moving the arch indoors during the event, $150 | long
@ The money
price: Total price | 4200 | money
now: Paid now, to hold the date | 1050 | money
rest: The rest is due on | 2027-08-28 | date
over: Extra time, each hour | 120 | money
@ If plans change
half: If the host cancels after this date, half the price is owed | 2027-07-18 | date
all: If the host cancels after this date, all of it is owed | 2027-08-28 | date
cap: The most either side can owe | twice the total price, unless insurance covers more | long
---
# Event services contract
**{pro}** (the **"Business"**) will work at the {event} of **{host}** (the **"Host"**) on **{day}** at {place}. This is dated {date}.
## The job {#job}
a) This is what the Business does and brings:
- {list}
b) Everything is ready by **{start}**, and the event ends at {end}.
c) This costs extra: {extra}. Nothing else does, unless the Host agrees to it in writing first.
> A list with numbers in it settles arguments. "Table flowers" doesn't. "Fourteen arrangements" does.
[job=flowers] d) **Flowers are living things.** If one can't be had in good shape, the Business uses another of the same color, style and value. For the bouquets, it asks first.
[job=booth] d) **The booth.** The Business sends someone to run it, and brings a spare printer. The Host gets every picture within 7 days, and the Business posts none without asking.
[job=bar] d) **The bar.** The Business has the licenses, the training and the liquor insurance it needs. It checks ages, and can stop serving anyone. The Host backs up that decision.
[job=rent] d) **The rentals** stay the Business's. The Host pays to fix or replace what guests break or lose, but not for ordinary wear. Only the Business puts up, moves or takes down a tent, and it can take one down if the wind makes it unsafe.
[job=marry] d) **The ceremony.** The officiant is allowed to marry people at that place, meets the couple beforehand, signs the license and returns it on time. The couple gets the license and brings it.
[job=other] d) **The work** is done with skill and care, by people who know how.
> {job=flowers:Name the two or three flowers that matter most to you. The rest can bend with the season.}{job=booth:Check that there's a power outlet within 25 feet.}{job=bar:Ask for the insurance certificate, and look for the words "liquor liability".}{job=rent:Somebody has to ask the town about a tent permit. Agree who.}{job=marry:A license signed by someone who wasn't allowed to can leave you with a wedding and no marriage. Check with the clerk.}{job=other:Ask for the name of the person who'll come, not just the company.}
## What the Host does {#host}
The Host gives the Business a way in at least three hours ahead, power, a place to park and unload, and one person on the day who can make decisions.
## The money {#money}
a) The price is **{price}**. The Host pays {now} now, which holds the date and isn't refunded, and the rest by {rest}.
b) If the Host asks the Business to stay later, and it can, extra time is {over} an hour.
## If the Host cancels {#cancel}
a) Before {half}: only the first payment is lost.
b) From {half}: the Host owes half of the price in all.
c) From {all}: the Host owes all of it, less what the Business saves.
d) **A new date:** the Host can move the event once without a charge, if the Business is free and hears at least 60 days before.
## If the Business can't come {#absent}
The Business finds someone as good whom the Host accepts, at no extra cost. If it can't, it gives back everything at once, and pays what a replacement costs above this price.
+force
## Insurance {#insurance}
The Business carries at least $1,000,000 in liability insurance, and sends proof to the Host or the venue if asked.
+liability
+law New York | the state courts in Columbia County, New York
+general
+sign host | {host}
+sign business | {pro} | by
`;
