export default String.raw`
slug: adverse-action-notices
title: *Adverse action* notices
name: Adverse action notices
also: pre-adverse action letter, adverse action letter, FCRA adverse action notice, background check rejection letter, final adverse action
use: The two letters to send when something in a background report may cost someone the job.
kind: letter
area: employment
when: A background report has come back with something that may change your mind.
not: You turned the person down for a reason that has nothing to do with the report. An ordinary letter will do.
sign: You sign both letters. Send the first one with the report itself and the government's summary of rights, then wait before you send the second.
state: California, New York City, Illinois and others | want you to weigh how old and how relevant a conviction is, and to write down why it matters for the job.
law: The first letter, before you decide | 15 U.S.C. § 1681b(b)(3) | https://www.law.cornell.edu/uscode/text/15/1681b
law: The second letter, once you've decided | 15 U.S.C. § 1681m(a) | https://www.law.cornell.edu/uscode/text/15/1681m
q: How long do I wait between the letters? | The law says a reasonable time. Five business days is the usual minimum, and longer if the applicant says they're correcting a mistake.
q: Which summary of rights do I send? | The one from the Consumer Financial Protection Bureau called "A Summary of Your Rights Under the Fair Credit Reporting Act". Your background check company will have the current copy.
with: background-check-disclosure, offer-letter
---
@ Who
company: Employer | Tidewater Robotics, Inc.
applicant: Applicant | Daniel Osei
applicant_address: Applicant's address | 41 Spa Creek Lane, Annapolis, MD 21403 | long
job: Job | Controls engineer
sender: Who signs, with their title | Leah Okafor, chief operating officer
contact: Phone and email for questions | (555) 010-0118, people@tidewaterrobotics.example
@ The report
agency: Background check company | Clearview Screening Services
agency_address: Its address and toll-free number | PO Box 4410, Dayton, OH 45401, (800) 555-0136 | long
@ The dates
first: Date of the first letter | 2027-05-20 | date
wait: Business days they have to answer | 7 | number
second: Date of the second letter | 2027-06-01 | date
---
### First letter: before you decide
{first}
{applicant}
{applicant_address}
Dear {applicant},
You applied to {company} for the job of {job}, and gave us permission to get a background report. We may decide not to hire you because of something in it. **We haven't decided yet.**
With this letter are a copy of the report and a summary of your rights under the Fair Credit Reporting Act. The report came from {agency}, {agency_address}.
If anything in the report is wrong or incomplete, or you'd like us to know more about it, please tell us within {wait} business days, at {contact}. We'll wait for you. You can also ask {agency} to correct a mistake.
> Send the report and the summary with this. A letter that arrives without them doesn't meet the rule.
Sincerely,
+sign first_letter | {sender}
=== Second letter: once you've decided {#second}
{second}
{applicant}
{applicant_address}
Dear {applicant},
We've decided not to offer you the job of {job}. The decision was based in whole or in part on the background report from {agency}, {agency_address}.
{agency} didn't make this decision and can't tell you why it was made.
You have the right to:
- a free copy of your report from {agency}, if you ask within 60 days; and
- dispute with {agency} anything in it that's inaccurate or incomplete.
Thank you for your interest in {company}. If you have questions, please write to {contact}.
> Every sentence in the middle of this letter is one the law asks for. Add kindness around them, but don't cut them.
Sincerely,
+sign second_letter | {sender}
`;
