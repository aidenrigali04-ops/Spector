export default String.raw`
slug: location-release
title: *Location* release for filming
name: Location release
also: film location agreement, property release, filming permission form, shoot location contract, photo shoot location agreement
use: A property owner lets a crew film or photograph there, for a fee, with the damage and the mess covered.
kind: contract
area: business
when: You're filming in someone's house, shop, farm or office.
when: A production wants to use your place and you'd like to know what happens if they break something.
not: You're renting a hall for a party or meeting. Use the [facility-use-agreement] or [venue-rental].
sign: Whoever owns the place signs. A tenant can sign only if the lease or the landlord allows it.
state: Many cities | ask for a film permit even on private land when a shoot blocks parking, uses a drone or has weapons on set. Call the film office first.
law: Buildings people can see from the street can usually be photographed | 17 U.S.C. § 120 | https://www.law.cornell.edu/uscode/text/17/120
q: What should an owner charge? | Look at what you'd lose: a day's business, a night away from home, the extra power. Then add something for the wear. Prep and cleanup days are usually paid at half the filming rate.
q: What's a certificate of insurance? | A one-page paper from the crew's insurance company that shows they're covered, and that you're covered with them for this shoot. Ask for it before the first truck arrives.
with: photo-release, film-crew-agreement
---
@ Who
owner: Owner of the place | Rosalind Teague
company: Production company | Long Porch Pictures, LLC
date: Date | 2027-03-05 | date
place: The place | the farmhouse, barn and front field at 2280 Teague Mill Road, Asheboro, NC 27205 | long
project: Working title of the project | Slow Water
@ The days
first: First day there | 2027-04-12 | date
last: Last day there | 2027-04-15 | date
hours: Hours each day | 6 a.m. to 8 p.m.
people: Most people there at once | 35 | number
@ The money
fee: Fee | 6000 | money
over: Fee for each extra hour | 300 | money
deposit: Deposit against damage | 2000 | money
cover: Liability insurance | 1000000 | money
@ The rules
care: House rules | No shoes on the upstairs floors\nKeep the pasture gate shut at all times\nPark only on the gravel | lines
off: Parts nobody may enter | the upstairs bedrooms and the tool shed | long
---
# Location release
This agreement is made on {date} between **{owner}** (the **"Owner"**) and **{company}** (the **"Company"**).
## The place and the days {#place}
a) The Owner lets the Company use {place} (the **"Place"**) to set up, film, photograph and record sound for a project now called "{project}", from {first} to {last}, {hours}, with up to {people} people and their equipment.
b) The Company may come back once, on a day that suits the Owner, if weather stops the work or something has to be filmed again. It pays the same daily rate.
## Fee {#fee}
a) The Company pays {fee} before the first day, and {over} for each hour or part of an hour past the agreed times.
b) It also pays a deposit of {deposit}, which the Owner returns within 10 days after the last day, less the cost of any damage, with receipts.
> Get the fee and the deposit before the equipment goes in. It's harder to ask afterwards.
## House rules {#rules}
a) The Company will follow these:
- {care}
b) Nobody goes into {off}.
c) No fire, smoke, explosions, weapons, stunts, animals or drones without the Owner's written yes for that scene.
## Changes to the Place {#changes}
The Company may move furniture and dress the Place for filming. It will take pictures first, and ask before it paints, drills, cuts or digs. By the end of the last day it will put everything back as it was and take away its trash.
> Walk through together before and after, and take the same pictures both times.
## Damage and injuries {#damage}
a) The Company pays to repair or replace anything its people damage, and pays for claims by anyone hurt because of its work there.
b) Before the first day it will show proof of at least {cover} of liability insurance that names the Owner as also covered, and of workers' compensation for its crew.
c) The Owner will tell the Company about dangers they know of, such as a weak floor or a well.
## What the Company owns {#rights}
a) The Company owns everything it films, photographs and records, and may use it in the project and in advertising for it, in any media, for good.
b) It doesn't have to use the Place in the finished project. It won't show the address, or say that the story happened there.
c) The Owner won't post pictures of the set, the script or the cast before the project comes out.
## The Owner's right to agree {#right}
The Owner owns the Place or has permission to sign this from whoever does. If the Owner has to cancel, they'll return the fee and the deposit at once.
+law North Carolina | the state courts in Randolph County, North Carolina
+sign owner | {owner}
+sign company | {company} | by
`;
