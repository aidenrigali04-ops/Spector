export default String.raw`
slug: dog-walking
title: *Dog walking* agreement
name: Dog walking agreement
also: dog walker contract, dog walking service agreement, pet care agreement, group dog walk contract, off leash dog walking waiver
use: Trusts someone with your dog and your keys, and settles heat, treats, other dogs and the vet.
kind: contract
area: business
when: You walk dogs for pay, or yours needs out at noon.
not: You'll be away overnight. Use the [pet-sitting].
sign: The owner and the walker, after a first walk together.
state: Bites | in many states a dog's owner pays for a bite even if the dog never did it before, and even with someone else on the leash.
state: Permits | San Francisco and some other cities need one for people who walk several dogs at once.
law: One state's rule on who pays for a bite | Minn. Stat. § 347.22 | https://www.revisor.mn.gov/statutes/cite/347.22
q: Is it all right to walk several dogs at once? | Yes, if they know each other and there aren't too many. Ask how many, and meet the others.
q: What about hot days? | Put the back of your hand on the sidewalk for seven seconds. If you can't hold it there, neither can they.
with: pet-sitting, pet-adoption, independent-contractor-agreement
---
@ The people
walker: Walker | Jonah Pell, Long Leash Dog Walking
owner: Owner | Ingrid Castellanos
reach: Owner's phone | (555) 010-0132
where: Address | 890 Page Street, San Francisco, CA 94117
date: Date | 2027-05-24 | date
@ The dog
dog: Name, breed, age and weight | Waffles, corgi mix, 6 years, 31 pounds
know: What the walker must know | Pulls toward skateboards. Allergic to chicken. Doesn't like men in hats. | long
vet: Vet, address and phone | Haight Animal Clinic, 1400 Haight Street, (555) 010-0133
max: Emergency care without asking, up to | 800 | money
@ The walks
when: Days and times | Monday to Friday, between 11:30 a.m. and 1:30 p.m.
long: Minutes each | 40 | number
group? Alone or with others | *few: With up to three others | alone: Alone
@ The money
price: Price for each walk | 28 | money
late: Hours' notice to cancel | 12 | number
---
# Dog walking agreement
**{walker}** (the **"Walker"**) will walk **{dog}** (the **"Dog"**) for **{owner}** (the **"Owner"**) at {where}. This is dated {date}.
## The walks {#walks}
a) {when}, for {long} minutes. {group=few:The Dog walks with up to three others who get along.}{group=alone:The Dog walks alone.}
b) **The Dog stays on a leash the whole time**, unless the Owner says yes in writing to a fenced place.
c) After each walk the Walker sends a picture and a word about how it went, wipes paws, fills the water, and picks up after the Dog, always.
d) In dangerous heat, cold, smoke or lightning the walk is shorter, or becomes playtime inside.
## The Dog {#dog}
a) The Walker should know: {know}
b) The Dog has its shots and a license, wears a collar that it can't slip out of, and has a tag with the Owner's phone: {reach}.
c) The Owner has told the truth about biting, running off and fighting.
d) The Walker gives treats only from the Owner's jar, and never leaves the Dog tied up outside a shop or alone in a car.
> Do the first walk together. A dog shows a new person more in ten minutes than its owner can write in ten pages.
## Keys {#keys}
The Walker keeps the key without a name or address on it, doesn't share codes, lets nobody else in, and gives it all back the day this ends.
## If the Dog is hurt or ill {#vet}
a) The Walker calls the Owner and goes to **{vet}**, or the nearest open clinic.
b) If the Owner can't be reached, the Walker can agree to care that costs up to **{max}**. The Owner pays it back within 7 days.
## If something goes wrong {#wrong}
a) The Owner pays for harm that the Dog does, unless it happened because the Walker was careless.
b) The Walker pays for harm that comes from the Walker's carelessness, such as a dropped leash or an open door.
c) If the Dog gets loose, the Walker calls right away, keeps looking, and tells the city shelter.
d) The Walker carries insurance for pet care, and shows proof when asked.
## Money {#money}
Each walk costs **{price}**, paid every Friday. With {late} hours' notice, a walk can be canceled for free. With less, it's paid for. If the Walker can't come, the Walker says so as early as possible, and there's nothing to pay.
## Ending it {#end}
Either of us can stop at any time with one week's notice, or right away if someone isn't safe.
+sign owner | {owner}
+sign walker | {walker}
`;
