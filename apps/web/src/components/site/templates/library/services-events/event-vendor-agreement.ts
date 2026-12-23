export default String.raw`
slug: event-vendor-agreement
title: Event *vendor* agreement
name: Event vendor agreement
also: vendor contract for event, craft fair vendor agreement, farmers market vendor agreement, booth contract, festival vendor form, pop-up market agreement, trade show exhibitor contract
use: Gives a seller a booth at a market, fair or festival, with the rules, the fee and what happens if it rains.
kind: contract
area: business
when: You run a market or a fair and people pay to sell there, or you're one of the sellers.
not: The seller is a truck. Use the [food-truck-event].
not: You're hiring someone to work at your event. Use the [event-services-contract].
sign: The organizer and the vendor, before the vendor pays.
state: Sales tax | nearly every state that has it wants a vendor's permit, even for one weekend. Many have a short form for that.
state: California | makes the organizer collect proof that each seller has a permit, or a written reason why not.
state: Food, cosmetics and children's things | have their own rules. Jam made at home is fine in one state and not in the next.
law: Organizers and sellers' permits in California | Cal. Rev. & Tax. Code § 6073 | https://california.public.law/codes/revenue_and_taxation_code_section_6073
law: What home cooks can sell in Texas | Tex. Health & Safety Code § 437.001 | https://statutes.capitol.texas.gov/Docs/HS/htm/HS.437.htm#437.001
q: Do I get my fee back if it rains? | Usually not, if the event goes ahead. This one says what happens if it's called off, and before it opens is the time to read that part.
q: Can the organizer promise that I'm the only candle maker? | Only if this says so. Most won't, but many will agree on a limit, such as three.
q: Who pays if a tent blows into a car? | The vendor whose tent it was. That's why organizers ask for insurance, and for weights on each leg.
with: food-truck-event, facility-use-agreement, consignment-agreement, event-sponsorship
---
@ Who
host: Organizer | Old Mill Market Association
seller: Vendor | Fern & Tallow, LLC
permit: Vendor's sales tax permit | SR-2280-4471
date: Date you're signing | 2027-03-22 | date
@ The event
event: Event | Old Mill Spring Market
days: Dates and opening hours | May 15 and 16, 2027, from 9:00 a.m. to 4:00 p.m.
place: Place | Mill Green, 200 River Road, Lancaster, Pennsylvania
@ The booth
spot: Booth number and size | Booth 34, ten feet by ten, with one side on the main walk
sells: What the vendor sells | soap, candles and wax melts, made by hand
bring: What the vendor brings | its own tent, table, chairs and 40 pounds of weight for each leg | long
gives: What the organizer provides | one outlet, trash bins, and guards overnight | long
in: Set-up starts at | 6:30 a.m. on Saturday
out: Must be cleared by | 6:00 p.m. on Sunday
@ The money
fee: Booth fee | 280 | money
due: Pay by | 2027-04-09 | date
share? Does the organizer take a share of sales? | *no: No | yes: Yes
cut: Share of sales, in percent | 10 | number
back: The vendor can cancel and get half back until | 2027-04-23 | date
@ The terms
same? How many vendors sell the same kind of thing | *open: No limit | few: No more than three | one: Only this one
off? If the weather or an order calls it off | *credit: A booth at the next one | money: The fee back | none: No refund
cover: Insurance the vendor carries | 1000000 | money
---
# Event vendor agreement
**{host}** (the **"Organizer"**) gives **{seller}** (the **"Vendor"**) a booth at **{event}**, at {place}, on {days}. This is dated {date}.
## The booth {#booth}
a) **The space.** {spot}. The Organizer can move the Vendor to a space that's as good, if it has to, and says so as early as it can.
b) **What the Vendor brings:** {bring}.
c) **What the Organizer provides:** {gives}.
d) **Set-up** starts at {in}. The booth is open for all of the hours above, and is cleared by {out}. Cars leave the site an hour before it opens.
> Leaving early is what annoys organizers most. It makes a market look closed. Say so here if you can't stay to the end.
## What's sold {#sells}
a) The Vendor sells {sells}, and nothing else unless the Organizer agrees in writing.
b) {same=open:The Organizer doesn't limit how many vendors sell the same kind of thing.}{same=few:The Organizer accepts no more than three vendors who mainly sell the same kind of thing.}{same=one:Nobody else at the event will mainly sell the same kind of thing.}
c) What the Vendor sells is safe, honestly described, and the Vendor's to sell. There are no copies of anyone's brand or art.
d) The Vendor doesn't share or hand on the booth.
## The fee {#fee}
a) The Vendor pays **{fee}** by {due}. The booth isn't held until then.
[share=yes] b) The Vendor also pays {cut} percent of its sales before tax, within 7 days after the event, with a list of them.
## Permits and taxes {#permits}
a) The Vendor has every permit and license its goods need, and shows them on the day. Its sales tax permit is {permit}.
b) The Vendor collects and pays its own sales tax.
> Going to sell in three states this summer? You need a permit in each.
## If plans change {#change}
a) **The Vendor cancels:** until {back}, it gets half of the fee back. After that, it gets nothing.
b) **The event is called off** because of weather, an order from an official or anything else the Organizer can't control: {off=credit:the fee counts toward a booth at the next one}{off=money:the Organizer gives back the fee within 14 days}{off=none:the fee isn't refunded, because it's been spent on the event}.
c) **The Organizer calls it off for any other reason:** it gives the whole fee back within 14 days.
d) Rain alone doesn't call off the event.
## Safety and insurance {#safety}
a) The Vendor's tent is weighted at every leg, wires are covered, and nothing blocks a walkway.
b) The Vendor carries liability insurance of at least {cover}, naming the Organizer, and sends proof 14 days before.
c) The Vendor pays for harm that its goods, its booth or its people cause. The Organizer pays for harm that it causes.
d) The Vendor looks after its own goods and cash, including overnight.
> One-day vendor insurance is sold online for the price of a good lunch. The organizer's own policy doesn't cover you.
## Rules {#rules}
The Organizer can ask a Vendor to leave, without a refund, for danger, threats, or breaking these terms again after being told.
+law Pennsylvania | the state courts in Lancaster County, Pennsylvania
+general
+sign organizer | {host} | by
+sign vendor | {seller} | by
`;
