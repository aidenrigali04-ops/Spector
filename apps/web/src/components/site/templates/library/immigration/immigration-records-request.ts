export default String.raw`
slug: immigration-records-request
title: Ask for your *immigration file*
name: Immigration records request
also: immigration FOIA request, A-file request, USCIS FOIA letter, CBP records request, Privacy Act request immigration, get my immigration records
use: The words to use when you ask an agency for your file, so you can see what they know before you file anything new.
kind: letter
area: immigration
when: You're not sure what you signed at the border, what an old lawyer filed, or whether there's an order against you.
not: You want records from a police department or a city. Use the [public-records-request].
sign: The person whose file it is, even if a lawyer sends it.
state: Everywhere | this is federal. USCIS takes requests only through a free account on its website, so paste these words there.
state: No status, or an old deportation order? | Talk to a lawyer before you send anything with your address on it.
law: How USCIS wants to be asked | USCIS, Request records | https://www.uscis.gov/records/request-records-through-the-freedom-of-information-act-or-privacy-act
law: Your right to government records | 5 U.S.C. § 552 | https://www.law.cornell.edu/uscode/text/5/552
law: Your right to records about you | 5 U.S.C. § 552a | https://www.law.cornell.edu/uscode/text/5/552a
law: Signing under penalty of perjury | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
q: Which agency has what? | USCIS has applications and your A-file. Customs and Border Protection has entries, exits and what happened at the border. The immigration court has hearings and orders.
q: How long does it take? | The law says 20 business days, but it often takes months. If you have a hearing coming up, send proof of it, and USCIS moves you ahead.
with: foia-request, filing-cover-letter, personal-declaration
---
@ You
me: Your full name | María Fernanda Ochoa Ruiz
also: Other names you've used | María Ochoa, Fernanda Ruiz
me_at: Mailing address, phone and email | 305 Whalley Avenue, New Haven, CT 06511, (555) 010-0192, mf.ochoa@mail.example | long
born: Date of birth | 1994-10-29 | date
born_at: Country where you were born | Ecuador
number: Your A-number, if you have one | A 098 765 432
date: Date | 2027-02-25 | date
@ What you want
who? Which agency | *uscis: USCIS | cbp: Customs and Border Protection | court: The immigration court
what: What you're asking for | My complete A-file, every page, including applications, notes, interviews and decisions\nAny order of removal or deportation, and proof of how it was sent to me | lines
when: Dates and places that will help them look | I entered at San Ysidro, California, around March 2009, with my mother, Rosa Ruiz. She filed an application for us in 2011. | long
hearing? Do you have a hearing coming up? | *no: No | yes: Yes
hearing_on: Date and place of the hearing | September 14, 2027, at the Hartford immigration court
---
{me}
{me_at}
{date}
{who=uscis:U.S. Citizenship and Immigration Services // National Records Center, FOIA/PA Office}{who=cbp:U.S. Customs and Border Protection // FOIA Division}{who=court:Executive Office for Immigration Review // FOIA Service Center}
**Request for my own records**
To the records officer:
Under the Freedom of Information Act (5 U.S.C. § 552) and the Privacy Act (5 U.S.C. § 552a), I'm asking for records about me.
### Who I am
|| What | About me
| Full name | {me}
| Other names | {also}
| Date of birth | {born}
| Country of birth | {born_at}
| A-number | {number}
### What I'm asking for
- {what}
**To help you find them:** {when}
> Ask for one person at a time. USCIS won't take one request for a whole family.
### How I'd like them
Please send them electronically. If you leave something out, tell me what, why, and how to appeal. I'll pay up to $25. If it costs more, please ask me first.
[hearing=yes] **Please move this ahead.** I have a hearing on {hearing_on}. Proof is attached.
### My consent
I'm the person named above, and I agree that these records may be sent to me. I declare under penalty of perjury under the laws of the United States of America that this is true and correct. Executed on {date}.
+sign me | {me}
`;
