export default String.raw`
slug: disengagement-letter
title: Letter to *stop* representing a client
name: Disengagement letter
also: withdrawal letter to client, termination of representation letter, attorney withdrawal letter, end attorney client relationship
use: Ends your work before it's finished, says exactly what's due next, and hands back the file.
kind: letter
area: business
when: The client has let you go, or you have to leave: no payment, no answers, no trust, or a conflict.
not: The work is finished. Send the [closing-letter].
sign: The lawyer in charge. Send it by a way that proves it arrived.
state: In court | you usually need the judge's permission, and you're still the lawyer until you have it.
state: Holding the file until you're paid | some states allow it in narrow cases and many don't. Don't do it if it would hurt the client.
law: When you must leave, when you may, and what you owe on the way out | Minn. R. Prof. Conduct 1.16 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
q: How much should I say about why? | To the client, the truth in one sentence. To the court, as little as it needs. "Professional considerations" is what judges are used to hearing.
q: What gets lawyers in trouble here? | Leaving a deadline unsaid. List every date that you know of, even the ones you think they know.
with: closing-letter, engagement-letter-hourly, declination-letter, retainer-replenishment-letter
---
@ You and the client
firm: Firm, address and phone | Holloway Ferris, PLLC\n12 Court Square\nMontpelier, VT 05602\n(555) 010-0143 | lines
lawyer: Your name | Joan Ferris
to: Client's name and address | Gordon Pratt\n9 Barre Street\nMontpelier, VT 05602 | lines
dear: Name in the greeting | Mr. Pratt
date: Date | 2027-08-16 | date
@ Leaving
matter: Matter | Pratt v. Champlain Marine, Washington Superior Court, no. 27-CV-0338
why? Why | you: They ended it | *talk: They don't answer | pay: Unpaid bills | other: Another reason
other: Another reason, in one sentence | We see the case so differently that I can't represent you well.
last: Last day of your work | 2027-08-30 | date
court? Do you need a judge's permission? | no: No | *yes: Yes
@ What they must know
dates: Every date coming up | September 7, 2027: your answers to their written questions are due.\nSeptember 21, 2027, at 10 a.m.: a hearing at the courthouse on State Street. | lines
where: Where things stand | They've made no offer. We've sent our document requests, and their answers are due on August 27. | long
@ The file and the money
file? The file | *sent: Enclosed | pick: Ready to be picked up
money? Money | *back: You're returning what's left | owes: They owe a balance | even: Nobody owes anything
sum: Amount | 415 | money
---
{firm}
{date}
**By certified mail and email**
{to}
**{matter}: we're ending our work as your lawyers**
Dear {dear}:
{why=you:You've told us that you'd like us to stop, and we will.}{why=talk:We've written and called several times since June and haven't heard from you. We can't represent you without your help.}{why=pay:Our bills have gone unpaid, and we've written to you about them more than once. We can't go on.}{why=other:{other}} **Our work for you ends on {last}.** {court=yes:Because there's a court case, the judge has to agree. We're asking for that now, and you'll get a copy. You can object. Until the judge says yes, we'll protect your interests, and nothing more.}{court=no:After that day, we won't be doing anything more on this.}
> Give a real last day, two weeks or more away, and longer if a hearing is close.
### Dates that you can't miss
- {dates}
**These are now yours to meet.** There may be others that we don't know of. If you miss one, you could lose the case.
### Where things stand
{where}
### Find another lawyer now
Don't wait for {last}. The state bar's referral service can give you names. We'll talk with your new lawyer, and send over whatever they need.
### Your file
{file=sent:Your file is enclosed. We've kept a copy.}{file=pick:Your file is ready at our front desk, on weekdays from 9 to 5. If we don't hear from you in 10 days, we'll send it to this address.} We'll keep our copy for seven years, and then destroy it.
### Money
{money=back:We're returning {sum}, everything that's left in our client trust account. A final bill is enclosed.}{money=owes:You owe {sum}, as the final bill enclosed shows. That isn't a condition for getting your file.}{money=even:Nothing is owed on either side. A final statement is enclosed.}
What you've told us stays confidential. We wish you well with this.
Sincerely,
+sign lawyer | {lawyer}
`;
