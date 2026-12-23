export default String.raw`
slug: employment-verification-letter
title: *Employment* verification letter
name: Employment verification letter
also: proof of employment letter, job letter for visa, employment letter for green card, letter of employment for mortgage, salary verification letter, experience letter for immigration, proof of income letter, income verification letter, proof of employment, H-1B experience letter
use: An employer says in one page that someone works there, doing what, since when, for how much.
kind: letter
area: employment
when: An employee needs proof of a job for an immigration case, a visa, a mortgage or an apartment.
not: You're recommending them, or they're leaving. Think about a [reference-release] first.
sign: HR, or a manager who has the power to. On company letterhead.
state: Every state | say only what the employee has agreed that you may share. Pay is private.
law: Letters that prove experience for a work-based green card | 8 C.F.R. § 204.5(g) | https://www.law.cornell.edu/cfr/text/8/204.5
law: Checking a sponsor's income | 8 C.F.R. § 213a.2 | https://www.law.cornell.edu/cfr/text/8/213a.2
q: Do we have to write one? | Most states don't make you. But an immigration case or a home may depend on it, and it takes ten minutes.
q: What do immigration officers look for? | For experience, what the person did every day, in detail, with exact dates and hours. A job title alone proves nothing.
with: offer-letter, reference-release, invitation-letter, filing-cover-letter
---
@ The company
company: Company, address and phone | Redwood Creek Robotics, Inc.\n1500 Seaport Boulevard\nRedwood City, CA 94063\n(555) 010-0137 | lines
short: Company's short name | Redwood Creek Robotics
signer: Who signs | Marguerite Dubois
title: Their job title | Director of People
contact: Direct phone and email | (555) 010-0138, marguerite@redwoodcreek.example
date: Date | 2027-06-07 | date
@ The employee
who: Full name | Arjun Venkataraman
job: Job title | Senior Controls Engineer
start: Started on | 2022-09-06 | date
now? Do they still work there? | *yes: Yes | no: No
end: Last day | 2027-05-28 | date
hours: Hours a week | 40 | number
kind? The job is | *full: Permanent and full time | part: Permanent and part time | term: For a fixed time
@ What to include
pay? Include their pay? | *yes: Yes | no: No
salary: Pay a year, before taxes | 168000 | money
duties? Include what they do? | *yes: Yes, in detail | no: No
does: Duties, with the time each takes | Designs and tests motion control software for warehouse robots, in C++ and Python (about 60 percent)\nLeads design reviews and mentors two junior engineers (about 25 percent)\nWorks with customers on site when a new system starts up (about 15 percent) | lines
needs: What the job requires | a bachelor's degree in electrical or mechanical engineering and five years of experience | long
why? What it's for | *immigration: An immigration case | loan: A mortgage or a rental | any: Not said
---
{company}
{date}
{why=immigration:U.S. Citizenship and Immigration Services}{why=loan:To the lender or landlord}{why=any:To whom it may concern}
**{who}: proof of employment**
To whom it may concern:
[now=yes] **{who} works for {short} as {job}**, and has since {start}.
[now=no] **{who} worked for {short} as {job}** from {start} to {end}.
{kind=full:The job is permanent and full time}{kind=part:The job is permanent and part time}{kind=term:The job is for a fixed time}, at {hours} hours a week. {pay=yes:The pay is {salary} a year before taxes.}
[now=yes] {why=loan:We have no plans to end this job.}{why!=loan:We expect this job to go on.}
[duties=yes] ### What the job is
[duties=yes] - {does}
[duties=yes] It requires {needs}.
> Match the job title, dates and hours to the payroll record and to the forms. A small mismatch can bring a request for more evidence, and months of delay.
{who} has agreed that we may share this. If you'd like to confirm it, please contact me at {contact}.
Sincerely,
+sign signer | {signer}
{title}
`;
