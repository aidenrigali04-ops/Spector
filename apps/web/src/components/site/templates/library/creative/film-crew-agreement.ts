export default String.raw`
slug: film-crew-agreement
title: *Film crew* deal memo
name: Film crew deal memo
also: crew agreement, film crew contract, production crew deal memo, independent film crew hire agreement
use: Hires one person for a film, video or photo shoot: the job, the days, the rate and who owns the footage.
kind: contract
area: employment
when: You're hiring a camera operator, sound mixer, editor or assistant for a shoot.
not: You're hiring a company that brings its own crew. Use the [independent-contractor-agreement].
not: The production is under a union contract. Use the union's own deal memo.
sign: The producer and the crew member, before the first day.
state: California, New York and others | treat most crew members on set as employees, whatever the contract says. That means payroll, overtime and workers' compensation.
law: Hours worked past 40 in a week, for employees | 29 U.S.C. § 207 | https://www.law.cornell.edu/uscode/text/29/207
law: Film work can be "made for hire" if a signed paper says so | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
q: Can I pay in "credit and a copy"? | Not to people working for a business that hopes to earn from the project. Minimum wage applies. Student and hobby films have more room.
q: What's a kit fee? | Rent for the gear a crew member brings. List the gear, because your insurance has to cover it while it's on your set.
with: location-release, photo-release
---
@ Who
company: Production company | Long Porch Pictures, LLC
person: Crew member | Kwame Osei
job: Job | sound mixer
project: Project | Slow Water, a short film
date: Date | 2027-03-20 | date
@ The days
days: Days and places | April 12 to 15, 2027, near Asheboro, North Carolina | long
length: Hours in a working day, with meals | 12 | number
@ The pay
rate: Rate for a day | 550 | money
over: Rate for each hour after that | 82.50 | money
kit: Rent for gear, each day | 125 | money
gear: The gear | a mixer, two wireless sets and a boom microphone | long
paid? Paid as | *employee: An employee, through payroll | contractor: A contractor, on an invoice
credit: On-screen credit | Sound mixer: Kwame Osei
---
# Film crew deal memo
**{company}** (the **"Company"**) hires **{person}** (the **"Crew Member"**) on {date} as {job} for {project} (the **"Project"**).
## Days and hours {#days}
a) The work is on {days}. The Company sends a call sheet by 6 p.m. the evening before each day.
b) A day is up to {length} hours, with a sit-down meal at least every six hours and at least 10 hours off between days.
> Long days cause most accidents on small shoots, many of them on the drive home. Offer a room or a ride after a long one.
## Pay {#pay}
|| For | Amount
| Each day, up to {length} hours | {rate}
| Each hour after that | {over}
| Rent for gear, each day | {kit}
a) {paid=employee:The Crew Member is an employee for these days. The Company pays through payroll on its next regular payday, takes out taxes, and pays at least the minimum wage and any overtime the law asks for.}{paid=contractor:The Crew Member is an independent contractor, sends an invoice, and is paid within 15 days. They pay their own taxes and insurance.}
b) The Company pays for travel and lodging it approved beforehand, and feeds everyone on set.
c) If the Company cancels a day less than 48 hours before, it pays half the day's rate. Less than 24 hours before, it pays all of it.
## Gear {#gear}
The Crew Member brings {gear}. The Company's insurance covers it while it's being used for the Project, and the Company pays for loss or damage that isn't the Crew Member's fault.
## Who owns the work {#ownership}
What the Crew Member makes for the Project is made for hire and belongs to the Company from the start. If the law sees any of it differently, the Crew Member assigns it to the Company now. They may show short clips to get work, once the Project is public.
## Credit {#credit}
If the Project is finished and the Crew Member did the job, the credits will say "{credit}". A mistake gets fixed in every version made after someone points it out.
## Safety and respect {#safety}
a) Nobody has to do something they think is unsafe. Anyone can stop the work by saying so, and won't be punished for it.
b) No harassment of any kind. Report it to the producer or anyone in charge, who must act on it the same day.
c) Real weapons and live ammunition are never allowed on set.
## Keeping quiet {#quiet}
The Crew Member won't post the script, the set or the cast until the Company does. This doesn't stop anyone from talking about pay, safety or treatment at work.
## Leaving {#leaving}
Either party may end this with a day's notice. The Company pays for the days worked. It can end it at once for dangerous or abusive behavior.
+law North Carolina | the state courts in Randolph County, North Carolina
+sign company | {company} | by
+sign crew_member | {person}
`;
