export default String.raw`
slug: health-care-proxy
title: *Health care* proxy and living will
name: Health care proxy and living will
also: medical power of attorney, advance directive, living will, health care directive, health care surrogate, end of life wishes, do not resuscitate, DNR
use: Names who speaks for you when you can't, and tells them and your doctors what you'd want.
kind: record
area: estate-planning
when: You're 18 or older. Accidents don't wait for old age, and a parent has no automatic say after you turn 18.
not: It's about money. That's the [power-of-attorney].
not: You only want someone to see your records. Use the [hipaa-authorization].
sign: You, in front of two witnesses and, if you can, a notary. Give copies to your agent and your doctor.
state: Who can't be a witness | most states rule out your agent. Many also rule out your doctor, your relatives and anyone who'd inherit from you.
state: Florida | one of the two witnesses can't be your spouse or a blood relative.
state: Ohio, Texas, Wisconsin and a few others | want their own form or warning. Your state's health department has it for free.
state: Some states | set a living will aside during a pregnancy, whatever it says.
law: Hospitals must tell you about this right, and note whether you've used it | 42 U.S.C. § 1395cc(f) | https://www.law.cornell.edu/uscode/text/42/1395cc
law: Your agent can see what you could see | 45 C.F.R. § 164.502(g) | https://www.law.cornell.edu/cfr/text/45/164.502
law: One state's rules for signing | Fla. Stat. § 765.202 | https://m.flsenate.gov/Statutes/765.202
q: Is this a do-not-resuscitate order? | No. That's a medical order your doctor signs when you're already very ill. Ambulance crews follow the order, not this.
q: Who should I pick? | Someone who can hear hard news, ask questions, and do what you'd want even if it isn't what they'd want. It doesn't have to be your closest relative.
q: What if I change my mind? | Say so, out loud or on paper, at any time. Then collect the old copies.
with: power-of-attorney, hipaa-authorization, last-will, funeral-wishes
---
@ You
me: Your full legal name | Lucia Fernanda Reyes
born: Date of birth | 1971-08-24 | date
address: Address | 905 Piñon Court, Santa Fe, NM 87505 | long
date: Date you'll sign | 2027-01-29 | date
@ Who speaks for you
agent: Health care agent | Mateo Reyes, my brother
phone: Agent's phone | (555) 010-0133
agent2: If that person can't be reached | Joan Whitaker, my friend
phone2: Second agent's phone | (555) 010-0134
start? When your agent can start | *ill: Only when I can't decide | now: Right away, while I can still overrule them
@ What matters to you
matter: What makes life worth living for you | Knowing the people I love\nBeing outside, even in a chair\nNot being in pain most of the time | lines
fear: What you'd most want to avoid | living for months on machines with no real chance of waking up | long
@ If you were dying, or wouldn't wake up
life? Machines and treatment to stay alive | *comfort: Let me go, and keep me comfortable | try: Try for a while, then stop | all: Do everything | agent: Let my agent decide
days: How long to try, in days | 14 | number
food? A feeding tube | *no: No | try: Only for a while | yes: Yes
place: Where you'd like to be | at home, or in a hospice with a garden
@ After
donor? Organ and tissue donation | *yes: Yes | no: No | study: Yes, for research too
doctor: Your doctor | Dr. Ellen Tso, Santa Fe Family Medicine, (555) 010-0135
---
# Health care proxy and living will
I, **{me}**, born {born}, of {address}, want the people I trust to make decisions about my health when I can't.
## Who speaks for me {#agent}
a) I name **{agent}**, {phone}, as my **"Agent"** for health care. If that person can't be reached or can't do it, I name **{agent2}**, {phone2}.
b) {start=ill:My Agent decides only when my doctor says that I can't make or explain a decision myself.}{start=now:My Agent can speak for me from today, but as long as I can decide, what I say comes first.}
c) If I disagree with my Agent, even then, please listen to me and look for what's behind it.
> One person decides, not a committee. Naming two together sounds fair and ends in a hallway argument.
## What my Agent can do {#powers}
My Agent can make every health care decision I could make, including to:
- agree to, refuse or stop any test, treatment, medicine or surgery
- choose and change doctors, hospitals, nursing homes and hospice care
- agree to or refuse machines, resuscitation, and food and water by tube, as I say in {#end}
- see all my health records, and talk with anyone who treats me
- decide who visits me
- sign what's needed, including a refusal against a doctor's advice
## What matters to me {#matters}
Life is worth living for me when I have these:
- {matter}
What I'd most want to avoid is {fear}.
> Doctors ask families "What would she want?" This is the page that answers. Talk it over with your agent once, at a kitchen table.
## If I'm dying, or won't wake up {#end}
This part is for when two doctors agree that I'm near death, or that I'm unconscious and very unlikely to wake up, or that my mind is badly and permanently damaged.
[life=comfort] a) **Don't use machines or treatment only to keep me alive.** That includes a breathing machine, dialysis and restarting my heart. Keep me comfortable and let me die naturally.
[life=try] a) **Try treatment for {days} days.** If I'm not clearly getting better by then, stop it, keep me comfortable and let me die naturally.
[life=all] a) **Do everything that has a chance of keeping me alive**, for as long as doctors think it can work.
[life=agent] a) **My Agent decides**, knowing what matters to me.
b) {food=no:Don't give me food or water through a tube.}{food=try:Give me food and water through a tube only for a while, to see if I recover.}{food=yes:Give me food and water through a tube if I need it.} Offer me food and drink by mouth for as long as I want them.
c) If I can, I'd like to be {place}.
> Some states honor a refusal of a feeding tube only if the paper says it in so many words. Paragraph b) does.
## Pain {#pain}
Always treat my pain and my fear, even if the medicine makes me sleepy, makes me depend on it or shortens my life.
## After I die {#after}
{donor=yes:I give any organ or tissue that can help someone else live or heal.}{donor=no:I don't want to give organs or tissue.}{donor=study:I give any organ or tissue that can help someone else, and whatever's left can be used for research or teaching.}{donor!=no: Machines can be used for the short time that takes.}
## For my doctors and hospitals {#doctors}
a) Please put a copy in my chart. A copy is as good as the original, in every state. My doctor is {doctor}.
b) My Agent is my personal representative under the federal health privacy rules. **Give my Agent any health information I could get myself**{start=ill:, and enough today to know whether I can decide}.
c) If you can't follow this because of your beliefs or your policy, tell my Agent right away and help move me to someone who can.
d) Nobody who follows this in good faith is to blame for it. It takes the place of any I've signed before, and lasts until I cancel it.
### My signature
I understand what this says, and I'm signing it freely on {date}.
+sign principal | {me}
### Witnesses
The person above signed this in front of us and seemed to understand it and to be acting freely. We're adults. Neither of us is the Agent or second agent, or a doctor, or works where this person is being treated. At least one of us isn't related to this person and wouldn't inherit from them.
+witness 2
+notary {me}
`;
