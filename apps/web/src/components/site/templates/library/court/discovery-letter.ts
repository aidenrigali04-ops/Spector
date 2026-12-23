export default String.raw`
slug: discovery-letter
title: Letter about *missing* answers
name: Discovery deficiency letter
also: meet and confer letter, discovery dispute letter, deficiency letter, good faith letter, rule 37 letter
use: Tells the other lawyer exactly what's missing from their answers, and asks for a call before you go to the judge.
kind: letter
area: litigation
when: They missed the deadline, objected to everything, or sent half of what you asked for.
not: You've already talked, and they said no. Write the [motion-to-compel].
sign: Your lawyer, or you if you have none. Keep the tone you'd want a judge to read, because one may.
state: Federal courts | won't hear a motion until you've tried in good faith to settle it. Many judges want a call, not only letters.
state: Some judges | want a short joint letter instead of a motion. Check their rules.
law: You must try to settle it first | Fed. R. Civ. P. 37(a)(1) | https://www.law.cornell.edu/rules/frcp/rule_37
law: Objections have to be specific | Fed. R. Civ. P. 34(b)(2) | https://www.law.cornell.edu/rules/frcp/rule_34
q: How long should I give them? | A week is fair for most things, less if a deposition is near. Offer times for a call in the letter itself.
with: motion-to-compel, document-requests, interrogatories, privilege-log
---
@ You and them
me: Your name, firm and address | Amelia Ortiz\nOrtiz and Vance LLP\n48 Court Street, Suite 900\nBrooklyn, NY 11201 | lines
sign: Your name | Amelia Ortiz
to: Their lawyer, firm and address | Daniel Cho\nCho Whitfield LLP\n9 Broad Street, 14th Floor\nNew York, NY 10004 | lines
dear: Their name in the greeting | Mr. Cho
date: Date | 2027-05-06 | date
case: The case | Harborline Foods, Inc. v. Coldstream Logistics, LLC, no. 1:27-cv-00412
@ The problem
asked: What you asked for, and when | our first set of document requests, served on March 15, 2027 | long
got: What you got | 212 pages on April 30, with the same paragraph of objections after every request | long
gaps: What's missing | Request 2, temperature logs: you sent July 18 only. We asked for the whole year.\nRequest 4, video: you say it's "unavailable". Please say whether it existed, who recorded over it, and when.\nRequest 5, messages: there isn't one text in the production, although Ms. Mercer testified that the night crew uses a group chat.\nPrivilege log: there isn't one. | lines
@ What's next
by: Please send it by | 2027-05-14 | date
call: Times you can talk | Tuesday, May 11, after 2 p.m., or any time on Wednesday, May 12
---
{me}
{date}
**By email**
{to}
**{case}: your discovery responses**
Dear {dear}:
I'm writing about your responses to {asked}. We received {got}. I'd like to sort this out with you, and not with the court.
> One polite sentence like that is worth more in a later motion than a page of outrage.
### What's missing
- {gaps}
> Go request by request. If this letter becomes an exhibit, the judge should be able to tick off each point.
### Your objections
Rule 34(b)(2) asks for reasons that fit the request, and for a statement of whether anything is being held back. The same paragraph after each request does neither. If something really is too much work, tell me what it would take, and we'll look for a narrower way.
### What I'm asking for
Please send what's missing, or tell me when you will, by **{by}**. In the meantime, let's talk: I'm free on {call}. If you need more time for a good reason, ask me.
If we can't agree, I'll have to ask the court for an order under Rule 37, and for our costs. I'd rather not.
Sincerely,
+sign sender | {sign}
`;
