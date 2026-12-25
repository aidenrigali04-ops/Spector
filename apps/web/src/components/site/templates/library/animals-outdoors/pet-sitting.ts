export default String.raw`
slug: pet-sitting
title: *Pet sitting* agreement
name: Pet sitting agreement
also: pet sitter contract, cat sitting contract, house and pet sitting agreement, overnight pet care agreement
use: Leaves your animals with someone while you're away: food, medicine, the vet, the plants, and what if your flight is canceled.
kind: contract
area: business
when: You're traveling and they aren't, or you look after animals for pay.
not: The pet stays at your kennel or your home. Use the [dog-boarding-agreement].
not: It's only a walk at lunch. Use the [dog-walking]. For a horse, use the [horse-boarding].
sign: The owner and the sitter, before the trip.
state: Boarding at the sitter's home | many towns count that as a kennel above a certain number of animals, and want a license.
q: What should I leave on the counter? | The vet's number, the food measured out, a jacket that smells like you, and this page.
q: What if I'm delayed? | This agreement keeps the sitter on until you're back, at the same price. Call as soon as you know.
with: dog-walking, pet-adoption, pet-trust
---
@ The people
sitter: Sitter | Celeste Navarro
owner: Owner | Graham and Lois Penrose
reach: How to reach the owner | (555) 010-0149, and Hotel Miramar in Lisbon
near: Someone nearby who can decide | Their daughter Edie, (555) 010-0150
date: Date | 2027-08-02 | date
@ The stay
where? Where | *home: At the owner's home | sitter: At the sitter's home
at: Address | 15 Orchard Lane, Ann Arbor, MI 48103
from: From | August 14, 2027, at noon
until: Until | August 24, 2027, at 6:00 p.m.
visits: How often, or sleeping there | sleeping there every night, and never away for more than five hours
@ The animals
who: Each animal, with age and character | Bishop, a 12-year-old beagle, deaf and cheerful\nMabel, a tortoiseshell cat who lives under the bed | lines
food: Food and routine | Bishop: one cup at 7 and at 5, and out four times a day. Mabel: a half can at 7 and at 6. | long
drugs: Medicine | Bishop gets half a blue pill in cheese every morning, for his heart. | long
vet: Vet, address and phone | Packard Road Vets, (555) 010-0151
max: Emergency care without asking, up to | 1500 | money
@ The house
house: Things to do | Water the tomatoes every evening. Trash goes out on Thursday. | long
no: Please don't | Smoke, or have parties\nLet Mabel outside\nShow the house online | lines
@ The money
price: Price for each night | 75 | money
hold: Paid now | 300 | money
---
# Pet sitting agreement
**{sitter}** (the **"Sitter"**) will look after the animals of **{owner}** (the **"Owner"**) from **{from}** until **{until}**, {where=home:at the Owner's home}{where=sitter:at the Sitter's home}, {at}. This is dated {date}.
## The animals {#animals}
- {who}
a) **How often.** {^visits}.
b) **Food and routine.** {food}
c) **Medicine.** {drugs}
d) The Sitter sends a picture and a few words every day.
> Do one full day together before the trip, pills included. "In cheese" sounds easier than it is.
## If one of them is ill {#vet}
a) The Sitter calls the Owner at {reach}, and then {near}.
b) The Sitter goes to **{vet}**, or the nearest open clinic, and can agree to care up to **{max}** if nobody answers. The Owner pays it back within 7 days.
c) If a vet says that an animal is suffering and can't be saved, and nobody can be reached for a day, the Sitter follows the vet's advice. The Owner agrees to that now.
> Nobody likes c). Decide it on a calm day, so that the sitter doesn't have to on a terrible one.
[where=home] ## The house {#house}
[where=home] a) {house}
[where=home] b) Please don't:
[where=home] - {no}
[where=home] c) The Sitter locks up, brings in the mail, and calls the Owner about leaks, alarms and strangers.
[where=home] d) There are no cameras inside, except these that the Owner has pointed out: ____________________
[where=sitter] ## At the Sitter's home {#house}
[where=sitter] a) The animals live inside, apart from others that they haven't met, and never go into the yard alone.
[where=sitter] b) They come with their own food, bed, leash and proof of shots.
## Money {#money}
a) The price is **{price} a night**. The Owner pays {hold} now, and the rest on the first day.
b) If the Owner cancels less than a week before, the Sitter keeps what was paid at signing. If the Sitter cancels, the Owner gets everything back, and help with finding someone else.
c) **If the Owner is delayed, the Sitter stays on** at the same price, for up to a week, or hands over to {near}.
## If something goes wrong {#wrong}
a) The Owner has told the truth about biting, escaping and illness, and pays for harm that the animals do, unless the Sitter was careless.
b) The Sitter pays for harm that comes from the Sitter's carelessness.
c) If nobody can reach the Owner or the person nearby for 10 days after the end, the Sitter can ask a shelter or a rescue for help.
+sign owner | {owner}
+sign sitter | {sitter}
`;
