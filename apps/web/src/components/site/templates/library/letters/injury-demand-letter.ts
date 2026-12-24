export default String.raw`
slug: injury-demand-letter
title: Injury *demand* letter
name: Personal injury demand letter
also: car accident demand letter, settlement demand letter, personal injury claim letter, slip and fall demand letter, dog bite demand letter, insurance demand letter, accident settlement letter
use: Lays out an accident, the injuries and the bills for the other side's insurer, and names the amount that would settle it.
kind: letter
area: personal-injury
when: You were hurt, it was mostly someone else's fault, and you've finished treatment or know what's left.
not: You were badly hurt, a child was hurt, or a government vehicle was involved. Talk to a lawyer first. Most will look at it for free.
not: It's your own insurer, or damage to your things. Use the [claim-notice-letter] or the [insurance-claim-dispute].
sign: The person who was hurt. Send it with copies of everything, never originals.
state: Tennessee and Kentucky | give you only one year to sue for most injuries. Kentucky has a longer rule for some car crashes.
state: Florida and Louisiana | give two years, for injuries since March 24, 2023 in Florida, and since July 1, 2024 in Louisiana.
state: A city, county or state at fault | you may have only 60 to 180 days to give formal notice.
law: What's said while settling mostly stays out of court | Fed. R. Evid. 408 | https://www.law.cornell.edu/rules/fre/rule_408
law: Florida's two years | Fla. Stat. § 95.11 | https://m.flsenate.gov/Statutes/95.11
law: Finding out how much insurance there is, in Florida | Fla. Stat. § 627.4137 | https://m.flsenate.gov/Statutes/627.4137
law: Medicare gets paid back first | 42 U.S.C. § 1395y | https://www.law.cornell.edu/uscode/text/42/1395y
q: How do I choose the number? | Add up bills and lost pay. Then add something for pain, and for what you couldn't do. There's no real formula. Leave room to come down.
q: Does this stop the clock? | No. Only a lawsuit does, or a signed [tolling-agreement]. Put the deadline in your calendar in red.
q: Who else gets a piece of it? | Your health insurer, Medicare or the hospital may have to be paid back out of it. Ask them for the figure before you say yes.
q: They want me to sign a release. Should I? | Only when you're sure you're better. It ends the claim for good, even if you need surgery next year.
with: claim-notice-letter, medical-records-request, tolling-agreement, settlement-agreement
---
@ You
me: Your name and address | Hollis Grant\n733 Peachtree Lane\nMacon, GA 31201 | lines
signer: Who signs | Hollis Grant
date: Date | 2027-09-14 | date
@ The other side
to: Insurer, claims person and address | Southern Pine Mutual\nAttention: Terri Vance, Claims\nPO Box 7700\nAtlanta, GA 30301 | lines
claim: Claim number | SPM-27-118204
them: The person at fault, whom they insure | Warren Tate
@ What happened
day: Date of the accident | 2027-02-08 | date
story: What happened, in order | I was stopped at a red light on Vineville Avenue. Mr. Tate's pickup hit my car from behind at about 30 miles an hour. | long
fault: Why it was their fault, and the proof | The police report says he was looking at his phone, and he was given a ticket. A witness, Ana Ruiz, saw it. | long
@ The injuries
hurt: Injuries and treatment | A torn muscle in my neck and a cracked rib. I went to the emergency room that night, and then had 14 weeks of physical therapy. | long
life: What you couldn't do, and what hasn't come back | I couldn't lift my two-year-old for three months. I still can't sleep on my left side. | long
@ The money
bills: Medical bills | 11480 | money
pay: Lost pay | 3960 | money
things: Damage to your things not yet paid | 640 | money
future: Care still to come | 1200 | money
ask: The amount you'd settle for | 48000 | money
by: Answer by | 2027-10-14 | date
---
{me}
{date}
**By certified mail and email**
{to}
**Claim {claim}: injury on {day}. Sent to reach a settlement.**
To whom it may concern:
{them}, whom you insure, hurt me on {day}. **I'll settle my claim for {ask}, if I hear from you by {by}.** This is how I got to that.
### What happened
{story}
{fault}
> Tell it like a police report: who, where, how fast, who saw. No adjectives.
### My injuries
{hurt}
{life}
> This part can't be found on a bill. One true detail does more than "severe pain and suffering".
### What it has cost
|| What | Amount |
| Medical bills | {bills} |
| Lost pay | {pay} |
| Care still to come | {future} |
| Damage to my things | {things} |
> List what was billed, not only what your insurer paid. Check the sum twice, because they will.
The rest of the amount I'm asking for is for the pain, for the months it took, and for what I still can't do.
### What's enclosed
- the police report, and photos of the scene and of my injuries
- medical records and bills, in order of date
- a letter from my employer about the pay I lost
### What I need from you
Please confirm in writing that you have this, and tell me the limits of every policy that covers {them}. If you think the amount is wrong, tell me which part, and why.
This letter is an offer to settle, and I'm not giving up any right. It lapses after {by}. If we can't agree, I'll file a lawsuit in time.
> Never say "this is my final offer" unless it is. The first answer will be low. That's how it goes, so ask them to explain it.
Sincerely,
+sign me | {signer}
`;
