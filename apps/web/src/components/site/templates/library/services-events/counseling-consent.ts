export default String.raw`
slug: counseling-consent
title: Consent for *counseling*
name: Consent for counseling or therapy
also: therapy informed consent form, counseling informed consent, therapist client agreement, telehealth consent form, psychotherapy consent, private practice intake form, mental health consent form
use: Tells a new client how therapy works, what stays private, what can't, and what it costs, before the first session.
kind: form
area: business
when: You're a therapist or counselor starting with someone new.
not: You're a coach, not a licensed therapist. Use the [coaching-agreement].
not: A client wants records sent to someone. Use the [hipaa-authorization].
sign: The client, before the first session. For a child, a parent or guardian who has the right to decide.
state: California | requires you to protect someone a client seriously threatens. You must also say in writing, before you start, which board takes complaints.
state: Texas | lets you warn the police or a doctor about a threat, but doesn't make you.
state: Sessions by video | you usually need a license in the state where the client is sitting, not only where you are.
state: Teenagers | can agree to their own therapy in many states, at ages from 12 to 16. A few states have taken that back since 2024, so look yours up.
law: Prices in writing for people who don't use insurance | 45 C.F.R. § 149.610 | https://www.law.cornell.edu/cfr/text/45/149.610
law: Private notes have extra protection | 45 C.F.R. § 164.508 | https://www.law.cornell.edu/cfr/text/45/164.508
law: Threats, in California | Cal. Civ. Code § 43.92 | https://california.public.law/codes/civil_code_section_43.92
law: Threats, in Texas | Tex. Health & Safety Code § 611.004 | https://statutes.capitol.texas.gov/Docs/HS/htm/HS.611.htm#611.004
q: Is this enough for the privacy rules? | No. If you bill insurance electronically, you also have to give a notice of privacy practices. Hand over both.
q: Can I use this for couples? | Yes, but say how you treat something one of them tells you alone. There's a choice for it here.
q: Can I use an AI tool to write my notes? | Tell clients first, and get their yes. You also need a [business-associate-agreement] with the company.
with: business-associate-agreement, hipaa-authorization, coaching-agreement, card-authorization
---
@ The practice
pro: Therapist | Naomi Feldt, LCSW
practice: Practice, address and phone | Juniper Street Counseling\n240 Juniper Street, Suite 3\nSpokane, WA 99201\n(555) 010-0166 | lines
license: License, number and state | licensed independent clinical social worker, Washington, LW 00000412
way: How you work, in a sentence | I mostly use cognitive behavioral therapy, which looks at how thoughts, feelings and habits affect each other | long
board: Who takes complaints | Washington State Department of Health, (360) 236-4700
@ The client
client: Client | Oscar Bellamy
date: Date | 2027-01-18 | date
who? Who the client is | *adult: One adult | couple: A couple or family | child: A child or teenager
parent: Parent or guardian | Renata Bellamy
@ Sessions
long: Length of a session | 50 minutes
fee: Fee for a session | 165 | money
hours: Hours' notice to cancel without a fee | 24 | number
late: Fee for a missed session | 100 | money
video? Sessions by video? | *yes: Yes, some or all | no: No
reply: How fast you answer messages | by the end of the next working day
insure? Insurance | *yes: You bill it | no: The client pays you directly
@ Notes
ai? Do you use software that listens or writes notes? | *no: No | yes: Yes
tool: Which one, and what it keeps | NoteWell, which makes a draft note and deletes the recording within a day | long
---
# Consent for counseling
{practice}
**Therapist:** {pro}, {license}
**Client:** {client}
**Date:** {date}
### What to expect
{way}. We'll agree on goals in the first few sessions, and look at them again as we go.
Therapy helps most people who stay with it, but nobody can promise a result. Talking about hard things can feel worse before it feels better. You can ask me anything about how I work, say no to any part of it, or stop at any time.
> Read this part out loud at the first session. Signing isn't consent if nobody understood it.
### What stays private
**What you tell me stays between us.** I won't even say that you're a client, unless you ask me to in writing. There are a few times when the law lets me, or makes me, tell someone:
- if I believe you're in danger of seriously hurting yourself or someone else
- if I learn that a child, an older person or a dependent adult is being abused or neglected
- if a judge orders it
- if you make a claim that puts your mental health in question in a lawsuit
- to get paid by your insurance, if you use it
If I ever have to, I'll tell you first when I can, and share as little as possible.
[who=couple] **Seeing you together.** I work for all of you. If one of you tells me something alone that the others need to know, I'll help you say it, and I may stop if it stays hidden. I won't release records unless each adult agrees.
[who=child] **Children and teenagers.** A young person needs some privacy for this to work. I'll tell a parent about danger, and in general how things are going, but not every detail. {parent}, you're agreeing to that by signing.
> Never promise complete secrecy. It isn't true, and people remember it.
### Money
a) A session lasts {long} and costs **{fee}**, paid on the day.
b) If you can't come, tell me at least {hours} hours before. After that, a missed session costs {late}. Insurance doesn't pay for that.
[insure=yes] c) I'll bill your insurance. You pay your share, and anything it refuses. It will see your diagnosis and the dates.
[insure=no] c) **You have the right to a good faith estimate** in writing of what your care will cost. If a bill comes to $400 or more above it, you can dispute it.
[video=yes] ### Sessions by video
[video=yes] a) I'll use a secure service. I won't record, and neither will you unless we both agree.
[video=yes] b) Be somewhere private, tell me where you are at the start, and give me the number of someone nearby whom I can call in an emergency.
[video=yes] c) I can only see you while you're in a state where I'm licensed. Tell me before you travel.
### Between sessions
I answer messages {reply}. Please don't put anything private in a text or an email, because I can't promise that they're secure. I don't connect with clients on social media.
**I'm not an emergency service.** If you're in danger, call 911, or go to the nearest emergency room. **Call or text 988** at any hour to reach the crisis line.
> Put 988 on your voicemail and in your email signature too.
### Records
I keep notes, and store them safely for as long as the law says. You can ask to see your record. {ai=yes:I use {tool}. You can say no to it, and it won't change your care.}{ai=no:I don't use software that listens to our sessions or writes my notes.}
### Stopping, and complaints
You can stop whenever you like. I'd ask for one last session, to finish well. If I'm not the right person for you, I'll give you names of others.
If something isn't right, please tell me. You can also complain to the {board}.
### Your consent
**I've read this, or had it read to me. My questions have been answered. I agree to start.**
[who=child] +sign parent | {parent}
[who!=child] +sign client | {client}
+sign therapist | {pro}
> For a couple, each person signs their own copy.
`;
