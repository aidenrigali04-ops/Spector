export default String.raw`
slug: horse-lease
title: *Horse lease* agreement
name: Horse lease agreement
also: half lease horse contract, full lease horse agreement, equine lease, share board agreement, horse part lease contract, lesson horse lease
use: Lets someone ride your horse for months without buying it, and says who pays the farrier and what's off limits.
kind: contract
area: business
when: You have more horse than time, or a rider isn't ready to buy one yet.
not: You only need a stall. Use the [horse-boarding]. If they're buying, use the [horse-sale].
sign: The owner and the rider. For a rider under 18, a parent as well.
state: The warning | most states want their own sentence in the contract. Choose yours below.
state: Children | in many states a parent can't sign away a child's own right to sue.
law: Colorado's horse law | Colo. Rev. Stat. § 13-21-119 | https://colorado.public.law/statutes/crs_13-21-119
law: North Carolina's warning | N.C. Gen. Stat. § 99E-3 | https://ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_99E/GS_99E-3.html
q: Half lease or full? | With a full lease the horse is yours to ride, and the bills are mostly yours. With a half lease you share both.
q: What if the horse goes lame? | Here the rider stops paying after two weeks, unless it was the rider's fault. Without that line, people pay for months for a horse they can't ride.
with: horse-boarding, horse-sale, riding-lesson-release
---
@ The people
owner: Owner | Claire Beaumont
rider: Who's leasing | Hana Sugimoto
who: Who will ride, and their level | Hana, who rides at novice level and takes lessons weekly
date: Date | 2027-05-01 | date
@ The horse
horse: Name, breed, sex, age and color | Juniper, quarter horse mare, 11, buckskin
worth: What the horse is worth | 9000 | money
know: Habits, allergies and old injuries | Spooks at umbrellas. Needs a joint supplement. Stiff for the first ten minutes. | long
where: Where the horse stays | Windrow Stables, 4400 County Line Road, Ocala, Florida
@ The lease
kind? How much of the horse | *half: Some days a week | full: Every day
days: Which days | Tuesday, Thursday and Saturday
from: From | 2027-05-01 | date
until: Until | 2027-10-31 | date
may: What the horse may be used for | lessons, trail rides, and local shows. Jumps no higher than two feet. | long
@ The money
price: Price a month | 300 | money
board? Who pays the board and the farrier | *owner: The owner | split: Both, half each | rider: The rider
vet? Who pays for big vet bills | *owner: The owner | rider: The rider
insure: Insurance on the horse | mortality and major medical, $9,000, kept by the owner
buy? Can the rider buy the horse? | *no: Not agreed | yes: Yes, first chance to buy
---
# Horse lease agreement
**{owner}** (the **"Owner"**) leases **{horse}** (the **"Horse"**) to **{rider}** (the **"Rider"**) from **{from}** until **{until}**. This is dated {date}.
## Riding {#riding}
a) {kind=half:The Rider can ride on {days}. The Owner has the other days.}{kind=full:The Rider can ride every day, with at least one day of rest a week.}
b) Only this person rides: {who}. **Nobody else, not even once**, without the Owner's yes.
c) The Horse can be used for {may}
d) Always a helmet that meets the current safety standard, boots with a heel, and tack that fits.
e) The Owner should know, and has told the Rider: {know}
> "Not even once" matters. Most accidents with leased horses happen to a friend who "just wanted a turn."
## Care {#care}
a) The Horse stays at {where}, and doesn't leave without the Owner's written yes for that trip.
b) After each ride, the Rider cools the Horse down, picks out its feet, and puts everything back.
c) The Rider doesn't change its food, shoes, bit or training without asking.
d) If the Horse is ill, lame or hurt, the Rider stops, calls the Owner and, if it can't wait, the vet.
e) The Owner can visit, watch or ride along at any time.
## Money {#money}
a) The Rider pays **{price} a month**, on the 1st.
b) {board=owner:The Owner pays the board and the farrier.}{board=split:The Owner and the Rider each pay half of the board and the farrier.}{board=rider:The Rider pays the board and the farrier, straight to them.}
c) Shots, worming and teeth are paid by whoever pays the board. {vet=owner:The Owner pays for illness and injury, unless the Rider caused it by being careless.}{vet=rider:The Rider pays for illness and injury during the lease.}
d) Insurance: {insure}. If the Horse dies or is ruined because the Rider was careless, the Rider pays what insurance doesn't, up to {worth}.
e) **If the Horse can't be ridden for more than two weeks**, and the Rider didn't cause it, the monthly price stops until it can.
## Risk {#risk}
a) Riding is dangerous. A horse can bolt, buck, fall or step on you, however quiet it usually is. Riders are badly hurt, and some die. The Rider knows that and accepts it.
b) As far as the law allows, the Rider won't sue the Owner for injuries that come from those ordinary risks. **This doesn't cover a danger that the Owner knew about and hid**, or carelessness.
+horse-warning
## Ending it {#end}
a) Either side can end this with 30 days' written notice. The Owner can end it right away if the Horse is being ridden badly, or neglected.
b) If the Horse dies or can never be ridden again, this ends.
[buy=yes] c) If the Owner decides to sell the Horse, the Rider hears first and has 14 days to match the price.
+law Florida | the state courts in Marion County, Florida
+sign rider | {rider}
+sign owner | {owner}
[] For a rider under 18: I'm the parent or guardian, I've read this, and I agree.
+sign parent | Parent or guardian:
`;
