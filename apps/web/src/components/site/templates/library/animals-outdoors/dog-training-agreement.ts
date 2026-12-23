export default String.raw`
slug: dog-training-agreement
title: Dog *training* agreement
name: Dog training agreement
also: dog trainer contract, board and train contract, puppy class waiver, dog obedience training agreement, behavior modification contract, service dog training contract
use: Sets the goals, the methods, the homework and the price for training a dog, and is honest about what training can't do.
kind: contract
area: business
when: You train other people's dogs, in lessons, in a class or while they stay with you.
not: The dog's just staying with you. Use the [dog-boarding-agreement].
sign: The trainer and the owner, before the first lesson.
state: Every state | lets anyone call themselves a dog trainer. Ask about training, insurance and methods.
state: Bites | in most states, the owner answers for a bite even if someone else was holding the leash.
law: Bites in California | Cal. Civ. Code § 3342 | https://california.public.law/codes/civil_code_section_3342
law: What counts as a service dog | 28 C.F.R. § 36.104 | https://www.law.cornell.edu/cfr/text/28/36.104
q: Can a trainer guarantee results? | No honest one does. A dog isn't a machine, and half of it is what happens at home.
q: Which methods should I ask about? | All of them. Ask what happens when the dog gets it wrong, and whether they use shock or prong collars. This makes them write it down.
with: dog-boarding-agreement, dog-walking, puppy-sale, activity-waiver
---
@ Who
trainer: Trainer | Hearthside Dog Training, LLC
owner: Owner | Felix Oduya
date: Date | 2027-04-20 | date
@ The dog
dog: Name, breed and age | Juno, a shepherd mix, 2 years old
past: Bites, fights and health, or "none" | snapped at a guest in January, but broke no skin | long
goals: What you want to work on | Walking past other dogs calmly\nStaying on a mat when someone's at the door\nComing when called | lines
@ The training
kind? Kind of training | *home: Private lessons | group: A class | stay: The dog stays with the trainer
plan: How much, and when | six lessons of one hour, on Tuesdays at 6:00 p.m., from May 4 | long
where: Where | the Owner's home in Asheville, North Carolina, and nearby parks
ways: Methods and tools | food, toys and praise, a flat collar and a long line. No shock, prong or choke collars | long
@ The money
price: Price | 720 | money
hours: Hours' notice to move a lesson | 24 | number
help: Help afterwards | questions by email for 60 days
---
# Dog training agreement
**{trainer}** (the **"Trainer"**) will train **{dog}**, the dog of **{owner}** (the **"Owner"**). This is dated {date}.
## The dog {#dog}
a) These are the goals:
- {goals}
b) The Owner has told the Trainer about every bite, fight and illness: {past}.
c) The dog's shots are up to date.
> The bite nobody mentions is the one that gets the trainer hurt, and the owner sued.
## The training {#training}
a) {kind=home:Private lessons}{kind=group:A class with other dogs}{kind=stay:The dog stays with the Trainer}: {plan}, at {where}.
b) **Methods and tools:** {ways}. The Trainer uses nothing else without the Owner's written yes, and never anything meant to hurt or frighten.
c) The Owner can watch, or see video, at any time.
[kind=stay] d) While the dog stays, the Trainer feeds it, exercises it and keeps it safe, sends news every two days, and calls the Owner and a vet at once if it's ill or hurt. The Owner pays the vet, unless the Trainer's carelessness caused it.
[kind=stay] e) The price includes at least two lessons with the Owner at the end. A dog that listens to its trainer may not listen at home.
[kind=group] d) The Trainer can ask a dog to leave a class for everyone's safety, and gives private lessons instead, or the rest of the money back.
[kind=home] d) Someone from the home who's 18 or older is there for each lesson.
## What training can't do {#limits}
a) **The Trainer doesn't promise a result.** It depends on the dog, and on ten minutes of practice every day at home.
b) A dog that has bitten may bite again. The Owner keeps using the leash, the gate and good sense, whatever the progress.
## The money {#money}
a) The price is **{price}**, paid before the first lesson. It includes {help}.
b) A lesson can be moved with {hours} hours' notice. After that, it counts.
c) If the Owner stops early, the Trainer returns the money for lessons not yet given, less 15 percent.
## Responsibility {#responsibility}
a) The Trainer carries liability insurance, and answers for harm that its carelessness causes.
b) The Owner pays for harm that the dog does, unless the Trainer caused it.
+law North Carolina | the state courts in Buncombe County, North Carolina
+general
+sign owner | {owner}
+sign trainer | {trainer} | by
`;
