export default String.raw`
slug: stud-service
title: *Stud service* contract
name: Stud service contract
also: dog breeding contract, stud dog agreement, breeding agreement dogs, co-breeding contract, cat stud contract, pick of the litter agreement
use: Two owners breed two animals, and agree first on the tests, the fee, the pick, and what happens if nothing happens.
kind: contract
area: business
when: Both animals are grown, healthy and tested, and both owners have homes in mind for the puppies.
not: You're buying a puppy. Use the [puppy-sale]. For horses, add shipping, a live foal guarantee and the mare's care.
sign: Both owners, before the dogs meet.
state: Every state | sees a dog as property, and a promise about a litter as an ordinary contract. Write it down.
law: When breeding needs a federal license | 9 C.F.R. § 2.1 | https://www.law.cornell.edu/cfr/text/9/2.1
q: Which test can't be skipped? | Brucellosis, for both, within 30 days. It makes dogs sterile, it kills litters, people can catch it, and it can't be cured.
q: What counts as a litter? | Here, a set number of living puppies at a set age. Without that line, one weak puppy can cost the full fee.
with: puppy-sale, pet-adoption
---
@ The people
sire_o: Stud's owner | Marshbrook Kennels, Alan Whitby
dam_o: Female's owner | Joan Pruett, Thistledown Farm Labradors
date: Date | 2026-12-01 | date
@ The dogs
sire: The stud: name, breed and registration | Marshbrook Captain Crunch, Labrador retriever, no. SS31204407
dam: The female: name, breed and registration | Thistledown's Plain Jane, Labrador retriever, no. SS44190812
tests: Tests that both have passed | Brucellosis, within 30 days before\nHips and elbows, rated good or better\nEyes, within the last year\nExercise collapse and eye disease, by DNA | lines
@ The breeding
how? How | *nature: Naturally, at the stud's home | chill: With shipped semen
when: About when | the week of December 14, 2026
tries: Number of tries | 2 | number
care: Price for each day that the female stays | 25 | money
@ The deal
pay? The stud's owner gets | *fee: A fee | pick: A puppy from the litter
fee: Stud fee | 1200 | money
pick: Which puppy | the second pick, at seven weeks | long
least: A litter means at least this many | 2 | number
age: Living at the age of, in days | 7 | number
---
# Stud service contract
**{sire_o}** (the **"Stud's Owner"**) and **{dam_o}** (the **"Female's Owner"**) agree on {date} to breed these two dogs:
- the stud: **{sire}**
- the female: **{dam}**
## Healthy first {#health}
a) Each owner promises that their dog is registered as written here, at least two years old, in good health, and has passed:
- {tests}
b) Each shows the other the results before the dogs meet. **No results, no breeding.**
c) Neither knows of an inherited problem in their dog's line that they haven't told the other.
> "He's never had a problem" isn't a test. Look the results up yourself by the registered name.
## The breeding {#breeding}
a) {how=nature:The Female's Owner brings her to the stud, about {when}.}{how=chill:The Stud's Owner has semen collected and shipped, about {when}. The Female's Owner pays the vet and the shipping.} There will be {tries} tries, two days apart.
[how=nature] b) While she's there, the Stud's Owner keeps her safe, inside and apart from other males. That costs {care} a day.
c) If either dog is afraid, hurt or ill, it stops.
d) The Female's Owner won't let her breed with another male in the same heat.
## The deal {#deal}
[pay=fee] a) The Female's Owner pays **{fee}**: half before the first try, and half when a vet confirms the pregnancy.
[pay=pick] a) The Stud's Owner gets a puppy from the litter: {pick}. It leaves at eight weeks, with its first shots, free.
b) **A litter means at least {least} puppies living at {age} days.** With fewer, the Stud's Owner gives one more breeding free, within 12 months, or {pay=fee:pays back half of the fee}{pay=pick:gives up the pick}.
c) If either dog dies or can't breed by then, {pay=fee:half of the fee is paid back}{pay=pick:nobody owes anything}.
> Ask for an x-ray at day 55. Knowing how many are coming helps the vet, and it ends arguments about the count.
## The puppies {#puppies}
a) The litter belongs to the Female's Owner{pay=pick:, except for that one puppy}, who pays for its care and finds the homes.
b) Every puppy is sold or given with a written contract, never to a shop or a laboratory, and can always come back.
c) The Stud's Owner signs the papers to register the litter within 10 days{pay=fee: after the fee is paid}.
d) The Female's Owner tells the Stud's Owner if a puppy turns out to have an inherited defect.
## Vet bills {#vet}
Each owner pays for their own dog, unless the other was careless. The Female's Owner pays for the pregnancy and the birth, a cesarean included.
+law South Carolina | the state courts in Aiken County, South Carolina
+sign stud_owner | {sire_o}
+sign dam_owner | {dam_o}
`;
