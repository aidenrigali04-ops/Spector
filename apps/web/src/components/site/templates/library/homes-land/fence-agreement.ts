export default String.raw`
slug: fence-agreement
title: Neighbor *fence* agreement
name: Neighbor fence agreement
also: boundary fence agreement, shared fence contract, fence cost sharing letter, good neighbor fence, property line fence agreement, shared wall agreement
use: Two neighbors agree where a shared fence goes, what it looks like, and who pays for it.
kind: contract
area: real-estate
when: A fence between two yards needs building or replacing.
not: Someone needs to cross the other's land for good. Use the [easement-agreement].
not: You're arguing about where the line is. Get a survey first.
sign: Every owner of both properties. Renters can't sign for the owner.
state: California | presumes that neighbors share the cost of a boundary fence equally, after 30 days' written notice.
state: Many towns | limit how high it can be and want a permit. Homeowners' associations have a say too.
law: California's Good Neighbor Fence Act | Cal. Civ. Code § 841 | https://california.public.law/codes/civil_code_section_841
q: Can I just build it on my side? | Yes, on your own land and inside the town's rules. Then it's yours, and so is the whole bill.
q: What if the old fence is in the wrong place? | Say so in writing now. In many states a fence that everyone treats as the line for long enough can become the line.
q: Does this bind the next owner? | Only if you sign before a notary and record it with the county. Otherwise, tell the buyer about it.
with: easement-agreement, noise-complaint-letter, home-improvement-contract
---
@ The neighbors
first: First owner | Sunita Rao
first_home: First owner's address | 41 Willow Lane, Davis, CA 95616
second: Second owner | Marcus Bell
second_home: Second owner's address | 43 Willow Lane, Davis, CA 95616
date: Date | 2027-04-05 | date
@ The fence
where? Where it goes | *line: On the property line | first: On the first owner's land | second: On the second owner's land
known: How you know where the line is | the survey by Pence Land Surveying dated March 12, 2027 | long
fence: What's being built | a cedar fence, 6 feet high and 84 feet long, with the flat side facing both ways and steel posts | long
builder: Who's building it, and by when | Redbud Fencing, by May 15, 2027 | long
@ The money
price: Price | 5400 | money
one: First owner pays, in percent | 50 | number
two: Second owner pays, in percent | 50 | number
---
# Neighbor fence agreement
**{first}**, owner of {first_home}, and **{second}**, owner of {second_home}, agree on {date} to share a fence.
## The fence {#fence}
a) It will be {fence}.
b) It goes {where=line:on the line between the two properties}{where=first:on {first}'s land, close to the line}{where=second:on {second}'s land, close to the line}. They know where the line is from {known}.
c) {builder}. Both may see the estimate, the permit and proof of the builder's insurance first.
> Call 811 before anyone digs. It's free, and it's how you miss the gas line.
## Paying for it {#paying}
The price is {price}. {first} pays {one}% and {second} pays {two}%, each directly to the builder and by the date on its invoice. Neither owes more than that unless they've both agreed to it in writing.
## Looking after it {#care}
a) They share repairs in the same way. Whoever damages it pays for that alone, a tree or a dog of theirs included.
b) Each looks after the side facing them. Neither paints, raises, moves or hangs anything heavy on it without asking.
c) Each lets the builder and the other owner into their yard for this, with a day's notice.
## The line {#line}
{where=line:The fence marks the line.}{where=first:The fence doesn't mark the line. The strip between them still belongs to {first}.}{where=second:The fence doesn't mark the line. The strip between them still belongs to {second}.} Nobody gains or loses any land because of where it stands.
> One sentence that can save a lawsuit in 20 years, when somebody new measures it.
## Later owners {#later}
Each will tell a buyer about this agreement. If they want it to bind later owners, they'll sign it before a notary and record it with the county.
+sign first_owner | {first}
+sign second_owner | {second}
`;
