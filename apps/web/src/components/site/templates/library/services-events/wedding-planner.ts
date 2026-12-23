export default String.raw`
slug: wedding-planner
title: Wedding *planner* agreement
name: Wedding planner contract
also: event planner contract, day of coordinator contract, wedding coordinator agreement, event planning agreement, month of coordinator contract, party planner contract
use: Hires someone to plan the day, or just to run it, and is honest about who signs, who pays and who earns a commission.
kind: contract
area: business
when: You plan events for a living, or you'd like to sit down at your own party.
not: You're renting the place itself. Use the [venue-rental].
sign: Whoever pays, and the planner.
state: Every state | a planner who signs contracts for you without saying so can end up owing the florist. This agreement keeps the bills in your name.
q: What does a day-of coordinator do? | Starts a month before, whatever the name says. They check every vendor, write the timeline and run the day. They don't choose your flowers.
q: Do planners get paid by vendors? | Some do. It isn't wrong, but you should know, because it can shape what they suggest. This contract makes them tell you.
with: venue-rental, catering-contract, wedding-photography, dj-contract
---
@ The people
planner: Planner | Marigold and Main Events, LLC
lead: Who'll be there on the day | Odette Marchand
host: Host | Priya Raman and Colin Whitaker
date: Date you're signing | 2027-02-06 | date
@ The event
what: What it is | a wedding for about 140 guests
day: Date | 2027-10-09 | date
where: Place | The Glasshouse at Fern Hill, Asheville, North Carolina
budget: Your whole budget | 62000 | money
@ The work
level? How much help | full: Everything, from the first idea | *part: Choosing vendors, and running the day | day: Running the day only
does: What's included | Up to 10 meetings\nThree good choices for each vendor, inside the budget\nReading every vendor's contract with you\nA timeline for the day, minute by minute\nA site visit two weeks before\nThe rehearsal | lines
hours: Hours on the day | 12 | number
team: Assistants on the day | 2 | number
@ The money
fee: Price | 6800 | money
hold: Paid now | 2000 | money
half: Paid halfway, on | 2027-06-01 | date
halfsum: Amount paid halfway | 2400 | money
last: The rest is due | 2027-09-25 | date
over: Each extra hour on the day | 150 | money
cap: The most either side can owe | the price in this agreement, unless insurance covers more | long
paid? Does the planner take money from vendors? | *no: Never | tell: Sometimes, and always says so
---
# Wedding planner agreement
**{host}** (the **"Host"**) hires **{planner}** (the **"Planner"**) for {what} on **{day}** at {where}. This is dated {date}.
## What the Planner does {#work}
a) {level=full:The Planner helps with everything, from the first idea to the last box.}{level=part:The Planner helps to choose the vendors, and runs the day.}{level=day:The Planner takes over four weeks before, checks every detail, and runs the day.} That includes:
- {does}
b) **{lead}** will be there on the day, with {team} assistants, for up to {hours} hours. If {lead} can't come, the Planner sends someone just as experienced and tells the Host right away.
c) The Planner isn't a caterer, a cleaner, a babysitter or a security guard.
> Write down who does the small things: pins on the flowers, cards from the gift table, the last person out who locks up.
## What the Host does {#host}
a) Decides. The Planner suggests, and the Host answers within three days, or sooner when it's urgent.
b) Signs every contract with a vendor, and pays each one directly. **The Planner never signs or pays for the Host** without a written yes for that contract.
c) Tells the Planner the truth about money, family and allergies.
## The budget {#budget}
a) The Host's whole budget is {budget}. The Planner keeps a running list of what's spent and what's promised, and warns the Host before it goes over.
b) Prices belong to the vendors. The Planner can't promise them.
[paid=no] c) **The Planner takes no commission, discount or gift from any vendor.** If one offers a discount, it goes to the Host.
[paid=tell] c) **If a vendor pays the Planner anything, the Planner tells the Host how much** before the Host chooses.
> {paid=no:This is a good sign in a planner. Leave it in.}{paid=tell:Ask, for each vendor, "Would you still suggest them if they didn't pay you?"}
## Money {#money}
a) The price is **{fee}**: {hold} now, {halfsum} on {half}, and the rest by {last}.
b) Extra hours on the day cost {over} each. Travel more than 50 miles away and anything the Planner buys for the event are paid back at cost, with a receipt, if the Host agreed first.
## Vendors {#vendors}
The Planner chooses people with care, but isn't responsible for what a vendor does or doesn't do. If one doesn't show up, the Planner does everything reasonable to find another that day.
## If plans change {#change}
a) The Host can move the date once. The Planner keeps what's been paid and works on the new date if free, for up to $500 more.
b) If the Host cancels, the Host pays for the work done so far, and at least what was paid at signing.
c) If the Planner cancels, the Host gets back everything that hasn't been earned, all the Planner's notes, and help with finding someone else.
d) If the day becomes impossible because of weather, illness or an order from the government, neither owes the other more than the work done so far.
## Insurance {#insurance}
The Planner carries liability insurance of at least $1,000,000 and shows proof if the venue asks.
+liability
+disputes North Carolina | the state courts in Buncombe County, North Carolina
+general
+sign host | {host}
+sign planner | {planner} | by
`;
