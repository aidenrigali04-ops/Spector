export default String.raw`
slug: special-education-request
title: Ask a school for a *special education* evaluation
name: Special education evaluation request
also: IEP request letter, request for special education evaluation, letter to school for evaluation, 504 plan request letter, parent letter requesting IEP, child find letter, independent educational evaluation request, school records request letter
use: Makes a school decide in writing whether to test your child for special education, and starts the clock.
kind: letter
area: litigation
when: Your child is struggling at school, and you think that a disability may be part of it.
not: Your child already has a plan and it isn't being followed. Ask in writing for a meeting of the plan's team.
sign: A parent or guardian. You don't need a doctor's note, or the school's permission to ask.
state: Texas | the school has 15 school days to answer you, and 45 school days to finish testing once you've agreed.
state: California | 15 days to send you a testing plan, then 60 days from your yes to finish and meet.
state: New York | 60 days from your yes.
state: Most other states | 60 days from your yes, or the state's own number.
law: Your right to ask, and the 60 days | 34 C.F.R. § 300.301 | https://www.law.cornell.edu/cfr/text/34/300.301
law: If they say no, they must say why in writing | 34 C.F.R. § 300.503 | https://www.law.cornell.edu/cfr/text/34/300.503
law: A second opinion, paid by the school | 34 C.F.R. § 300.502 | https://www.law.cornell.edu/cfr/text/34/300.502
law: Plans under Section 504 | 34 C.F.R. § 104.35 | https://www.law.cornell.edu/cfr/text/34/104.35
q: They want to try something else first. Do I have to wait? | No. The school can offer extra help while it tests, but it can't use that to put off testing.
q: What's the difference between an IEP and a 504 plan? | An IEP changes the teaching. A 504 plan removes what's in the way, such as extra time. This letter asks for both to be looked at.
q: What does it cost? | Nothing. Testing, and whatever comes of it, is free.
q: My child's in a private school. Can I still ask? | The public school district where the private school is still has to test for free. Send it there.
with: medical-records-request, child-medical-consent, accommodation-request, public-records-request
---
@ You
me: Your name | Danielle Oyelaran
me_at: Your address, phone and email | 1407 Sycamore Street\nFresno, CA 93702\n(555) 010-0168\nd.oyelaran@mail.example | lines
date: Date | 2027-01-29 | date
@ The school
to: Principal or director of special education | Carol Whitfield, Principal\nMarigold Elementary School\n2200 East Platte Avenue\nFresno, CA 93702 | lines
their: What to call them | Ms. Whitfield
@ Your child
child: Child's full name | Tobi Oyelaran
first: What you call your child | Tobi
born: Date of birth | 2018-06-11 | date
grade: Grade and teacher | third grade, Mr. Alvarez
see: What you see: reading, writing, attention, behavior | Tobi reads at a first-grade level, and guesses at words\nHomework that should take 20 minutes takes two hours, often with tears\nHe says he has stomach aches on school mornings | lines
tried: What's been tried, and how it went | Small reading groups twice a week since September, with no change in his scores. | long
known: Any diagnosis, or "none yet" | His doctor thinks that it may be dyslexia, and has asked for testing. | long
home: Languages spoken at home | English and Yoruba
---
{me}
{me_at}
{date}
**By email and by hand**
{to}
**Request to evaluate {child} for special education**
{their},
I'm the parent of {child}, born {born}, in {grade}. **I'm asking the school district to evaluate {first} for special education, in every area where a disability may be a problem.** I'm also asking you to look at whether {first} needs a plan under Section 504.
> The words "I'm asking you to evaluate" start the clock. A chat at the school gate doesn't. Keep proof of the day it arrived.
### What I see
- {see}
### What's been tried
{tried}
### What we know
{known} We speak {home} at home.
> Bring two or three pieces of schoolwork. A page of spelling says more than a paragraph about it.
### What happens next
a) Please send me the testing plan and the consent form, within the time that the law sets.
b) If you decide not to evaluate, please send me a written notice that says why, what you looked at, and what I can do about it.
c) Please send me a copy of my rights as a parent.
d) Please send me the reports a few days before we meet, so I can read them, and let me see {first}'s whole school record. The law gives you 45 days at most for that.
This letter isn't my consent to start special education. I'd like to decide that with you, once we know more.
Thank you. I want to work with you on this.
Sincerely,
+sign parent | {me}
`;
