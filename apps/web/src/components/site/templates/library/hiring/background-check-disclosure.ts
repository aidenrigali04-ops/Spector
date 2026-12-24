export default String.raw`
slug: background-check-disclosure
title: *Background check* disclosure and permission
name: Background check disclosure and permission
also: FCRA disclosure, background check authorization form, background check consent form, consumer report disclosure, employment screening consent
use: The separate page federal law asks for before you order a background check on someone you might hire.
kind: form
area: employment
when: You're about to order a report on an applicant from a background check company.
not: You're only calling references yourself. Use the [reference-release].
sign: The applicant signs. Give it to them as its own document, never inside the application.
state: California, New York, Washington and other states | ask for extra words or their own notice. California wants a separate form of its own.
state: Many cities and states | don't let you ask about criminal records until after you've made an offer.
law: The stand-alone notice and the written permission | 15 U.S.C. § 1681b(b)(2) | https://www.law.cornell.edu/uscode/text/15/1681b
law: What you have to do before turning someone down over a report | 15 U.S.C. § 1681b(b)(3) | https://www.law.cornell.edu/uscode/text/15/1681b
q: Why does it have to be a separate page? | Because the law says the notice must stand alone. Employers have paid out millions over forms that added a liability waiver or tucked the notice into an application.
q: Can I add a line releasing us from liability? | No. That's the mistake most of the lawsuits are about.
with: adverse-action-notices, offer-letter, reference-release
---
@ Who
company: Employer | Tidewater Robotics, Inc.
applicant: Applicant | Daniel Osei
job: Job | Controls engineer
date: Date | 2027-05-12 | date
---
# Notice about a background check
{company} may get a background report about you for employment purposes. The report will come from a company whose business is preparing them. It may include information about your character, general reputation, personal characteristics and way of living, as far as they relate to the job.
> This page has to stand alone: no waiver, no state notices, no other terms. Give it to the applicant by itself, and before you order anything.
=== Your permission {#permission}
I've read the notice called "Notice about a background check". I give {company} permission to get a background report about me for employment purposes, for the job of {job}.
If I'm hired, this permission lasts while I work there, unless the law says otherwise. I can take it back at any time in writing.
[] I'd like a free copy of any report. (In some states you have a right to one.)
> A second page, signed separately. Leave dates of birth and Social Security numbers off it, and collect them through the background check company's own secure form.
Full name: {applicant}
Date: {date}
+sign applicant | {applicant}
`;
