export default String.raw`
slug: jury-duty-letter
title: *Jury duty* letter
name: Jury duty postponement letter
also: jury duty excuse letter, letter to postpone jury duty, jury duty hardship letter, employer letter for jury duty, request to be excused from jury duty, medical excuse jury duty
use: Asks the court to move your jury duty to another date, or to excuse you, for a good reason.
kind: letter
area: litigation
when: You've been called, and the date is impossible or serving would be a real hardship.
not: You'd just rather not. Go: most people are done in a day, and it's how the system works.
sign: You. For an employer's letter, someone who runs the business.
state: Most courts | let you move the date once, often online, for almost any reason.
state: Florida | excuses anyone 70 or older who asks, and expectant mothers.
state: Your job | federal law protects it while you serve in federal court, and nearly every state does the same for its own courts.
law: Being excused in federal court | 28 U.S.C. § 1866 | https://www.law.cornell.edu/uscode/text/28/1866
law: Your job is safe while you serve | 28 U.S.C. § 1875 | https://www.law.cornell.edu/uscode/text/28/1875
law: Who's excused in Florida | Fla. Stat. § 40.013 | https://m.flsenate.gov/Statutes/40.013
q: Can I just ignore it? | No. You can be fined, and in the end a judge can send someone to bring you in.
q: Does my boss have to pay me? | In most states no. A few require it for the first days. The court pays a little: $50 a day in federal court.
q: Which reasons work? | Surgery, caring for someone who can't be left, a ticket bought before the summons, exams, or a business that closes without you. "I'm busy at work" rarely does.
with: family-leave-request, medical-records-request, authorization-letter, resignation-letter
---
@ You
me: Your name and address | Annika Dahl\n51 Orchard Hill Road\nMadison, WI 53705 | lines
signer: Who signs | Annika Dahl
phone: Phone and email | (555) 010-0129, annika.dahl@mail.example
date: Date | 2027-09-07 | date
@ The court
to: Court and address, from the summons | Clerk of Circuit Court, Jury Office\nDane County Courthouse\n215 South Hamilton Street\nMadison, WI 53703 | lines
number: Juror or group number | juror 118420, group 7
called: Date you're called for | 2027-10-04 | date
@ What you're asking
ask? What do you want? | *later: A later date | out: To be excused
free: Dates that work for you | any week from November 8 to December 17, 2027 | long
reason: Your reason | I'm the only teacher for the advanced chemistry class, and state exams are that week. | long
proof: What you're attaching | a letter from my principal, and the exam schedule | long
---
{me}
{phone}
{date}
{to}
**Jury service on {called}: {number}**
To the jury clerk:
I've been called for jury service on {called}.
[ask=later] **I'm asking for a later date.** {reason}
[ask=later] I can serve {free}, and I'm looking forward to it.
[ask=out] **I'm asking to be excused.** {reason}
[ask=out] A later date wouldn't help, but if you can't excuse me, I could try {free}.
> {ask=later:Offer dates. A clerk can say yes to that in ten seconds.}{ask=out:Say why it's a hardship for someone, not only for you: the child, the patient, the business with one employee.}
I'm attaching {proof}.
Unless I hear that you've agreed, I'll come on the day I was called.
> Mean that last line. Until the court says yes, you still have to go. Call the number on the summons the evening before.
Thank you.
Sincerely,
+sign me | {signer}
`;
