export default String.raw`
slug: reference-release
title: Permission to *check references*
name: Permission to check references
also: employment reference release, reference check consent form, authorization to release employment information, reference authorization
use: Lets a past employer or school speak freely about someone who's applied to you.
kind: form
area: employment
when: You'll call past employers yourself and want them to feel able to talk.
not: A background check company will do it. You need the [background-check-disclosure].
sign: The applicant signs. Send a copy to anyone who asks for one.
state: Most states | protect an employer that gives an honest reference. Signed permission makes people more willing to use that protection.
law: Schools need written consent to share student records | 34 C.F.R. § 99.30 | https://www.law.cornell.edu/cfr/text/34/99.30
q: What may I ask? | What bears on the job: dates, duties, strengths, how they worked with others, whether they'd be hired again. Don't ask about health, age, family, religion or national origin.
q: Why do companies only confirm dates? | They're afraid of being sued. This form takes away most of that worry.
with: offer-letter, background-check-disclosure, internship-agreement
---
@ Who
applicant: Applicant | Joanna Pike
company: Employer checking references | Verdant Solar Installers, Inc.
job: Job | Sales consultant
date: Date | 2026-12-01 | date
@ Who may be called
refs: People and places to call | Brightline Windows, Marcus Teller, sales manager, (555) 010-0163\nEastbrook College, registrar's office | lines
notyet: Please don't call yet | my present employer
days: Days this permission lasts | 90 | number
---
# Permission to check references
I, {applicant}, have applied to {company} for the job of {job}.
## What I agree to {#permission}
{company} may ask the people and places below about my work or studies, and they may answer:
- {refs}
They may say when I worked or studied there, what I did, how well I did it, why I left, and whether they'd have me back.
Please don't contact {notyet} until I've been offered the job and have told you it's all right.
> The last line matters to most applicants. Calling a present employer too soon can cost them the job they have.
## A promise in return {#release}
I won't bring a claim against anyone named here, or against {company}, for giving or asking for honest answers to those questions. That doesn't cover an answer someone knows is false.
## How long {#term}
This permission lasts {days} days from the date below. A copy is as good as the original. I may take it back at any time by telling {company} in writing.
Date: {date}
+sign applicant | {applicant}
`;
