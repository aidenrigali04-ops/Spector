export default String.raw`
slug: end-lawyer-letter
title: Letter to end things with *your lawyer*
name: Letter to fire your lawyer
also: terminate attorney letter, fire my attorney letter, letter to discharge lawyer, change lawyers letter, request my file from attorney, end attorney client relationship letter from client
use: Ends it politely, asks for your file and your unused money, and gets every deadline in writing.
kind: letter
area: litigation
when: You've decided to change lawyers, or to go on alone.
not: You're the lawyer. Use the [disengagement-letter].
not: You just haven't heard back in a while. Send a short email first: "Please call me by Friday."
sign: The client. For a company, someone who can speak for it.
state: Every state | lets you fire your lawyer at any time, for any reason or none.
state: Your papers | in most states they're yours, and the lawyer has to hand them over. A few let a lawyer keep some until the bill is paid.
law: What a lawyer owes you at the end | Minn. R. Prof. Conduct 1.16 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
q: Do I still have to pay? | For work already done, yes. If the lawyer was to get a share of what you win, they may still ask for a fair part of it later.
q: I have a case in court. Can I just do this? | You can, but the lawyer stays on it until the judge or a signed form lets them go. **Find the next lawyer first if you can.**
q: Can I get my money back? | What's left of a deposit, yes. If you disagree about the bill, most state bars will help settle it at little or no cost.
with: engagement-letter-hourly, medical-records-request, limited-scope-agreement, demand-for-payment
---
@ You
me: Your name and address | Yolanda Pierce\n2217 Grand Avenue\nDes Moines, IA 50312 | lines
signer: Who signs | Yolanda Pierce
date: Date | 2027-03-29 | date
@ Your lawyer
to: Lawyer, firm and address | Gregory Stamm\nStamm & Oakes, PLLC\n400 Locust Street\nDes Moines, IA 50309 | lines
their: What to call them | Mr. Stamm
matter: The case or matter | Pierce v. Halloran Properties, LACL 150877
@ What happens next
open? Is there a case in court? | *yes: Yes | no: No
next? Who takes over? | *lawyer: A new lawyer | self: Nobody yet
new: New lawyer, firm and email | Adaeze Obi, Obi Law, adaeze@obilaw.example
money? Have you paid money in advance? | *yes: Yes | no: No
by: Send everything by | 2027-04-09 | date
how: How to send the file | by email, with any paper originals ready for me to pick up
---
{me}
{date}
**By email and certified mail**
{to}
**{matter}**
{their},
**I'm ending your work for me on this matter, as of today.** Please don't do any more on it, except what's needed to protect me while it changes hands.
> You don't have to say why. Keep it civil: you'll need their help for two more weeks.
### What I need by {by}
a) **My whole file**, {how}. That includes letters, emails, court papers, evidence, expert reports, notes and drafts.
b) **Every deadline and court date that's coming**, with the date of the last thing filed.
c) A final bill, showing what was done and when.
[money=yes] d) The rest of the money I paid in advance, with an account of how it was used.
[next=lawyer] Please send copies to my new lawyer, {new}, and answer their questions. You have my permission to do that.
[next=self] I don't have a new lawyer yet. Until I tell you otherwise, please send everything to me.
[open=yes] **The case in court.** Please prepare the form that takes you off the case, and send it to me to sign. Until the court accepts it, I count on you to meet any deadline.
> {open=yes:Check the court's website yourself, today, for the next date. Don't rely on anyone's memory.}{open=no:Ask about time limits even if nothing's been filed. A claim can run out while a file sits in a box.}
Please don't talk about this matter with anyone else, now or later. What I've told you is still private.
Please confirm that you have this letter.
Sincerely,
+sign client | {signer}
`;
