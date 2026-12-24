export default String.raw`
slug: accommodation-request
title: Ask for a *change* at work
name: Workplace accommodation request
also: reasonable accommodation letter, ADA accommodation request, pregnancy accommodation letter, religious accommodation request, work from home disability letter, letter to HR for accommodation, light duty request
use: Asks an employer for a change that lets you do your job, because of a disability, a pregnancy or your faith.
kind: letter
area: employment
when: You can do the job, but something about how, when or where it's done is getting in the way.
not: You need time off instead. Use the [family-leave-request], or send both.
sign: You. Give it to HR or your manager, and keep the email that shows when.
state: Small employers | the federal laws start at 15 workers. Many states start lower, and some at one.
state: Time limits | if they say no, you usually have 180 days to go to the EEOC, or 300 in most states.
law: Disability: employers must make reasonable changes | 42 U.S.C. § 12112(b)(5) | https://www.law.cornell.edu/uscode/text/42/12112
law: How to ask, and what comes next | EEOC guidance on reasonable accommodation | https://www.eeoc.gov/laws/guidance/enforcement-guidance-reasonable-accommodation-and-undue-hardship-under-ada
law: Pregnancy, birth and recovery | EEOC, Pregnant Workers Fairness Act | https://www.eeoc.gov/wysk/what-you-should-know-about-pregnant-workers-fairness-act
law: Religion | EEOC, religious discrimination at work | https://www.eeoc.gov/laws/guidance/questions-and-answers-religious-discrimination-workplace
law: How long you have to complain | EEOC, time limits | https://www.eeoc.gov/time-limits-filing-charge
q: Do I have to use the words "reasonable accommodation"? | No. Plain English is enough. Putting it in writing just makes it hard to forget.
q: Can they ask for a doctor's note? | For a disability that can't be seen, yes, about that condition and nothing else. They can't ask for your whole medical record.
q: Do they have to give me exactly what I asked for? | No. They have to give you something that works, unless it would cause real hardship. That's why it helps to suggest two or three options.
with: family-leave-request, personnel-file-request, assistance-animal-request, resignation-letter
---
@ You
me: Your name and job | Hannah Weiss\nClaims analyst, second floor | lines
signer: Who signs | Hannah Weiss
date: Date | 2027-03-22 | date
@ Who gets it
to: Name and title | Omar Castellanos\nHuman Resources, Tidewater Mutual | lines
dear: Name in the greeting | Mr. Castellanos
@ Why
reason? Why do you need the change? | *health: A disability or a health condition | pregnant: Pregnancy, birth or recovery | faith: My religion
hard: What's getting in the way | Migraines, set off by the overhead lights and the noise of the open floor, stop me from reading a screen for two or three afternoons a week. | long | Say what's hard, not your whole history
faith_need: What your faith asks of you | keep the Sabbath, from sundown on Friday to sundown on Saturday, without working | long
@ What would help
list: Changes that would work, best first | Work from home on two days a week.\nMove my desk to the quiet room by the window, with the overhead light off.\nA screen filter and noise-canceling headphones. | lines
long? For how long? | *open: For now, with no end date | until: Until a date | try: As a trial
until_on: Until | 2027-09-30 | date
@ Proof
note? Are you enclosing a note? | *yes: Yes | no: No, but I can get one
from: Who wrote it | Dr. Ruth Adeyemi
@ What happens next
meet: Talk about it by | 2027-04-02 | date
---
{me}
{date}
**By email**
{to}
**Request for a change at work**
Dear {dear}:
[reason=health] I have a health condition that makes part of my job harder than it needs to be. I'm asking for a reasonable accommodation under the Americans with Disabilities Act and our state's law.
[reason=pregnant] I'm asking for a reasonable accommodation under the Pregnant Workers Fairness Act and our state's law.
[reason=faith] I'm asking for a change because of my religion, under Title VII of the Civil Rights Act and our state's law.
### What's getting in the way
[reason=health,pregnant] {hard}
[reason=faith] My faith asks me to {faith_need}. Part of my schedule makes that impossible.
I like this job and I do it well. With a change, I can do all of its main duties.
> You don't have to name a diagnosis here. Say what you can't do, when, and what would fix it.
### What would help
Any of these would work, and I've put the best one first:
1) {list}
I'm open to other ideas too, if they'd solve the same problem.
[long=open] I expect to need this for the time being. We can look at it again whenever you like.
[long=until] I expect to need this until {until_on}.
[long=try] I'd be glad to try it for a month, and then talk about how it went.
### Proof
[reason=health,pregnant][note=yes] I'm enclosing a note from {from}.
[reason=health,pregnant][note=no] If you need a note, tell me what it has to say, and I'll get one.
[reason=faith] If you have questions about what I believe or practice, please ask me.
Please keep this request{reason=health,pregnant:, and anything medical,} confidential, and share it only with people who need it to make the change.
### Next step
Could we talk by **{meet}**? If something here is hard for you, I'd like to hear why, and find another way together. Please put the decision in writing.
> The law calls this a conversation, and expects both sides to take part. Answer their emails quickly, and keep every one.
Thank you,
+sign me | {signer}
[reason=health,pregnant][note=yes] Enclosed: note from {from}
`;
