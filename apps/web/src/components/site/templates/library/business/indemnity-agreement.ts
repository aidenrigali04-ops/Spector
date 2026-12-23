export default String.raw`
slug: indemnity-agreement
title: *Hold harmless* agreement
name: Indemnity (hold harmless) agreement
also: indemnification agreement, hold harmless letter, indemnity agreement, save harmless agreement, hold harmless clause
use: One side promises to cover the other's losses if something it does gets them sued.
kind: contract
area: business
when: Someone is using your property, your name or your equipment, and you'd be the one who gets sued.
when: A venue, landlord or city asks you for a hold harmless letter before you can start.
not: You want people to give up their own right to sue you before an activity. Use the [activity-waiver].
not: It's for your company's directors. Use the [director-indemnification].
sign: Both sides, before the work or the event starts.
state: Most states | won't let a builder or an owner push all the blame for a building site onto someone lower down. Construction contracts need a lawyer's eye here.
state: Texas | wants the words that cover someone's own carelessness to say so plainly and stand out on the page.
law: How California reads a promise like this | Cal. Civ. Code § 2778 | https://california.public.law/codes/civil_code_section_2778
law: Its limits in construction | Cal. Civ. Code § 2782 | https://california.public.law/codes/civil_code_section_2782
q: Is it worth anything without insurance? | Often not much. A promise from someone with no money covers nobody. Ask for a certificate of insurance that names you.
q: Can it cover something I did on purpose? | No. Courts won't let anyone be paid back for harm they meant to do.
q: What's the difference between defend and indemnify? | To defend is to pay the lawyer while the case goes on. To indemnify is to pay what you end up owing. Good ones promise both.
with: activity-waiver, facility-use-agreement, equipment-rental, independent-contractor-agreement
---
@ Who
giver: Who makes the promise | Copperline Climbing Gym, LLC
giver_address: Their address and email | 14 Foundry Way, Denver, CO 80216, hello@copperline.example | long
protected: Who's protected | Riverside Mall Partners, LP
protected_address: Protected side's address and email | 900 Riverside Drive, Denver, CO 80202, leasing@riversidemall.example | long
date: Date | 2027-04-10 | date
way? Who protects whom | *one: One side protects the other | both: Each protects the other
@ What it's about
what: What's going on | a portable climbing wall that Copperline Climbing Gym, LLC will run in the mall's north court on May 1 and 2, 2027 | long
fault? If the protected side was partly careless | *share: Each pays for its own share | most: The promise still covers it
insured: Insurance to carry, for each accident | 1000000 | money
---
# Hold harmless agreement
This agreement is made on {date} between **{giver}**, of {giver_address}, and **{protected}**, of {protected_address}. It's about {what} (the **"Activity"**).
## The promise {#promise}
[way=one] a) {giver} will **defend, indemnify and hold harmless** {protected}, with its owners, officers, employees and volunteers, against any claim by someone else that comes out of the Activity.
[way=both] a) Each side will **defend, indemnify and hold harmless** the other, with its owners, officers, employees and volunteers, against any claim by someone else that comes out of what it did, or failed to do, in the Activity.
b) That means paying for the lawyer, and paying what a court awards or a fair settlement costs, along with reasonable investigation and court costs.
c) It covers injury, death, damage to property and broken laws, whether the claim comes during the Activity or later.
> "Defend, indemnify and hold harmless" are three words for one job: pay the lawyer, pay the loss, and don't blame the other side for it.
## Shared fault {#fault}
[fault=share] If the side being protected was partly careless too, it pays its own share of the loss, and the promise covers the rest.
[fault=most] **This promise covers a claim even if the side being protected was partly careless. It doesn't cover a claim that the protected side alone caused.**
The promise never covers harm someone did on purpose, or that was grossly careless, or anything the law won't let it cover.
> {fault=share:The fairer version, and the one that holds up in the most states.}{fault=most:Bold on purpose. Some states only enforce this if it's plain and hard to miss, and many don't allow it at all in construction.}
## When a claim comes in {#claim}
a) The side being protected will pass on the claim within 10 days, and help with the defense. Being late only matters if it did harm.
b) The side making the promise picks the lawyer and runs the defense. It won't admit fault for the other side, or agree to anything that costs it money, without its written consent.
c) If it doesn't take up the defense within 10 days, the other side may hire a lawyer and send the bill.
## Insurance {#insurance}
{way=one:{giver}}{way=both:Each side} will carry general liability insurance of at least {insured} for each accident during the Activity, name the other side as an additional insured, and send proof of it before the Activity starts. The promise above isn't limited to what the insurer pays.
> Get the certificate, then read the dates and the name on it. It's the cheapest protection here.
## How long it lasts {#lasting}
It covers everything that happens during the Activity, for as long as someone could still bring a claim about it.
+general
+law Colorado | the state and federal courts in Denver, Colorado
+sign giver | {giver} | by
+sign protected | {protected} | by
`;
