export default String.raw`
slug: work-injury-notice
title: Report a *work injury*
name: Work injury notice to employer
also: workers compensation letter, notice of injury to employer, workers comp claim letter, report of injury at work, repetitive stress injury notice, on the job injury letter
use: Tells your employer in writing that you were hurt at work, so nobody can say later that you didn't.
kind: letter
area: employment
when: You were hurt at work, or a doctor says that work is making you ill. Send it even if you told your boss out loud.
not: Someone who isn't your employer caused it, such as a driver. Do this first, then ask a lawyer about a second claim.
sign: You. Send it the same day if you can, and keep a copy at home.
state: California, New York, Texas and Florida | you have 30 days to tell your employer. Other states differ, and a few give less.
state: This isn't the claim itself | most states also want a claim form, with a longer deadline. Your employer or the state's workers' compensation office has it.
state: Texas | lets private employers go without this insurance. Ask yours whether it has it.
law: California: 30 days | Cal. Lab. Code § 5400 | https://california.public.law/codes/labor_code_section_5400
law: New York: 30 days | N.Y. Workers' Comp. Law § 18 | https://newyork.public.law/laws/n.y._workers'_compensation_law_section_18
law: Texas: 30 days | Tex. Lab. Code § 409.001 | https://statutes.capitol.texas.gov/Docs/LA/htm/LA.409.htm#409.001
law: Florida: 30 days | Fla. Stat. § 440.185 | https://m.flsenate.gov/Statutes/440.185
law: You can't be punished for reporting an injury | 29 U.S.C. § 660(c) | https://www.law.cornell.edu/uscode/text/29/660
q: It was my own fault. Does that matter? | Usually not. Workers' compensation pays whoever was at fault, unless you were drunk or did it on purpose.
q: Which doctor can I see? | In some states you choose, in others the employer does at first. In an emergency, go to the nearest hospital, and say that it happened at work.
q: They want me to use my own health insurance. Should I? | Don't. It may refuse, and you could end up with bills that workers' compensation should pay in full.
with: family-leave-request, accommodation-request, medical-records-request, workplace-complaint
---
@ You
me: Your name and address | Delroy Hastings\n318 Union Street, Apartment 2B\nBrooklyn, NY 11231 | lines
signer: Who signs | Delroy Hastings
job: Your job, and where | line cook at the Atlantic Avenue kitchen
date: Date | 2027-02-23 | date
@ Your employer
to: Employer, the person and the address | Harbor Street Foods, Inc.\nAttention: Marta Quill, Manager\n77 Atlantic Avenue\nBrooklyn, NY 11201 | lines
@ The injury
kind? What was it? | *day: One accident | time: It came on over time
day: Date of the accident, or when you knew it was from work | 2027-02-21 | date
hour: Time and place | about 7:40 p.m., by the walk-in cooler
what: What happened | The floor was wet from a leaking pipe. I slipped while carrying a full stockpot, and landed on my right arm. | long
hurt: What's hurt | my right wrist and elbow, and a burn on my left hand | long
saw: Who saw it, or whom you told | Luis Ferrer saw it. I told Marta that night | long
@ Care and work
doctor: Doctor or hospital so far, or "none yet" | the emergency room at Cobble Hill Hospital, on February 21 | long
work? Can you work? | *no: Not now | light: Only light work | yes: Yes
until: What the doctor says about work | off until March 8, then no lifting for a month | long
---
{me}
{date}
**By email and by hand**
{to}
**I was hurt at work on {day}**
To whom it may concern:
This is written notice of an injury at work. I'm a {job}.
[kind=day] **On {day}, at {hour}, I was hurt doing my job.** {what}
[kind=time] **My work has injured me over time.** I first knew that work was the cause on {day}. {what}
**What's hurt:** {hurt}.
> List everything that hurts, even a little. A knee that you leave out today is hard to add in three months.
**Who knows:** {saw}.
**Care so far:** {doctor}.
[work=no] **I can't work right now.** The doctor says: {until}.
[work=light] **I can only do light work.** The doctor says: {until}. Please tell me what you have for me.
[work=yes] **I'm able to work**, but I want this on record. {^until}.
### What I need from you
a) The workers' compensation claim form, today or tomorrow.
b) The name of your insurer, and your policy number.
c) Where I should go for treatment, if that's up to you.
d) A copy of the accident report. Please keep any video, and any equipment that was part of it.
> Ask about video right away. Many systems record over themselves within days.
Please report this to your insurer. I'll keep you up to date.
Sincerely,
+sign me | {signer}
`;
