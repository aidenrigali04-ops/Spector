export default String.raw`
slug: roommate-agreement
title: *Roommate* agreement
name: Roommate agreement
also: housemate agreement, flatmate agreement, room share contract, roommate contract, college roommate agreement
use: People sharing a home settle the rent, the bills, the chores, the guests and what happens if one moves out.
kind: contract
area: real-estate
when: Two or more of you are on one lease, or one of you is and the others pay you.
not: You own the home and are renting out a room. Use the [month-to-month-lease].
sign: Every roommate. The landlord doesn't sign it and isn't bound by it.
state: Most states | hold every roommate who signed the lease responsible for all of the rent. This agreement lets you get the money back from the one who didn't pay.
law: Who may choose a roommate, and what an ad can't say | 42 U.S.C. § 3604(c) | https://www.law.cornell.edu/uscode/text/42/3604
q: Will a court take this seriously? | The money parts, yes, usually in small claims court. A judge won't enforce who does the dishes, but writing it down still helps.
q: What if someone wants to move out early? | That's the part to agree on first. Here the person leaving finds someone the others accept, and pays until that person moves in.
with: residential-lease, sublease-agreement
---
@ Who
one: First roommate | Tess Marlowe
two: Second roommate | Ibrahim Saleh
three: Third roommate, if there is one | Gwen Osterberg
home: Address | 1920 Fillmore Street, Unit B, Madison, WI 53703 | long
start: From | 2027-08-15 | date
end: Until | 2028-08-14 | date
@ Rooms and rent
r1: First roommate's room and share of the rent | the front bedroom, $780
r2: Second roommate's room and share of the rent | the back bedroom, $720
r3: Third roommate's room and share of the rent | the attic room, $600
payer: Who pays the landlord | Tess Marlowe
due: Day each share is due | the 28th of the month before
bills: How bills are split | electricity, gas and internet in three equal parts | long
dep: How the deposit was split | $700 each
@ Living together
quiet: Quiet hours | 10:30 p.m. to 7:30 a.m., and later on Fridays and Saturdays | long
guests: Nights a partner or friend can stay in a month | 8 | number
chores: Who does what | Kitchen: whoever cooked cleans the same evening\nBathroom, floors and trash: we take turns, a week each\nSnow: whoever leaves first | lines
share: What we share and what we don't | oil, salt, coffee and cleaning supplies are shared, everything else has a name on it | long
extra: Anything else that matters to you | Gwen is allergic to nuts, so none in the kitchen | long
---
# Roommate agreement
We are **{one}**, **{two}**{three?: and **{three}**}. We share {home} from {start} to {end}, and we agree to this.
## Rent {#rent}
|| Who | Room and share
| {one} | {r1}
| {two} | {r2}
[three?] | {three} | {r3}
a) We each send our share to {payer} by {due}, and {payer} pays the landlord on time.
b) If someone can't pay, they say so as early as they can. Whoever covers for them gets the money back within 30 days.
c) If one of us causes a late fee, that person pays it.
## Bills and deposit {#bills}
a) We split the bills like this: {bills}.
b) We paid the deposit like this: {dep}. When it comes back, each of us gets the same part. Damage comes out of the part of whoever caused it. If we don't know who did, we all share it.
> Put each bill in a different person's name if you can. Then nobody carries all the risk.
## Guests {#guests}
A guest can stay up to {guests} nights a month. More than that takes everyone's yes, and a share of the bills. We ask before a party.
## Quiet and private {#quiet}
Quiet hours are {quiet}. We knock. We don't go into each other's rooms or borrow things without asking.
## Chores and food {#chores}
- {chores}
What's shared: {share}.
## Good to know {#extra}
{extra}.
> This is the place for allergies, night shifts, prayer times, exams, and the thing that ended your last roommate story.
## If someone moves out early {#leaving}
a) They tell the rest of us 60 days ahead, keep paying their share, and look for someone new.
b) The new person needs a yes from the rest of us, which we won't refuse without a real reason, and from the landlord.
c) Their share ends when the new person starts paying. They get their part of the deposit back from the new person.
## If we don't get along {#disputes}
We'll sit down together within a week and talk. If that doesn't work, we'll each name what would fix it and try that for 30 days. We can go to small claims court about money.
+sign first_roommate | {one}
+sign second_roommate | {two}
[three?] +sign third_roommate | {three}
`;
