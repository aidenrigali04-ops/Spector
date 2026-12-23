export default String.raw`
slug: workplace-complaint
title: Workplace *complaint* to HR
name: Workplace complaint letter
also: harassment complaint letter, discrimination complaint letter, HR complaint letter, hostile work environment complaint, retaliation complaint letter, formal grievance letter, complaint about coworker or boss
use: Puts harassment, unfair treatment or danger at work in writing, with dates, and asks your employer to act.
kind: letter
area: employment
when: Something at work is wrong, and talking about it hasn't fixed it, or you're not safe doing that.
not: It's about unpaid wages. Use the [wage-demand].
not: You need a change at work because of your health or your faith. Use the [accommodation-request].
sign: You. Send it to HR or to someone above the person it's about, and keep a copy at home.
state: Most states | you have 300 days from what happened to file a charge with the EEOC. In a few, it's 180.
state: California and New York | give you three years to go to the state's own agency.
state: Complaining inside the company | **doesn't stop those clocks.**
law: You can't be punished for complaining | 42 U.S.C. § 2000e-3 | https://www.law.cornell.edu/uscode/text/42/2000e-3
law: How long you have | EEOC, Time limits for filing a charge | https://www.eeoc.gov/time-limits-filing-charge
law: Reporting danger at work | 29 U.S.C. § 660(c) | https://www.law.cornell.edu/uscode/text/29/660
q: Will HR keep it secret? | They'll share it with as few people as they can, but they usually have to talk to the person. Ask who will know.
q: Does it count if I just say my boss is mean? | Unfairness alone usually isn't against the law. It is when it's about race, color, religion, sex, pregnancy, national origin, age over 40 or disability, or because you spoke up.
q: Can I record it on my phone? | In many states yes, if you're part of the conversation. In about a dozen, including California and Florida, everyone has to agree.
with: personnel-file-request, wage-demand, accommodation-request, resignation-letter
---
@ You
me: Your name | Lucia Ferrante
job: Your job and department | Account manager, Regional Sales
date: Date | 2027-05-17 | date
@ Who it's for
to: Who gets it, with their title | Howard Lin, Director of Human Resources\nCalder Medical Supply, Inc. | lines
their: What to call them | Mr. Lin
@ The complaint
about: Who it's about, with their title | Dennis Crowe, Regional Sales Manager
kind? What kind of problem? | *harass: Harassment | treat: Being treated differently | payback: Being punished for speaking up | danger: Danger at work
link: Why you think it's happening | because I'm a woman, and since I told him I was pregnant | long
facts: What happened: date, place, words, who saw | March 3, 2027, sales meeting: he said I'd "be useless by June." Six people heard it, including Ana Cole.\nApril 12: he moved my two largest accounts to Paul Webb, and gave no reason.\nMay 6: he asked in front of the team whether I was "even coming back." | lines
hurt: What it's done to you or your work | My commission is down by about $1,100 a month, and I dread meetings. | long
said: Whom you've told, and what they did | I told my director, Jean Marsh, on April 14. She said she'd look into it, and I've heard nothing. | long
@ What you want
want: What would put it right | My two accounts back\nA different person to report to while you look into this\nAn end to the remarks | lines
by: Answer by | 2027-05-24 | date
---
{me}
{job}
{date}
{to}
**Formal complaint {kind=harass:about harassment}{kind=treat:about discrimination}{kind=payback:about retaliation}{kind=danger:about danger at work}**
{their},
This is a formal complaint about {about}.
[kind=harass] **I'm being harassed at work, and I believe it's {link}.** I've not welcomed any of it.
[kind=treat] **I'm being treated worse than others, and I believe it's {link}.**
[kind=payback] **I'm being punished, and I believe it's {link}.**
[kind=danger] **There's a danger at work that hasn't been fixed.** {^link}.
> Say the reason in plain words: "because I'm pregnant", "because of my accent". Without it, the law may see only a rude boss.
### What happened
- {facts}
> Facts only, in order. Put his words in quotation marks if you remember them, and "something like" if you don't.
### What it's done
{hurt}
### Whom I've told
{said}
### What I'm asking for
- {want}
Please also:
a) look into this fairly, using someone who doesn't report to {about}
b) keep all emails, messages, schedules and video that have to do with it
c) tell me who will handle it, and when, by **{by}**
d) make sure that nobody punishes me, or anyone who speaks up for me
I have messages and notes that I can show you. I'd like to keep doing my job.
> Send it from your own email too, or keep a printed copy at home. If you lose your job, you lose your work inbox the same minute.
Sincerely,
+sign me | {me}
`;
