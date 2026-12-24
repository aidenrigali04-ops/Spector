export default String.raw`
slug: job-application
title: *Job application* form
name: Job application form
also: employment application template, application for employment, job application pdf, employee application form, small business job application
use: Asks everyone the same fair questions, and leaves out the ones that get employers sued.
kind: form
area: employment
when: You're hiring, and résumés alone aren't enough.
not: You've picked someone. Use the [offer-letter].
not: You want a background check. That needs a page of its own: the [background-check-disclosure].
sign: The applicant.
state: Many states | don't let you ask what someone earned before. This form doesn't.
state: Many states and cities | don't let you ask about a criminal record on an application. This form doesn't.
state: Massachusetts and Maryland | want their own notice about lie detector tests on every application, word for word, and Maryland wants a place to sign for it. Say where the job is, and it's here.
state: California, Colorado, New York, Washington and others | want the pay range in the ad.
law: Questions to stay away from | EEOC, Prohibited practices | https://www.eeoc.gov/prohibited-employment-policiespractices
law: Pay history in California | Cal. Lab. Code § 432.3 | https://california.public.law/codes/labor_code_section_432.3
law: Lie detector tests | 29 U.S.C. § 2002 | https://www.law.cornell.edu/uscode/text/29/2002
law: Massachusetts's notice | Mass. Gen. Laws ch. 149, § 19B | https://malegislature.gov/Laws/GeneralLaws/PartI/TitleXXI/Chapter149/Section19B
law: Maryland's notice | Md. Code, Lab. & Empl. § 3-702 | https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=gle&section=3-702&enactments=false
q: Can I ask how old someone is? | Only whether they're old enough for the job. Leave out birthdays and graduation years.
q: Can I ask if they're a citizen? | Ask only whether they're allowed to work in the United States, and ask everyone.
q: How long do I keep these? | At least a year from the day you decide, even for people you turned down.
with: offer-letter, background-check-disclosure, reference-release, employee-handbook
---
@ The job
company: Company | Cobalt Coffee Roasters, LLC
job: Job | shift lead, Portland roastery
pay: Pay range | $23 to $27 an hour, plus tips
hours: Hours | about 32 a week, including one weekend day
needs: What the job needs that you have to ask about | Lift 50 pounds, with help or a cart if needed\nHave or get an Oregon food handler's card within 30 days | lines
send: How to send it back | by email to jobs@cobaltcoffee.example
close: Send it by | 2027-03-19 | date
sixteen? How old do they have to be? | *eighteen: 18 or older | sixteen: 16 or older
where? Where is the job? | *other: In another state | ma: In Massachusetts | md: In Maryland
---
# Job application
**{company}**
**Job:** {job}. **Pay:** {pay}. **Hours:** {hours}.
Send this back by {close}, {send}. If you need this form in another way, or help at an interview because of a disability, tell us and we'll arrange it.
> The line about help isn't only kind. The law asks you to make applying possible.
### About you
|| Question | Your answer |
| Name | |
| Name you go by | |
| Phone and email | |
| City and state | |
### The basics
[] I'm {sixteen=eighteen:18}{sixteen=sixteen:16} or older.
[] I'm allowed to work in the United States. (If we hire you, you'll show papers then, not now.)
[] I can work the hours above, or: ____________________
**When could you start?** ____________________
### What the job needs
Can you do each of these, with or without some help or a change?
[] Yes to all of them:
- {needs}
[] Not yet, or I'd like to talk about: ____________________
> Ask whether they can do the work, never about their health. "Any back trouble?" is a question you can't ask.
### Where you've worked
|| Employer | Job | From and to | Why you left |
| | | | |
| | | | |
| | | | |
Leave out what you were paid. We don't want to know.
### School and training
|| School or course | What you studied or earned |
| | |
| | |
### In your own words
**Tell us about a time that you fixed a problem for a customer or a coworker.**
____________________________________________________________
____________________________________________________________
### People we can call
|| Name | How they know you | Phone or email |
| | | |
| | | |
### Before you sign
a) What I've written is true. If something important isn't, I may not be hired, or may lose the job.
b) This isn't a promise of a job. If I'm hired, either of us can end it at any time, unless the law or a contract says otherwise.
c) **We hire people for what they can do.** We don't decide by race, color, religion, sex, pregnancy, sexual orientation, gender identity, national origin, age, disability, genetic information, military service, or anything else that the law protects.
[where=other] d) We won't ask you to take a lie detector test. Federal law doesn't let most private employers use one.
[where=ma] **It is unlawful in Massachusetts to require or administer a lie detector test as a condition of employment or continued employment. An employer who violates this law shall be subject to criminal penalties and civil liability.**
[where=md] **UNDER MARYLAND LAW, AN EMPLOYER MAY NOT REQUIRE OR DEMAND, AS A CONDITION OF EMPLOYMENT, PROSPECTIVE EMPLOYMENT, OR CONTINUED EMPLOYMENT, THAT AN INDIVIDUAL SUBMIT TO OR TAKE A POLYGRAPH EXAMINATION OR SIMILAR TEST. AN EMPLOYER WHO VIOLATES THIS LAW IS GUILTY OF A MISDEMEANOR AND SUBJECT TO A FINE NOT EXCEEDING $100.**
[where=md] I've read this notice. Signature: ____________________ Date: ____________________
[where=ma,md] > Leave the notice exactly as it is. The state wrote it, and wants it on every application.
+sign applicant | ____________________
> Give everyone the same form and ask everyone the same questions. That's most of what it takes to be fair, and to show it later.
`;
