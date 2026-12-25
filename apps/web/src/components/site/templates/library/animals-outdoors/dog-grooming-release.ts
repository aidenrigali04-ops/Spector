export default String.raw`
slug: dog-grooming-release
title: Pet *grooming* agreement
name: Pet grooming agreement and release
also: dog grooming release form, dog groomer contract, matted dog release, grooming waiver, mobile dog grooming agreement, cat grooming consent form
use: Gets an owner's yes to the haircut, the matting, the risks and the vet before a groomer picks up the clippers.
kind: form
area: business
when: You groom dogs or cats, in a shop, a van or your kitchen.
not: The pet stays overnight. Use the [dog-boarding-agreement].
sign: The owner, at the first visit, and again when the pet's health changes.
state: Most states | don't license groomers. Connecticut licenses grooming shops, and some cities have their own rules.
state: Many states | let you hold on to a pet until the bill is paid. Some don't, and it's a poor look anywhere.
law: One state that licenses grooming shops | Conn. Gen. Stat. ch. 435 | https://www.cga.ct.gov/current/pub/chap_435.htm
q: Why sign something for a haircut? | Because shaving a badly matted coat often shows sores that were there already. The time to say so is before.
q: Does this mean the groomer can't be blamed? | No. A cut from a careless hand is still the groomer's to pay for.
q: What about giving my dog something to calm it? | Only a vet can prescribe that. A groomer who offers it is a reason to leave.
with: dog-boarding-agreement, dog-walking, pet-sitting, activity-waiver
---
@ Who
shop: Groomer | Suds & Whiskers, LLC
shop_at: Address and phone | 77 Alder Street, Bend, Oregon, (555) 010-0148
owner: Owner | Caroline Voss
owner_at: Owner's phone | (555) 010-0171
date: Date | 2027-02-19 | date
@ The pet
pet: Name, breed and age | Moose, a goldendoodle, 11 years old
health: Health problems, medicines and allergies, or "none" | arthritis in the back legs, and a heart murmur | long
acts: Behavior: biting, fear of dryers, or "none" | hates having his feet touched | long
@ The groom
cut: What you want done | one inch all over, a round face, nails and ears | long
mat? How bad is the matting? | none: None | *some: Some | bad: Bad, close to the skin
price: Price or range | $95 to $130
extra: Extra for matting or handling | $20 for each half hour
@ The vet
vet: Vet | Cascade Animal Clinic, (555) 010-0104
limit: Spend up to this without asking | 400 | money
photos? Can we post pictures? | *yes: Yes | no: No
---
# Pet grooming agreement
**{shop}**, {shop_at}, will groom **{pet}** for **{owner}**, {owner_at}. {^date}.
### The groom
**What the Owner wants:** {cut}. It costs {price}. Matting or a pet that's hard to handle costs {extra} more. If it's going to be more than that, the Groomer calls first.
### Health and behavior
|| What | Details |
| Health | {health} |
| Behavior | {acts} |
a) The Owner has told the Groomer everything about the pet's health and any bites, and its rabies shot is up to date.
b) **Grooming can be hard on an old or ill pet.** It can bring on trouble that nobody knew was there. The Groomer stops if the pet is in distress, and the Owner pays for what was done.
> An 11-year-old dog with a heart murmur should come early in the day, go home soon, and never sit in a heated dryer.
[mat=none] ### The coat
[mat=none] The coat isn't matted. If the Groomer finds mats, it calls before shaving.
[mat!=none] ### Matting
[mat!=none] a) The pet's coat is matted{mat=bad: close to the skin}. {mat=some:The Groomer tries to brush the mats out, for as long as it doesn't hurt.}{mat=bad:Brushing them out would hurt, so **the Groomer will shave the coat short**.}
[mat!=none] b) Mats hide sores, fleas and bruises, and skin can be red, itchy or nicked when they come off. The coat may grow back a different color or feel.
[mat!=none] c) The Owner has seen the matting and agrees to this.
[mat!=none] > Take a picture before you start, with the date on it. It ends most arguments.
### If something goes wrong
a) If the pet is hurt or ill, the Groomer calls the Owner. If it can't wait, it takes the pet to {vet}, or the nearest vet that's open, and can agree to treatment up to **{limit}**.
b) **The Groomer pays the vet for harm that its carelessness causes.** The Owner pays for the rest.
### Pick-up and pictures
The Owner collects the pet within two hours of our call. The Groomer {photos=yes:can}{photos=no:won't} post pictures of the pet.
**I've read this, and what I've said about my pet is true.**
+sign owner | {owner}
+sign groomer | {shop} | by
`;
