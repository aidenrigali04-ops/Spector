export default String.raw`
slug: parking-ticket-appeal
title: Fight a *parking ticket*
name: Parking ticket appeal letter
also: contest parking ticket letter, parking citation dispute, dispute parking violation, request for initial review, broken meter ticket appeal, private parking charge letter
use: Contests a parking ticket by mail in under a page, with the one fact that decides it and the photo that proves it.
kind: letter
area: litigation
when: The meter was broken, the sign was missing, the car wasn't yours, or the ticket has a mistake in it.
not: It's a moving violation, such as speeding. That goes to a court, and it can cost you points.
sign: The person the car is registered to.
state: Pay or fight | rarely both. In most cities, paying means that you admit it.
state: California | ask for a first review within 21 days of the ticket, or 14 days of the reminder. It's free. If they say no, you can ask for a hearing.
state: New York City | you can contest it online, by mail or in the app, and late fees start after 30 days.
state: A ticket from a private company | in a store's lot isn't a government fine. It's a claim that you broke a contract, and the answer to it is different.
law: California: how a review works | Cal. Veh. Code § 40215 | https://california.public.law/codes/vehicle_code_section_40215
law: New York City: how to dispute one | NYC Department of Finance | https://www.nyc.gov/site/finance/vehicles/dispute-a-ticket.page
q: What wins? | Something that can be seen: a photo of the sign or the meter, a receipt with a time, a wrong plate or a wrong street on the ticket.
q: What never wins? | "I was only gone for five minutes," "everyone parks there," and "I didn't see the sign."
q: Will it hurt my credit? | Not by itself, but old tickets can stop you renewing a registration, or get the car towed. Don't let it sit.
with: public-records-request, billing-error-letter, demand-for-payment, small-claims-statement
---
@ You
me: Your name and address | Sofia Reyes\n218 Alvarado Street\nSan Diego, CA 92109 | lines
signer: Who signs | Sofia Reyes
date: Date | 2027-03-08 | date
@ The ticket
to: Where appeals go | City of San Diego\nParking Administration\nP.O. Box 129038\nSan Diego, CA 92112 | lines | It's on the back of the ticket
number: Ticket number | SD 4418 2290
on: Date of the ticket | 2027-03-02 | date
at: Time | 2:14 p.m.
where: Where the car was | 1400 block of Garnet Avenue
plate: Your plate number, and its state | 8XKR214, California
@ Why it's wrong
why? Which is it? | *meter: The meter or the app was broken | sign: The sign was missing or hidden | paid: I had paid, or had a permit | error: The ticket has a mistake | sold: I'd sold the car, or it was stolen | help: An emergency
fact: What happened, in two or three sentences | Meter 1406 showed "FAIL" and took neither coins nor cards. I photographed it at 1:35 p.m., and reported it to the number on the meter at 1:38. | long
proof: What you're enclosing | The ticket\nA photo of the meter, with the time on it\nA screenshot of my call at 1:38 p.m. | lines
---
{me}
{date}
{to}
**Ticket {number}: please review and cancel it**
To whom it may concern:
I'm contesting this ticket, given on {on} at {at}, at {where}, to the car with plate {plate}.
[why=meter] **The meter wasn't working.** {fact}
[why=sign] **There was no sign that a driver could see.** {fact}
[why=paid] **I had paid, or had the right to park there.** {fact}
[why=error] **The ticket describes something that didn't happen.** {fact}
[why=sold] **I didn't have the car that day.** {fact}
[why=help] **It was an emergency.** {fact}
> One reason, the strongest. A second, weaker one gives them something easy to say no to.
Please cancel the ticket. If you decide against me, tell me why in writing, and how to ask for a hearing. Please stop any late fee while you're deciding.
I haven't paid, because paying would mean that I agree.
Sincerely,
+sign me | {signer}
### Enclosed
- {proof}
`;
