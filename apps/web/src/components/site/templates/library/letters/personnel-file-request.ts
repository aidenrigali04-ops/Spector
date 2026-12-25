export default String.raw`
slug: personnel-file-request
title: Ask for your *personnel file*
name: Personnel file request
also: employee file request letter, request copy of personnel records, letter to HR for employee file, payroll records request, request employment records
use: Asks an employer for a copy of what's in your file, with your state's rule and deadline written in.
kind: letter
area: employment
when: You've been written up, passed over or let go, or you just want to know what's there.
not: You're after unpaid wages. Send the [wage-demand], which asks for the time records too.
sign: You. Someone else can ask for you if you say so in writing.
state: About 20 states | give workers at private companies this right. In the others, ask anyway, and look at your handbook.
state: New York | since November 8, 2026, five business days, at no cost, up to twice a year. It covers people who have left, too.
state: Government workers | usually have a right to their file under other rules.
law: New York's new law, explained | N.Y. Labor Law § 210-b | https://www.ebglaw.com/insights/publications/new-york-enacts-personnel-file-access-law-employer-obligations-and-deadlines
law: California: 30 days, and $750 if they don't | Cal. Labor Code § 1198.5 | https://california.public.law/codes/labor_code_section_1198.5
law: Massachusetts: five business days | Mass. Gen. Laws ch. 149, § 52C | https://malegislature.gov/Laws/GeneralLaws/PartI/TitleXXI/Chapter149/Section52C
law: Washington: 21 days, at no cost | RCW 49.12.250 | https://app.leg.wa.gov/rcw/default.aspx?cite=49.12.250
law: Minnesota: seven working days | Minn. Stat. § 181.961 | https://www.revisor.mn.gov/statutes/cite/181.961
q: What won't they show me? | Reference letters, notes about an investigation, and other people's names are often held back.
q: Something in it is wrong. What can I do? | Ask them to correct it. If they won't, many states let you add your own page, which has to go wherever the file goes.
with: wage-demand, accommodation-request, resignation-letter, settlement-agreement
---
@ You
me: Your name and address | Nadia Petrov\n73 Clinton Avenue\nAlbany, NY 12210 | lines
signer: Who signs | Nadia Petrov
date: Date | 2027-05-17 | date
@ The employer
to: Name and address | Hudson Valley Labs, Inc.\nAttention: Human Resources\n1 Canal Road\nTroy, NY 12180 | lines
job: Your job | lab technician
from: First day | 2024-01-08 | date
still? Do you still work there? | *no: No | yes: Yes
until: Last day | 2027-05-07 | date
@ Which rule
where? Where do you work? | *ny: New York | ca: California | ma: Massachusetts | wa: Washington | mn: Minnesota | other: Another state
@ What you want
extra: Anything special to include | The write-up dated March 30, 2027, and any notes behind it.\nMy pay and hours from January 2026 on. | lines
how: How to send it | by email to nadia.petrov@mail.example, or by mail to the address above | long
---
{me}
{date}
**By certified mail and email**
{to}
**Request for my personnel file**
To whom it may concern:
[still=no] I worked for you as a {job} from {from} to {until}.
[still=yes] I've worked for you as a {job} since {from}.
Please send me a complete copy of my personnel file, wherever its parts are kept, on paper or on a computer.
### What to include
a) My application, offer letter and anything I've signed.
b) Reviews, warnings, complaints and praise, and anything I wrote in answer.
c) Records of pay, hours, raises, leave and training.
d) The policies and handbook that applied to me.
[still=no] e) The papers about my leaving, with the reason that you recorded.
Please make sure that it has:
- {extra}
> Name the one document that you really want. A general request gets a general answer.
### When
[where=ny] New York gives you **five business days** from this letter, at no cost to me (Labor Law § 210-b).
[where=ca] California gives you **30 days** from this letter (Labor Code § 1198.5). An employer who misses it can owe a penalty of $750.
[where=ma] Massachusetts gives you **five business days** from this letter (Mass. Gen. Laws ch. 149, § 52C).
[where=wa] Washington gives you **21 days** from this letter, at no cost to me (RCW 49.12.250).
[where=mn] Minnesota gives you **seven working days** from this letter, or 14 if the file is kept in another state (Minn. Stat. § 181.961).
[where=other] Please send it within 30 days. If you think that the law here doesn't require it, tell me why, and which policy you're following.
Please send it {how}. If you're leaving anything out, tell me what it is and why.
Please also keep everything that you have about me, and don't change or delete any of it.
> That last sentence matters if you may bring a claim. Once they've read it, a missing page starts to look deliberate.
Sincerely,
+sign me | {signer}
`;
