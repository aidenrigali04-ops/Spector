export default String.raw`
slug: hoa-dispute-letter
title: Answer your *HOA*
name: Letter to dispute an HOA fine
also: HOA violation response letter, homeowners association dispute letter, HOA fine appeal, request for hearing HOA, HOA records request, condo association letter
use: Answers a violation notice or a fine: asks for the hearing, the exact rule and the records behind it.
kind: letter
area: real-estate
when: Your association has sent a violation notice or a fine that you think is wrong or unfair.
not: The rule clashes with a disability. Send the [assistance-animal-request], changed to fit what you need.
sign: The owner. A tenant should send the notice to the owner at once.
state: Florida | no fine without 14 days' written notice, and a hearing before a committee of members who aren't on the board. The committee can throw it out.
state: California | at least 10 days' written notice, and a chance to speak to the board. Most fines are capped at $100 a violation, unless the board finds a danger to health or safety.
state: Most states | also let owners see the association's records if they ask in writing.
state: Solar panels, flags, antennas | often have laws of their own that beat the association's rules.
law: Florida: notice, hearing and fines | Fla. Stat. § 720.305 | https://m.flsenate.gov/Statutes/720.305
law: Florida: records within 10 business days | Fla. Stat. § 720.303 | https://m.flsenate.gov/Statutes/720.303
law: California: hearings | Cal. Civ. Code § 5855 | https://california.public.law/codes/civil_code_section_5855
law: California: the $100 cap | Cal. Civ. Code § 5850 | https://california.public.law/codes/civil_code_section_5850
law: California: an owner's right to records | Cal. Civ. Code § 5205 | https://california.public.law/codes/civil_code_section_5205
q: Should I pay while I argue? | Paying "under protest," in writing, stops late fees. Never stop paying the regular dues, because the association can put a lien on your home for those.
q: My neighbor does the same, and nobody fines them. Does that help me? | Yes. Say so, with photos and dates. In many states a rule that's enforced against one person only can't be enforced.
with: assistance-animal-request, noise-complaint-letter, public-records-request, repair-request
---
@ You
me: Your name and address | Denise Okoro\n8814 Heron Pointe Drive\nOrlando, FL 32836 | lines
lot: Your lot, unit or account number | Lot 47
signer: Who signs | Denise Okoro
date: Date | 2027-05-06 | date
@ The association
to: Name and address | Heron Pointe Homeowners Association, Inc.\nIn care of Lakeside Community Management\n77 Orange Avenue\nOrlando, FL 32801 | lines
@ The notice
notice: Date on their notice | 2027-04-28 | date
says: What it says you did | the shed behind my garage was built without approval | long
fine? Is there a fine? | *yes: Yes | no: Not yet
amount: How much | 100 | money
@ Your side
why: Why it's wrong | The architectural committee approved the shed by email on March 3, 2026. A copy is enclosed.\nSection 6.2 covers sheds "visible from the street." Mine can't be seen from the street, as the photos show. | lines
others? Do others do the same without being fined? | no: No, or I'd rather not say | *yes: Yes
other: Who, or where | Lots 31, 39 and 52 have sheds of the same size, in plain view.
@ What you want
want? What are you asking for? | *drop: Drop it | time: Give me time to fix it
until: Fix it by | 2027-07-01 | date
---
{me}
{date}
**By certified mail and email**
{to}
**{lot}: your notice of {notice}**
To the board:
You wrote that {says}. I disagree{want=time:, but I'd like to settle this}.{fine=yes: Your notice also mentions a fine of {amount}.}
**Please treat this letter as my request for a hearing**, and don't charge or collect any fine until it has been held.
> Ask for the hearing in the first few lines. The time limit is often two weeks from the notice, and it's easy to lose by arguing first.
### Why the notice is wrong
1) {why}
[others=yes] The rule also isn't being applied to everyone. {other}
### What I need before the hearing
Please send me, at least five days before it:
a) the exact rule, with its section number, and the date it was adopted;
b) the photos, complaints and inspection notes that you're relying on;
c) the minutes of the meeting where the fine or the notice was approved;
d) the list of fines given for the same thing in the last two years, with names taken out.
> An owner can usually see most of this just by asking in writing. In Florida, records have to be made available within 10 business days.
### What I'm asking for
[want=drop] Please withdraw the notice{fine=yes: and cancel the fine}, and confirm it in writing.
[want=time] Please give me until **{until}** to put it right, and confirm in writing that there will be no fine if I do.
I'll keep paying my regular dues. {fine=yes:If you make me pay the fine before the hearing, I'll pay it under protest, and I'll want it back.}
Please keep this letter with the association's records.
Sincerely,
+sign me | {signer}
Enclosed: the notice, and copies of what I've mentioned
`;
