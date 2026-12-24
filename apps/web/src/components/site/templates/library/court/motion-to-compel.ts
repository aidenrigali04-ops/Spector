export default String.raw`
slug: motion-to-compel
title: Motion to *compel* answers
name: Motion to compel
also: motion to compel discovery, rule 37 motion, motion to compel production of documents, motion to compel interrogatory answers
use: Asks the judge to order the other side to answer, after you've tried to work it out and couldn't.
kind: court
area: litigation
when: They've missed the deadline or hidden behind objections, and talking hasn't helped.
not: You haven't talked yet. Send the [discovery-letter] and get on the phone.
sign: Your lawyer, or you if you have none. File it well before discovery closes.
state: Many judges | want a phone call or a two-page letter first, and decide most of these on the spot. Read their rules.
law: The order, the talk you must have first, and who pays | Fed. R. Civ. P. 37(a) | https://www.law.cornell.edu/rules/frcp/rule_37
law: What you're entitled to | Fed. R. Civ. P. 26(b)(1) | https://www.law.cornell.edu/rules/frcp/rule_26
q: Who pays for the motion? | Whoever loses, usually. If you win, the other side or its lawyer pays your fees unless its position made sense. If you lose, it can be you.
q: What makes it work? | A list with three columns: what we asked, what they said, why that's wrong. A judge can rule down the page.
with: discovery-letter, document-requests, interrogatories, proposed-order
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The motion
who? Who's asking | *p: The plaintiff | d: The defendant
what: What you asked for, and when | requests 2, 4 and 5 of its first set of document requests, served on March 15, 2027 | long
got: What they did | answered on April 30 with the same objections to every request, and produced 212 pages with no video and no text messages | long
tried: How you tried to settle it, with dates | a letter on May 6, a 40-minute call on May 11, and emails on May 13 and 17, 2027 | long
r1: First request in dispute | Request 2: freezer temperature logs for all of 2026
r1_said: What they said about it | "Overbroad and unduly burdensome." They produced one day.
r1_why: Why you should get it | The whole question is whether they knew the freezer was failing. The log is one file, and it takes a minute to export. | long
r2: Second request in dispute | Request 5: text messages of the night crew
r2_said: What they said about that one | "Not in the defendant's possession, custody or control."
r2_why: Why you should get that one | The crew used a group chat to run the shift, and their supervisor testified that the company set it up. | long
days: Days to comply, once ordered | 7 | number
@ Who signs
client: Who they're signing for | the plaintiff
---
+caption Motion to compel
{who=p:{plaintiff}, the plaintiff,}{who=d:{defendant}, the defendant,} asks the court for an order under Rule 37(a) of the Federal Rules of Civil Procedure that the other side answer {what}.
### We tried to settle this first
Under Rule 37(a)(1), we certify that we've talked with the other side in good faith and tried to get this without the court: {tried}. It narrowed the dispute, but it didn't end it.
> This isn't a formality. Without it, most judges won't read the next page.
### What happened
We sent our requests. The other side {got}.
### What's in dispute
|| What we asked for | What they said | Why it should be ordered
| {r1} | {r1_said} | {r1_why}
| {r2} | {r2_said} | {r2_why}
### The rule
A party may get anything not privileged that matters to a claim or defense and is in proportion to the case. Rule 26(b)(1). An objection has to say what's wrong, and whether anything is being held back because of it. Rule 34(b)(2)(B) and (C). An evasive or incomplete answer counts as no answer. Rule 37(a)(4).
> Say what makes it proportionate: the money at stake, who has the information, and how little work it would be.
### What we ask for
An order that the other side:
- produce everything in the table above within {days} days
- say in writing that its search is complete, and how it was done
- pay the reasonable cost of this motion, lawyers' fees included, under Rule 37(a)(5)(A)
A proposed order is attached.
Dated: ______________
+counsel
+served
`;
