export default String.raw`
slug: dog-boarding-agreement
title: Dog *boarding* agreement
name: Dog boarding and daycare agreement
also: kennel agreement, doggy daycare contract, pet boarding contract, dog hotel contract, cat boarding agreement, dog daycare waiver, kennel release form
use: Covers a dog's stay at a kennel or daycare: food, medicine, playmates, vets, and what happens if nobody comes back.
kind: contract
area: business
when: Dogs or cats stay at your place, for a day or a month.
not: You go to the owner's home. Use the [pet-sitting].
not: You only take them out. Use the [dog-walking].
sign: The owner, before the first stay. It covers later stays until something changes.
state: California | makes you tell owners in writing when nobody is on site, how big the pens are, and whether you have a fire alarm or sprinklers.
state: California and New York | set the steps for an animal that's never picked up. Follow them before you find it another home.
state: Many states and counties | license kennels and inspect them. Ask before you take your first guest.
law: Rules for boarding places in California | Cal. Health & Safety Code § 122380 | https://california.public.law/codes/health_and_safety_code_section_122380
law: Animals left behind in California | Cal. Civ. Code § 1834.5 | https://california.public.law/codes/civil_code_section_1834.5
law: Animals left behind in New York | N.Y. Agric. & Mkts. Law § 331 | https://newyork.public.law/laws/n.y._agriculture_and_markets_law_section_331
q: Does a waiver protect me if a dog is hurt? | From the ordinary risks of dogs playing, mostly. Not from carelessness, such as a gate left open.
q: Who pays the vet? | The owner, unless it was your fault. Get a spending limit in writing, so nobody has to guess at midnight.
q: Do I have to take every dog? | No. You can turn one away for its behavior or its health. Don't turn away a person because of a disability.
with: pet-sitting, dog-walking, dog-grooming-release, dog-training-agreement
---
@ Who
place: Boarding business | Tamarack Kennels, LLC
place_at: Address and phone | 5080 County Road 12, Duluth, Minnesota, (555) 010-0127
owner: Owner | Priya Nandakumar
owner_at: Owner's phone and email | (555) 010-0114, priya.n@mail.example
backup: Someone nearby who can decide or pick up | Marcus Hale, (555) 010-0136
date: Date | 2027-06-07 | date
@ The pet
pet: Name, breed, age and weight | Biscuit, a beagle mix, 6 years old, 31 pounds
chip: Microchip or tag | chip 985000000004471
fed: Food, amounts and times | one cup of her own kibble at 7:00 a.m. and 5:00 p.m., with no chicken | long
meds: Medicines and health problems, or "none" | half a tablet of thyroid medicine with breakfast | long
acts: Behavior we should know about | afraid of thunder, guards her food, has never bitten anyone | long
@ The stay
stay: Dates and times | July 2, 2027, from 9:00 a.m., until July 9, 2027, by 5:00 p.m.
price: Price | $58 a night
play? Time with other dogs | *yes: Yes, in small groups | no: No, always alone
night? Is someone on site at night? | *yes: Yes | no: No
@ The vet
vet: The pet's vet | Lakeside Animal Hospital, (555) 010-0102
limit: Spend up to this without asking | 600 | money
@ If nobody comes
days: Days after pick-up before we treat the pet as left behind | 14 | number
---
# Dog boarding agreement
**{owner}** (the **"Owner"**), {owner_at}, leaves a pet with **{place}** (the **"Kennel"**), at {place_at}. This is dated {date}, and covers later stays too.
## The pet {#pet}
|| What | Details |
| Pet | {pet} |
| Chip or tag | {chip} |
| Food | {fed} |
| Health and medicines | {meds} |
| Behavior | {acts} |
a) The pet belongs to the Owner, who has told the Kennel about every illness, injury and bite.
b) The pet has had its rabies, distemper and kennel cough shots, and the Owner gives proof before the stay.
> Write "has never bitten anyone" only if it's true. A bite nobody mentioned moves the bill to you.
## The stay {#stay}
a) The pet stays {stay}, at {price}. After closing time, the next night is charged.
b) The Kennel feeds, waters, walks and cleans up after the pet, gives its medicine as told, and checks on it through the day.
c) {night=yes:Someone is on site all night.}{night=no:**Nobody is on site at night**, between closing and opening.}
> Whichever it is, say it plainly. Some states require it in writing, and every owner wants to know.
## Other dogs {#play}
[play=yes] The Owner agrees that the pet can play with others of its size and temper, with someone watching. **Dogs nip, scratch and catch colds from each other, even in good care**, and the Owner accepts that. The Kennel can stop it at any time.
[play=no] The pet is walked and exercised alone.
## If the pet is ill or hurt {#vet}
a) The Kennel calls the Owner at once, then {backup}.
b) If it can't reach either, or it can't wait, it takes the pet to {vet}, or the nearest vet that's open.
c) **The Kennel can agree to treatment up to {limit} without asking.** The Owner pays the vet. If the Kennel's carelessness caused it, the Kennel pays.
d) The Kennel never agrees to put a pet down unless the Owner says so, or a vet says it's suffering and nobody can be reached.
## Responsibility {#care}
a) The Kennel answers for harm that its carelessness causes. It doesn't answer for old age, hidden illness, or the ordinary risks in this agreement.
b) The Owner pays for harm that the pet does to people, other animals or the building.
## If nobody comes {#left}
If the pet isn't picked up, the Kennel calls, writes and tries {backup}. **After {days} days** and a written notice to the Owner, it can treat the pet as left behind, and find it a new home the way the law says. The Owner still owes for the care.
> The number of days and the kind of notice are set by law in some states. Check yours before you change 14 to something shorter.
## Pictures {#pictures}
The Kennel can post pictures of the pet, but not the Owner's name or address.
+law Minnesota | the state courts in St. Louis County, Minnesota
+general
+sign owner | {owner}
+sign kennel | {place} | by
`;
