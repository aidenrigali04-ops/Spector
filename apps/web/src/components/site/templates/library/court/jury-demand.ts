export default String.raw`
slug: jury-demand
title: Demand for a *jury*
name: Jury demand
also: demand for jury trial, jury trial request, rule 38 demand, how to ask for a jury
use: Asks for a jury before the right to one is lost.
kind: court
area: litigation
when: You left it out of your complaint or answer, and it's still within 14 days of the last pleading.
not: The time has passed. You can still ask by motion, but the judge can say no.
sign: Your lawyer, or you if you have none. Serve it on everyone, then file it.
state: State courts | have their own deadline, and many charge a jury fee that you have to pay on time.
state: Suing the federal government | under the Tort Claims Act, there's no jury.
law: How and when to ask | Fed. R. Civ. P. 38(b) | https://www.law.cornell.edu/rules/frcp/rule_38
law: Asking late | Fed. R. Civ. P. 39(b) | https://www.law.cornell.edu/rules/frcp/rule_39
q: Can I take it back? | Only if everyone in the case agrees. Once one side has asked, the others can rely on it.
q: Does a contract that gives up a jury count? | Often, if both sides signed it knowingly. Check yours before you file.
with: federal-complaint, answer
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The demand
who? Who's asking | *p: The plaintiff | d: The defendant
what? What the jury should decide | *all: Everything it can | some: Only some questions
some: Which questions | whether the defendant broke the contract, and how much the plaintiff lost | long
last: The last pleading, and the day it was served | the defendant's answer, served on March 8, 2027
@ Who signs
client: Who they're signing for | the plaintiff
---
+caption Demand for a jury trial
Under Rule 38(b) of the Federal Rules of Civil Procedure and the Seventh Amendment, {who=p:{plaintiff}, the plaintiff,}{who=d:{defendant}, the defendant,} demands a jury trial on {what=all:every question in this case that a jury can decide}{what=some:these questions: {some}}.
This demand is on time. It's served within 14 days of the last pleading on those questions, which was {last}.
> Count from the last pleading, not from the complaint. If an answer brings a counterclaim, the reply to it is the last one.
Dated: ______________
+counsel
+served
`;
