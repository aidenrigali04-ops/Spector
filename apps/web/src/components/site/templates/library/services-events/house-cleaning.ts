export default String.raw`
slug: house-cleaning
title: *House cleaning* agreement
name: House cleaning agreement
also: cleaning service contract, maid service agreement, residential cleaning contract, housekeeper contract, office cleaning contract, janitorial agreement small
use: Lists what gets cleaned, how often and for how much, and what happens with keys, dogs and broken vases.
kind: contract
area: business
when: You clean homes or small offices, or someone will be cleaning yours every other Tuesday.
not: The person works only for you, on your schedule, with your things. Then they're probably your employee.
sign: The client and the cleaner.
state: Employee or not | if you decide how and when someone works in your home, the IRS sees an employee, and you may owe payroll tax.
state: New York, California, Illinois and others | give people who clean homes their own set of rights, such as overtime and days of rest.
law: When a household worker is your employee | IRS, Publication 926 | https://www.irs.gov/publications/p926
q: Hourly or a fixed price? | A fixed price for a fixed list. Nobody then has to watch the clock, or wonder why it took so long.
q: What about a deep clean? | Do one first, at a higher price. The regular visit keeps a clean house clean. It doesn't rescue one.
with: handyman-agreement, nanny-agreement, independent-contractor-agreement
---
@ The people
cleaner: Cleaner | Bright Sparrow Cleaning, LLC
client: Client | Leonard and Ruth Avery
where: Address | 62 Chestnut Lane, Lancaster, PA 17603
date: Date | 2027-02-15 | date
@ The work
often? How often | week: Every week | *two: Every two weeks | month: Once a month | once: Just once
day: Day and time | Tuesdays at 9 a.m., starting February 23
does: Every visit | Kitchen: counters, sink, stove top, outside of appliances, floor\nTwo bathrooms: toilet, tub, shower, sink, mirror, floor\nAll rooms: dust, vacuum, mop hard floors, empty trash\nBeds: change sheets that are left out | lines
extra: Costs extra | Inside the oven: $35\nInside the refrigerator: $30\nInside windows: $6 each | lines
no: Never done | Anything higher than a two-step stool\nMold, pet accidents, or anything with blood\nMoving furniture over 40 pounds | lines
@ The house
supply? Supplies and vacuum | *them: The cleaner brings them | you: The client provides them
enter: How the cleaner gets in | with a key, kept without the address on it
pets: Pets, alarms and things to know | Biscuit, a shy cat, must not get outside. The alarm code is given by phone. | long
@ The money
price: Price for each visit | 145 | money
first: First visit, a deep clean | 260 | money
late: Charge for canceling with less than a day's notice | 60 | money
---
# House cleaning agreement
**{cleaner}** (the **"Cleaner"**) will clean the home of **{client}** (the **"Client"**) at {where}. This is dated {date}.
## The visits {#visits}
a) {often=week:Every week}{often=two:Every two weeks}{often=month:Once a month}{often=once:Once}: {day}.
b) Each visit includes:
- {does}
c) These cost extra, and need a day's notice:
- {extra}
d) The Cleaner doesn't do:
- {no}
> Walk through once, together, before the first visit. "Clean" means something different in every house.
## Getting ready {#ready}
a) {supply=them:The Cleaner brings supplies and a vacuum. If the Client wants something special used, the Client provides it.}{supply=you:The Client provides supplies and a vacuum that works.} **Nobody mixes bleach with ammonia or vinegar. It makes a poison gas.**
b) The Client picks up clothes, toys and papers first, so that the time goes to cleaning.
c) The Cleaner gets in {enter}. The Cleaner never copies a key or shares a code, and gives them back the day this ends.
d) Good to know: {pets}
## Money {#money}
a) Each visit costs **{price}**. The first one costs {first}, because it takes longer.
b) The Client pays on the day. Tips are kind, and never expected.
[often!=once] c) The Cleaner can change the price with 30 days' notice.
## If something breaks or goes missing {#breaks}
a) The Cleaner says so the same day, and fixes it, replaces it, or pays what it was worth, up to $500, or more if insurance covers it.
b) The Client puts away cash, jewelry and anything that can't be replaced, and says which things to leave alone.
c) The Cleaner carries liability insurance and shows proof when asked.
## Not happy? {#redo}
Say so within 24 hours, and the Cleaner comes back and does that part again, free.
## Changing plans {#change}
a) Either of us can move a visit with a day's notice. With less, or if nobody can get in, the Client pays {late}.
b) If someone in the house is ill with something catching, please say so. We'll move it, free.
[often!=once] c) Either of us can end this at any time with 14 days' notice.
## Independent {#independent}
The Cleaner is an independent business, sets its own methods, works for others, and pays its own taxes, workers and insurance.
+disputes Pennsylvania | the state courts in Lancaster County, Pennsylvania
+general
+sign client | {client}
+sign cleaner | {cleaner} | by
`;
