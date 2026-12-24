export default String.raw`
slug: motion-for-extension
title: Motion for *more time*
name: Motion for extension of time
also: motion for enlargement of time, extension to answer complaint, unopposed motion for extension, rule 6(b) motion, consent motion
use: Asks the judge to move a deadline, with a good reason and a word about whether the other side minds.
kind: court
area: litigation
when: You can't meet a deadline, and you know it before it passes.
not: The other side agrees and your court's rules let the two of you set the date. A short stipulation is enough.
sign: Your lawyer, or you if you have none. File it **before** the deadline, with a proposed order.
state: Some deadlines | can't be moved at all, such as the time to ask for a new trial. Look at Rule 6(b)(2).
state: Many judges | want to know the old date, how many times you've asked, and whether the other side agrees. It's all here.
law: Good cause before the deadline, excusable neglect after | Fed. R. Civ. P. 6(b) | https://www.law.cornell.edu/rules/frcp/rule_6
law: What counts as excusable | Pioneer Investment Services Co. v. Brunswick Associates, 507 U.S. 380 (1993) | https://www.law.cornell.edu/supremecourt/text/507/380
q: Should I call the other lawyer first? | Always. Most say yes, because next month it'll be their turn. A judge will grant an agreed motion the same day.
q: Does filing it stop the clock? | No. Until the judge signs, the old deadline stands. Keep working.
with: proposed-order, answer, motion-to-dismiss
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The request
who? Who's asking | p: The plaintiff | *d: The defendant
what: What's due | the defendant's answer to the complaint
old: Due now | 2027-02-26 | date
new: Date you're asking for | 2027-03-26 | date
passed? Has the deadline passed? | *no: No | yes: Yes
why: Why you need it | the defendant hired its lawyers four days ago, and its freezer records are held by an outside company that needs two weeks to produce them | long
before: Earlier requests | none
view? What the other side says | *yes: They agree | no: They don't agree | none: They haven't answered
said: Reason they gave, or how you tried to reach them | they asked for a date in early March | long
other: Effect on other dates | none. No conference has been scheduled. | long
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption {view=yes:Unopposed motion}{view!=yes:Motion} for more time
{who=p:{plaintiff}, the plaintiff,}{who=d:{defendant}, the defendant,} asks the court to move the deadline for {what} from **{old}** to **{new}**, under Rule 6(b)(1){passed=no:(A)}{passed=yes:(B)} of the Federal Rules of Civil Procedure.
1) **Why.** {^why}.
> Give the real reason, with a date in it. "The press of other business" is the reason judges have heard most.
[passed=no] 2) **Good cause.** This is filed before the deadline, for a good reason, and not to delay the case.
[passed=yes] 2) **Excusable neglect.** The deadline passed on {old}. The court looks at the harm to the other side, how long the delay is and what it does to the case, the reason for it and whether it could have been avoided, and good faith. __Pioneer Investment Services Co. v. Brunswick Associates Ltd. Partnership__, 507 U.S. 380, 395 (1993). Nobody is harmed here, the delay is short, and this was filed as soon as the mistake was found.
3) **Earlier requests:** {before}.
4) **The other side.** {view=yes:We asked its lawyer, who agrees.}{view=no:We asked its lawyer, who doesn't agree: {said}.}{view=none:We tried to reach its lawyer and haven't had an answer: {said}.}
5) **Other dates.** Effect on the rest of the schedule: {other}
A proposed order is attached.
Dated: ______________
+counsel
+served
`;
