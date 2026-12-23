export default String.raw`
slug: farm-share
title: *Farm share* agreement
name: CSA farm share agreement
also: CSA agreement, community supported agriculture contract, farm share membership agreement, vegetable box subscription agreement, CSA member agreement, meat share agreement
use: Members pay in spring and eat all summer. It says what's in the box, where it waits, and who shares a bad year.
kind: contract
area: business
when: You farm and sell a season in advance, or you're joining a farm.
not: You sell by the bale or the truckload. Use the [hay-sale] or the [purchase-agreement-goods].
sign: The farm and each member. Online is fine.
state: California | has a law just for these farms: they register, say which farm grew what, and keep a record.
state: "Organic" | a farm can use the word only if it's certified, or sells less than $5,000 of organic food a year and follows the same rules.
law: Who can say "organic" | 7 C.F.R. § 205.101 | https://www.law.cornell.edu/cfr/text/7/205.101
law: What community supported agriculture is | National Agricultural Library | https://www.nal.usda.gov/farms-and-agricultural-production-systems/community-supported-agriculture
q: What happens if hail takes the tomatoes? | You get fewer tomatoes and more of something else. Sharing the risk is the idea. That's why the farm says so before you pay.
q: Can members get their money back? | Usually not once the season starts, but you can pass your share to a friend. This one says how.
with: farmland-lease, purchase-agreement-goods, volunteer-agreement
---
@ The people
farm: Farm | Lantern Hill Farm, Willa and Tom Ekstrom
where: Farm address | 1919 Lantern Hill Road, Viroqua, Wisconsin
member: Member | The Baptiste household
date: Date | 2027-03-01 | date
@ The share
size: Share, and what it feeds | a full share: 8 to 12 kinds of vegetables, for about four people
extra: Extras | a dozen eggs every other week
weeks: Number of weeks | 20 | number
first: First box | 2027-06-03 | date
last: Last box | 2027-10-14 | date
grow: How the farm grows | We're certified organic, no. WI-22817. We don't use synthetic fertilizer or weed killer. | long
@ Picking it up
place: Where and when | Thursdays, 3 to 7 p.m., on the porch at 41 Main Street, Viroqua
left: Boxes nobody picks up go to | the food pantry at St. Mary's
@ The money
price: Price for the season | 680 | money
pay? Paid | *parts: In parts | once: At once
parts: The parts | $280 now, $200 on May 1 and $200 on July 1
work? Work days on the farm | *want: Welcome, never required | need: Part of the price
---
# Farm share agreement
**{member}** (**"you"**) is buying a share of this year's harvest from **{farm}** (**"we"**), at {where}. It's dated {date}.
## Your share {#share}
a) You get **{size}**, with {extra}, every week for {weeks} weeks, from **{first}** until **{last}**.
b) June is greens, August is too many tomatoes, and October is roots. We'll send a list and a recipe each week.
c) {grow}
> Tell people now how much kale there is in June. The members who stay are the ones who knew.
## Sharing the risk {#risk}
a) **You're buying a share of the season, not a fixed number of pounds.** Weather, insects and disease can make some boxes smaller, and good years make them bigger.
b) If something fails, we'll fill the box with what grew, and tell you what happened.
c) If we lose so much that we miss more than four weeks, you choose: a credit for next year, or your money back for the weeks after the fourth.
d) If food in your box is spoiled or unsafe, tell us that week, and we'll replace it or pay you back.
> This is the heart of it. A farm that hides this line will have angry members in the first wet spring.
## Picking it up {#pickup}
a) {place}.
b) If you can't come, send a friend, or tell us two days before. We'll pack it for another day once or twice.
c) Boxes that are left go to {left}. We can't pay them back.
d) Wash everything before you eat it. It comes from a field.
## Money {#money}
a) The price is **{price}**{pay=once:, paid now}{pay=parts:, paid in parts: {parts}}.
b) Your money buys seeds in March. That's why we can't pay it back once the season starts. **You can give or sell your share to someone else at any time.**
c) If money is tight, talk to us. We keep a few shares at a lower price.
[work=need] d) The price is lower because you help on the farm for eight hours during the season. We'll choose the days together.
[work=want] d) Come and work with us on the first Saturday of any month, if you like. Nobody has to.
## On the farm {#farm}
You're welcome to visit. Watch your children near machines, ponds and electric fences, close the gates, and leave the dog at home. You visit at your own risk, except for our carelessness.
+sign member | {member}
+sign farm | {farm}
`;
