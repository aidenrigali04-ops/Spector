export default String.raw`
slug: invitation-letter
title: *Invitation* letter for a visit
name: Invitation letter for a U.S. visa
also: invitation letter for tourist visa, B2 visa invitation letter, letter of invitation to visit USA, visitor visa letter, sponsor letter for visitor
use: Tells a visa officer who's coming, why, for how long, where they'll sleep, who pays and why they'll go home.
kind: letter
area: immigration
when: A parent, a relative or a friend is applying for a visitor visa to see you.
not: They want to live or work here. No letter can fix the wrong visa, and saying otherwise can bar them for good.
sign: You, the host. Send it to your guest, who takes it to the interview.
state: Everywhere | this is federal. No visa needs an invitation letter, and officers decide mostly on the visitor's own ties to home.
law: The law presumes that a visitor means to stay | 8 U.S.C. § 1184(b) | https://www.law.cornell.edu/uscode/text/8/1184
law: Promising to pay for a visitor | USCIS, Form I-134 | https://www.uscis.gov/i-134
law: False statements for a visa | 18 U.S.C. § 1546 | https://www.law.cornell.edu/uscode/text/18/1546
q: Does this letter get them the visa? | No. It answers questions if the officer asks them. What counts most is your guest's job, home and family back there.
q: Am I promising the government anything? | Not with this letter. If you sign Form I-134, you're declaring that you'll pay for them while they're here.
with: character-letter, employment-verification-letter, translation-certificate
---
@ You
me: Your full name | Anjali Deshmukh
me_at: Your address, phone and email | 74 Beacon Hill Drive, Edison, NJ 08820, (555) 010-0126, anjali.d@mail.example | long
status: Your status here | a U.S. citizen
job: What you do | a pharmacist at Raritan General Hospital
date: Date | 2027-02-18 | date
@ Your guest
who: Full name, as in the passport | Sunita Deshmukh
born: Date of birth | 1958-08-30 | date
passport: Passport number and country | Z4418207, India
tie: Who they are to you | my mother
home: Where they live | Nashik, India
@ The visit
why: Why they're coming | to be here when my first child is born, and to see Niagara Falls | long
from: Arriving about | 2027-05-10 | date
until: Leaving about | 2027-08-05 | date
stay: Where they'll stay | with me, at the address above
pays? Who pays | *me: You | them: They do | both: You'll share it
back: Why they'll go home | My father lives in Nashik and isn't well enough to travel. She has a seat on the board of a girls' school there, which opens again in August. | long
---
{me}
{me_at}
{date}
To the Consular Officer:
**Invitation for {who}, passport {passport}**
I'm {me}, {status}, and I work as {job}. I'd like to invite {tie}, **{who}**, born on {born}, who lives in {home}, to visit me in the United States.
**Why.** My guest is coming {why}.
**When.** From about {from} until about {until}.
**Where.** My guest will stay {stay}.
**Who pays.** {pays=me:I'll pay for the trip, food and medical insurance.}{pays=them:My guest is paying for the trip.}{pays=both:We'll share the costs. I'm paying for the room, food and medical insurance.}
**Going home.** {back} The return ticket will be booked before the trip.
> Be exact and be brief. If a date or a reason here doesn't match what your guest says at the window, the letter does harm.
I understand that a visitor can't work here, and has to leave on time.
Enclosed are copies of my passport, a recent pay stub, and a bill that shows my address.
Thank you for considering this.
Sincerely,
+sign me | {me}
`;
