export default String.raw`
slug: corporate-disclosure-statement
title: Corporate *disclosure* statement
name: Corporate disclosure statement (Rule 7.1)
also: rule 7.1 statement, FRCP 7.1 disclosure, certificate of interested parties, citizenship disclosure statement
use: Tells the judge who owns a company in the case, so the judge can check for conflicts and for power over it.
kind: court
area: litigation
when: A company is a party in federal court. It goes in with your first filing.
when: The case is there because the parties come from different states. Then everyone files one, people included.
sign: The party's lawyer.
state: Some districts | want more, such as insurers and anyone with money riding on the case. California and Texas federal courts often do.
law: Who files, and what it says | Fed. R. Civ. P. 7.1 | https://www.law.cornell.edu/rules/frcp/rule_7.1
q: Where is an LLC from? | Everywhere its members are. If a member is another LLC, go on up until you reach people and corporations. Get it wrong, and a judgment can be undone years later.
q: What if it changes? | File a new one promptly.
with: notice-of-removal, notice-of-appearance, federal-complaint, answer
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The party
party: Party filing this | Coldstream Logistics, LLC
owned? Parent or public owner of 10% or more? | *none: None | some: There is one
owners: Who they are | Northern Freight Holdings, Inc. owns all of it. Its shares trade publicly, and no public company owns 10% or more of them. | long
states? Is the case here because of different states? | *yes: Yes | no: No
from: Each owner or member, and its home state | Peter Aldous, a citizen of New Jersey\nGrace Aldous, a citizen of New Jersey\nThe Aldous Family Trust, whose trustee, Peter Aldous, is a citizen of New Jersey | lines
@ Who signs
client: Who they're signing for | the defendant
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Corporate disclosure statement
Under Rule 7.1 of the Federal Rules of Civil Procedure, {party} states:
1) **Owners.** {owned=none:It has no parent corporation, and no publicly held corporation owns 10% or more of its stock.}{owned=some:{owners}}
[states=yes] 2) **Citizenship.** For 28 U.S.C. § 1332(a), these are the people and companies whose citizenship counts as its own, on the day the case was filed or removed:
[states=yes] - {from}
It will file a new statement promptly if any of this changes.
> Say "citizen of," not "resident of." Judges send these back for that one word.
Dated: ______________
+counsel
+served
`;
