export default String.raw`
slug: volunteer-agreement
title: *Volunteer* agreement
name: Volunteer agreement
also: volunteer contract, volunteer waiver, volunteer handbook form, volunteer application agreement, church volunteer agreement, animal shelter volunteer form, volunteer confidentiality agreement
use: Welcomes a volunteer and settles the basics: the job, the hours, safety, children, privacy, and that it isn't paid.
kind: contract
area: employment
when: People give their time to your shelter, food bank, church, library or festival.
not: They'll get a wage, or something like one. Then they're an employee. For students who come to learn, use the [internship-agreement].
sign: The volunteer and whoever runs the program. A parent too, for anyone under 18.
state: A business | can't have volunteers. Only a nonprofit or a government can, and its own employees can't "volunteer" to do their usual job.
state: Thank-you money | a small fixed sum or real expenses are usually fine. Pay by the hour, and you may owe the minimum wage.
state: Work around children, the old or the sick | many states ask for a background check, and make volunteers report abuse.
law: Volunteers who act in good faith are protected | 42 U.S.C. § 14503 | https://www.law.cornell.edu/uscode/text/42/14503
law: Before you run a background check | 15 U.S.C. § 1681b | https://www.law.cornell.edu/uscode/text/15/1681b
q: Does our insurance cover volunteers? | Don't assume it. Ask your broker about injuries to volunteers, and about injuries that they cause. Workers' compensation usually leaves them out.
q: Can a volunteer be let go? | Yes. Do it kindly, in private and in writing. Never let someone stay around children because the talk would be awkward.
with: activity-waiver, background-check-disclosure, photo-release, youth-sports-consent, child-protection-policy
---
@ Who
org: Organization | Harbor Street Animal Shelter
who: Volunteer | Priya Venkataraman
date: Date | 2027-02-22 | date
boss: Who they'll report to | Marcus Doyle, volunteer coordinator, (555) 010-0143
@ The job
job: What they'll do | Walk and feed dogs\nHelp visitors choose a pet\nClean kennels | lines
when_on: When | Saturdays from 9 a.m. to 1 p.m.
need: What they have to do first | a two-hour safety class, and two shifts beside someone experienced | long
@ Safety
risks: What can go wrong in this job | bites, scratches, wet floors, heavy bags and allergies | long
kids? Will they be around children? | *no: No | yes: Yes
drive? Will they drive for you? | *no: No | yes: Yes
@ Money
back: Expenses you'll pay back | parking, and up to $20 a month for bus fare
young? Is the volunteer under 18? | *no: No | yes: Yes
---
# Volunteer agreement
Welcome, **{who}**, and thank you. This is what you and **{org}** can count on from each other, starting on {date}.
## What you'll do {#job}
- {job}
a) You'll come {when_on}. If you can't, please tell {boss} as early as possible.
b) Before you start, you'll do this: {need}.
c) You can say no to any task that feels unsafe, or that you don't know how to do.
> People stay when they know exactly what's theirs to do. A list of three things beats "help out where needed."
## It isn't a job {#unpaid}
a) You're giving your time freely. There's no pay, no promise of a job later, and no benefits.
b) We'll pay back {back}, if you give us receipts within 60 days.
c) Either of us can end this at any time, for any reason. A little notice is kind.
## What we promise {#we}
a) Training, the right equipment, and someone to ask.
b) Useful work, respect, and an honest answer when you raise a problem.
c) No discrimination and no harassment. If anything like that happens, tell {boss} or any member of our board.
## What you promise {#you}
a) To follow our safety rules, and to treat people{kids=yes:, children} and animals with care.
b) Not to come after drinking or using drugs, and not to bring a weapon.
c) To keep private anything that you learn about the people we serve, our donors and each other, while you're here and afterward.
d) Not to speak for us to the press or online, unless we ask you to. You're free to say that you volunteer here.
e) Not to take gifts, or lend or borrow money with the people we serve.
[kids=yes] ## Around children {#kids}
[kids=yes] a) You agree to a background check before you start, and again every two years. We'll give you a separate form for that.
[kids=yes] b) **You're never alone with a child out of sight of others.** At least two adults are there, or the door is open and someone can see in.
[kids=yes] c) You don't message a child privately, drive one alone, or touch one except as the activity needs.
[kids=yes] d) If you see or suspect abuse, you tell {boss} at once. You also report it to the state, if the law here asks you to. You'll never be in trouble for an honest report.
[kids=yes] > The "two adults" rule protects children first, and it protects the volunteer too.
[drive=yes] ## Driving {#drive}
[drive=yes] You have a valid license, and your car is insured. You'll show us both each year. You'll wear a seat belt, leave the phone alone and never drive tired. Your own insurance usually pays first if something happens, so tell your insurer that you do this.
## If you get hurt {#hurt}
a) This work has risks: {risks}. You accept the ordinary ones.
b) Tell {boss} about any injury the same day, however small.
c) You aren't covered by our workers' compensation, unless we tell you so in writing. Your own health insurance comes first.
d) As far as the law allows, you won't hold us responsible for an injury that comes from the ordinary risks of this work. That doesn't cover our gross carelessness, or harm done on purpose.
> Tell people plainly that they're not covered. Finding out in an emergency room is how a volunteer becomes a plaintiff.
## What you make, and pictures {#pictures}
a) If you write, draw or build something for us, we can go on using it for our work.
b) Photos of you: please check one.
[] You can use photos of me for your work.
[] Please don't.
## In an emergency {#emergency}
|| | Please write
| Who to call | ____________________
| Their phone | ____________________
| Allergies, or anything that we should know | ____________________
+sign volunteer | {who}
+sign organization | {org} | by
[young=yes] **For someone under 18.** I'm the parent or guardian. I've read this, I agree to it for my child, and you can get medical help for them if you can't reach me.
[young=yes] +sign parent | Parent or guardian
`;
