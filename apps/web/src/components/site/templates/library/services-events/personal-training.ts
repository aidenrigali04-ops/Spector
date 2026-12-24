export default String.raw`
slug: personal-training
title: *Personal training* agreement
name: Personal training agreement
also: personal trainer contract, fitness coaching agreement, PT client contract, gym training agreement, online coaching fitness contract, personal trainer waiver
use: Sells a package of sessions with the prices, the no-shows, the injuries and the refunds agreed before the first squat.
kind: contract
area: business
when: You train people one to one, in a gym, in a park or on a screen.
not: It's a group class that people drop into. Use the [yoga-class-waiver].
sign: The client and the trainer. For someone under 18, a parent too.
state: Gym contract laws | in many states cover trainers: a written contract, a few days to cancel, and refunds if you move away or get hurt.
state: Waivers | New York voids them for paying customers of a gym. Louisiana and Virginia don't enforce them for injuries. Montana wants a warning in its own exact words. Nowhere do they cover gross carelessness.
state: Meal plans | in some states only a licensed dietitian can write one for a particular person.
law: One state's rules for gym contracts | Cal. Civ. Code § 1812.82 | https://california.public.law/codes/civil_code_section_1812.82
law: Why a gym's waiver fails in New York | N.Y. Gen. Oblig. Law § 5-326 | https://newyork.public.law/laws/n.y._general_obligations_law_section_5-326
law: Cards that are charged every month | 15 U.S.C. § 8403 | https://www.law.cornell.edu/uscode/text/15/8403
q: Is a trainer a contractor or an employee of the gym? | It depends on who sets the hours, the prices and the rules. That's between the trainer and the gym, not in this contract.
q: Should clients see a doctor first? | Not everyone. But anyone who ticks a box on the health list should, before the first session.
with: yoga-class-waiver, activity-waiver, coaching-agreement, independent-contractor-agreement
---
@ The people
trainer: Trainer | Dominic Reyes Fitness, LLC
person: Who does the training | Dominic Reyes, certified by the National Strength Academy
client: Client | Hannah Lindqvist
date: Date | 2027-01-11 | date
@ The sessions
count: Number of sessions | 20 | number
length: Minutes each | 50 | number
where: Where | Riverside Gym, 88 Water Street, or by video when we both agree
use: Use them within, in months | 6 | number
goal: What the client wants | to run a half marathon in October without knee pain | long
@ The money
price: Price of the package | 1500 | money
each: Price of a single session | 90 | money
pay? Paid | *now: Now | parts: In monthly parts, by card
part: Each month | 375 | money
parts: Number of months | 4 | number
@ Changing plans
notice: Hours' notice to move a session | 24 | number
---
# Personal training agreement
**{client}** (the **"Client"**) is buying {count} sessions of {length} minutes from **{trainer}** (the **"Trainer"**). {person} will do the training. This is dated {date}.
## The sessions {#sessions}
a) They're at {where}. They're used within {use} months, and longer if illness, pregnancy or the Trainer is the reason.
b) What we're working toward: {goal}. The Trainer makes a plan, writes down progress, and changes the plan when it isn't working.
c) Nobody can promise a result. It depends on sleep, food, effort and luck.
## Your health {#health}
a) The Client fills in the health list below truthfully, and says so right away if anything changes.
b) If a box is checked, we wait until a doctor says that it's fine.
c) **Pain isn't progress. If it hurts, dizzies or scares you, stop and say so.**
d) The Trainer isn't a doctor, a physical therapist or a dietitian, and doesn't diagnose or treat anything.
e) Training sometimes means a hand on a shoulder or a hip to fix a position. The Trainer asks first, and the Client can always say no.
## Money {#money}
[pay=now] a) The package costs **{price}**, paid now. A single session costs {each}.
[pay=parts] a) The package costs **{price}**, paid by card as {part} a month for {parts} months. Then the payments stop by themselves. A single session costs {each}.
b) **The Client can cancel within three business days after signing, and gets everything back**, less any session already used.
c) After that, the Client can stop if a doctor says so, or after moving more than 25 miles away. The Trainer pays back the unused sessions within 30 days. In other cases, the Client pays the single price for sessions already used and gets the rest back.
> Your state may give clients more than this. If it does, the state's rule wins, and it may want its own words printed here.
## Moving and missing sessions {#miss}
a) With {notice} hours' notice, a session moves for free. With less, it counts as used, except for a real emergency.
b) If the Trainer cancels with less notice than that, the Client gets that session and one more free.
c) If the Client is late, we stop at the planned time. If the Trainer is late, we make up the minutes.
## Risk {#risk}
a) Exercise can cause sore muscles, sprains, broken bones and, rarely, a heart attack or death. The Client understands that and chooses to train anyway.
b) As far as the law allows, the Client won't hold the Trainer responsible for injuries that come from the ordinary risks of exercise. **This doesn't cover the Trainer's own carelessness.**
c) The Trainer knows CPR, and carries at least $1,000,000 in liability insurance.
> A waiver that tries to excuse everything is often thrown out whole. One that's fair has a better chance.
## Privacy {#privacy}
Health information, weights, measurements and pictures stay between us, unless the Client says yes in writing.
+disputes Rhode Island | the state courts in Providence County, Rhode Island
+general
+sign client | {client}
+sign trainer | {trainer} | by
=== Health list {#list}
[] A doctor has told me that I have a heart condition, or that I should only exercise under supervision
[] My chest hurts when I'm active, or has hurt in the last month when I wasn't
[] I get dizzy, or I've fainted in the last year
[] I have a bone, joint or back problem that exercise could make worse
[] I take medicine for blood pressure or for my heart
[] I have asthma, diabetes or epilepsy
[] I'm pregnant, or gave birth in the last six months
[] I've had surgery in the last year
[] None of these
Anything else your trainer should know: ____________________
`;
