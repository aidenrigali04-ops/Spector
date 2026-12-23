export default String.raw`
slug: pet-adoption
title: *Pet adoption* agreement
name: Pet adoption agreement
also: pet adoption contract, dog adoption agreement, cat adoption contract, rehoming agreement, animal rescue adoption form, pet rehoming contract, pet transfer agreement
use: Moves a dog, a cat or a parrot to a new home honestly, with a trial, and a way back if it doesn't work.
kind: contract
area: business
when: You run a rescue, or your own pet has to find another home.
not: The animal is being sold for profit. Use the [puppy-sale].
sign: The adopter, and the rescue or the person giving the pet up.
state: Spay and neuter | many states make shelters and rescues fix a pet before it goes home, or take a deposit until it's done.
state: Biting | if the animal has ever bitten someone, say so in writing. Hiding it can make you pay for the next bite.
law: One state's rule on who pays for a bite | Minn. Stat. § 347.22 | https://www.revisor.mn.gov/statutes/cite/347.22
q: Can a rescue really take an animal back? | If the contract says so and the adopter broke a serious promise, courts often agree. They don't like rules that are petty.
q: I'm giving up my own dog. Do I need this? | Yes. It proves that the dog is now theirs, and that you told them about the cat thing.
with: puppy-sale, pet-sitting, pet-custody-agreement, pet-addendum
---
@ The people
from: Who has the pet now | Second Porch Dog Rescue
kind? That's | *rescue: A shelter or rescue | person: A person
to: Who's adopting | Marguerite Dunn
to_at: Adopter's address and phone | 304 Willow Street, Chattanooga, TN 37405, (555) 010-0118
date: Date | 2027-03-13 | date
@ The pet
name: Name | Pickle
what: Kind, sex, color and age | mixed terrier, male, brindle, about four years old
chip: Microchip number | 981020034455667
fixed? Spayed or neutered? | *yes: Yes | no: Not yet
by: Do it by | 2027-04-30 | date
@ What you know about the pet
health: Health | He was treated for heartworm in 2026 and is clear now. He takes a monthly pill. | long
likes: Habits and fears | He loves children over eight and hates thunder. He has jumped a four-foot fence. | long
bite: Has it ever bitten or attacked anyone? | He nipped a groomer in August 2026, without breaking the skin. | long
@ The promises
fee: Adoption fee | 200 | money
trial: Days to try it | 14 | number
never: Never | Live outside, or on a chain\nBe given away or sold without asking us first\nBe used for breeding, fighting or tests | lines
---
# Pet adoption agreement
**{from}** (**"we"**) is giving **{name}** to **{to}** (**"you"**), of {to_at}, on {date}.
## Who {name} is {#pet}
|| About {name} | Details
| Kind, sex, color and age | {what}
| Microchip | {chip}
| Spayed or neutered | {fixed=yes:yes}{fixed=no:not yet}
a) **Health.** {health}
b) **Habits.** {likes}
c) **Biting.** {bite}
We've told you everything we know. {kind=rescue:We may not know everything that happened before {name} came to us.}
> The page that hurts to write is the one that keeps the pet in its new home. Surprises are what bring animals back.
## The first {trial} days {#trial}
a) You can bring {name} back within {trial} days for any reason, and get your fee back.
b) Go slowly. Many pets need three days to calm down, three weeks to learn the house, and three months to feel at home.
c) After that, **{name} is yours**.
## What you promise {#promise}
a) {name} will be part of your household, with food, water, shelter, exercise and a vet when needed.
b) {name} will never:
- {never}
[fixed=no] c) You'll have {name} spayed or neutered by {by}, and send us proof.
d) You'll keep a collar with a tag on {name}, follow the leash law, and put the microchip in your name within a week.
e) If you move, lose {name}, or something serious happens, tell us.
## If you can't keep {name} {#back}
**Bring {name} back to us, at any time and for any reason.** We won't judge you. If we can't take {name} that week, we'll help you find someone who can.
## The fee {#fee}
The fee is **{fee}**. It pays for care, not for {name}. After the first {trial} days it isn't paid back.
## If a promise is broken {#broken}
If {name} is being hurt or neglected, we can ask for {name} back, and you agree to that. For smaller things we'll call first, and try to help.
## From today {#today}
From today you're responsible for what {name} does. We aren't responsible for a later illness, damage or injury, unless we knew about the danger and didn't tell you.
+sign adopter | {to}
[kind=rescue] +sign current_owner | {from} | by
[kind=person] +sign current_owner | {from}
`;
