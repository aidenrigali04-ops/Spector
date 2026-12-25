export default String.raw`
slug: written-warning
title: *Written* warning
name: Written warning
also: employee warning notice, disciplinary letter, employee write-up form, corrective action form, first written warning
use: Tells an employee what went wrong, what has to change, and what happens if it doesn't.
kind: letter
area: employment
when: You've already talked about a problem and it's happened again.
not: The problem is the quality of the work over time. Use the [performance-improvement-plan].
not: You've decided to end the job. Use the [termination-notice].
sign: The manager signs. The employee signs to show they've received it, which isn't the same as agreeing.
law: No punishment for reporting discrimination or harassment | 42 U.S.C. § 2000e-3(a) | https://www.law.cornell.edu/uscode/text/42/2000e-3
law: Time off that can't be counted against someone | 29 C.F.R. § 825.220 | https://www.law.cornell.edu/cfr/text/29/825.220
q: What if they refuse to sign? | Write "declined to sign" with the date, have a second person initial it, and give them a copy. The warning counts anyway.
q: Can I warn someone for being out sick? | Careful. Time off protected by family leave, disability or state sick leave laws can't be counted. If health might be the reason, ask before you write.
with: performance-improvement-plan, termination-notice, anti-harassment-policy
---
@ Who
company: Company | Three Crows Bakery, Inc.
employee: Employee | Rafael Costa
title: Their job | Shift baker
manager: Manager | Ines Cordero, general manager
date: Date | 2027-04-06 | date
@ What happened
what: What happened, with dates | On March 29, April 1 and April 5 you started your shift between 35 and 50 minutes late without calling. On April 5 the first bake wasn't ready when we opened. | long
before: Earlier talks about it | We spoke about lateness on February 18 and March 11. | long
rule: The rule or expectation | Shifts start on time. If you'll be late, call the bakery at least an hour before. | long
@ What has to change
change: What you need to see | Be ready to work at 4:00 a.m. on every scheduled day, and call by 3:00 a.m. if something stops you | long
help: What you'll do to help | We can move you to the 6:00 a.m. shift from April 19 if that would work better for you. | long
review: Date you'll meet again | 2027-05-06 | date
next: What happens if it doesn't change | a final warning, or the end of your job
---
{company}
{date}
{employee}, {title}
**Written warning**
Dear {employee},
This letter is a written warning. I'd rather sort this out than lose you, so please read it carefully.
**What happened.** {what}
> Dates, times and effects. "Always late" can be argued with. "April 5, 45 minutes" can't.
**What we've said before.** {before}
**What we expect.** {rule}
**What has to change.** {change}, starting today.
**How we'll help.** {help}
> Offer something. It's fair, it often works, and it shows later that you tried.
**What's next.** We'll meet on {review} to look at how it's gone. If this happens again, it may lead to {next}.
If there's something behind this that we should know about, such as your health, a family situation or a problem at work, please tell me. If you see it differently, you can write your own account below or in a letter, and we'll keep it with this one.
Sincerely,
+sign manager | {manager}
**For the employee.** I've received this letter and had the chance to talk about it. Signing doesn't mean I agree with it.
My comments: ____________________________________________________________
+sign employee | {employee}
`;
