export default String.raw`
slug: landscaping-contract
title: *Landscaping* contract
name: Landscaping contract
also: lawn care contract, lawn mowing agreement, landscape maintenance contract, garden maintenance agreement, yard work contract, grounds maintenance agreement, tree service contract, tree removal contract
use: Covers a season of mowing and pruning, or one big planting job, down to who waters and who pays for dead shrubs.
kind: contract
area: business
when: You keep other people's yards, or you're tired of keeping your own.
not: It's walls, decks or drainage. Use the [home-improvement-contract]. For snow, use the [snow-removal].
sign: The owner of the yard, and the landscaper.
state: Licenses | many states license landscapers for bigger jobs, and all of them do for spraying weed or insect killer for pay.
state: Digging | call 811 a few business days before. It's free, and it's the law in every state.
law: Before you dig | Call 811 | https://www.call811.com/
law: Spraying for pay takes certification | EPA, Certified applicators | https://www.epa.gov/pesticide-worker-safety/how-get-certified-pesticide-applicator
q: Who pays if a plant dies? | Here the landscaper replaces it once within a year, if you watered it as you were told. That's common, and it's fair.
q: Do I need to be home? | No. Leave the gate unlocked and the dog inside.
with: snow-removal, home-improvement-contract, handyman-agreement
---
@ The people
crew: Landscaper | Green Mile Grounds, LLC
owner: Client | Delphine Archer
where: Address | 19 Quarry Road, Bloomington, IN 47401
date: Date | 2027-03-08 | date
@ The work
kind? What kind of work | *season: Care through a season | job: One job
does: What's included | Mow, trim and edge every week, and blow the paths clean\nWeed the beds twice a month\nPrune the hedges in June and September\nSpring and fall cleanup, with leaves hauled away | lines
from: From | 2027-04-01 | date
until: Until, or finished by | 2027-11-15 | date
plants: Plants and materials, with sizes and prices | Six hydrangeas, 5-gallon, $48 each\nFour cubic yards of hardwood mulch, $55 a yard | lines
spray? Weed or insect killer | *none: None | ask: Only after asking, with a day's notice
@ The yard
know: What the crew should know | There's a sprinkler system, an invisible dog fence along the drive, and a bee tree by the shed. | long
water? Who waters new plants | *you: The client | crew: The landscaper
@ The money
price: Price | 340 | money
each? That price is | *month: For each month | whole: For the whole job
extra: Extra work, by the hour for each person | 55 | money
pay: Days to pay | 14 | number
---
# Landscaping contract
**{crew}** (the **"Landscaper"**) will look after the yard of **{owner}** (the **"Client"**) at {where}. This is dated {date}.
## The work {#work}
a) {kind=season:From {from} until {until}, the Landscaper will:}{kind=job:Starting on {from}, and finishing by {until}, the Landscaper will:}
- {does}
b) Plants and materials, included in the price unless a price is shown:
- {plants}
c) The crew comes on weekdays between 7 a.m. and 6 p.m. If it's too wet, too hot or stormy, it comes on the next good day.
d) It hauls away what it cuts, and leaves the paths clean.
> Say how high the grass should be. Three inches keeps out weeds and saves water, and it's what most arguments about mowing are really about.
## The yard {#yard}
a) The Client should know, and has told the Landscaper: {know}
b) **The Landscaper calls 811 before digging**, and waits for the lines to be marked. The Client marks private lines, such as sprinklers, dog fences and gas to the grill.
c) If the Landscaper breaks something that was marked or in plain sight, it fixes it. If nobody could have known, the Client pays.
d) The Client keeps pets and children inside while machines are running.
## Chemicals {#spray}
[spray=none] The Landscaper uses no weed killer and no insect killer.
[spray=ask] The Landscaper asks first, gives a day's notice, and puts up a sign that says what was used and when it's safe to walk there. Only someone with a license sprays. It never sprays flowers while bees are on them.
## New plants {#plants}
a) {water=you:The Client waters new plants the way the Landscaper writes down.}{water=crew:The Landscaper waters new plants for the first eight weeks.}
b) If a plant dies within a year, the Landscaper replaces it once, free. That doesn't cover drought rules, deer, disease that spreads through the area, or plants that nobody watered.
## Money {#money}
a) The price is **{price}** {each=month:a month}{each=whole:for the whole job}. The Client pays within {pay} days after each bill.
b) Extra work costs {extra} an hour for each person, plus materials. **The Landscaper asks before doing it.**
## Insurance {#insurance}
The Landscaper carries liability insurance and workers' compensation, and shows proof when asked. It's an independent business, and its crew works for it, not for the Client.
## Ending it {#end}
Either of us can end this with 14 days' written notice. The Client pays for work done and plants already ordered.
+disputes Indiana | the state courts in Monroe County, Indiana
+general
+sign client | {owner}
+sign landscaper | {crew} | by
`;
