export default String.raw`
slug: notice-of-appeal
title: Notice of *appeal*
name: Notice of appeal (federal civil case)
also: appeal a judgment, civil appeal notice, file an appeal, notice of appeal federal court, FRAP 3 notice
use: Starts an appeal from a federal trial court, by the deadline nobody can extend for long.
kind: court
area: litigation
when: The judge has entered a final judgment, and you want a higher court to look at it.
not: The case isn't over. Most orders along the way can't be appealed yet.
not: You're in state court. Each state has its own form and deadline.
sign: Your lawyer, or you if you have none. File it with the **trial** court, not the court of appeals.
state: Everyone, in a federal civil case | has 30 days from the judgment, or 60 when the United States is a party.
state: Some motions | such as one for a new trial, filed within 28 days of the judgment, restart the clock when they're decided.
law: What it must say | Fed. R. App. P. 3 | https://www.law.cornell.edu/rules/frap/rule_3
law: The fee: $665 and $5 more | Court of Appeals Miscellaneous Fee Schedule | https://www.uscourts.gov/court-programs/fees/court-appeals-miscellaneous-fee-schedule
law: The deadline | Fed. R. App. P. 4(a) | https://www.law.cornell.edu/rules/frap/rule_4
q: What if I'm a day late? | You can ask the trial judge for more time within the next 30 days, with a good reason. After that it's nearly always over.
q: Do I say what the judge got wrong? | Not here. That comes in your brief, some weeks later.
q: Does it stop the judgment? | No. The winner can start collecting 30 days after it's entered, unless you post a bond or the judge orders a stay.
with: motion-for-summary-judgment, set-aside-default, motion-for-extension, offer-of-judgment
---
@ The case
court: Trial court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The appeal
who: Everyone who's appealing, by name | Coldstream Logistics, LLC, the defendant
to: Court of appeals | United States Court of Appeals for the Second Circuit
what? What you're appealing | *final: The final judgment | order: An order that can be appealed now
on: Date it was entered | 2028-06-14 | date
name: What the order did, if it's an order | the order refusing to send the case to arbitration
@ Who signs
client: Who they're signing for | the defendant
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Notice of appeal
**{who}** appeals to the {to} from the {what=final:final judgment}{what=order:order} entered in this case on {on}{what=order:, {name}}.
[what=final] The appeal covers every order that led to that judgment.
> Three things are all it needs: who's appealing, what from, and to which court. Leave out a name and that person may have no appeal.
Dated: ______________
+counsel
> The filing fee is $670 since December 2026. Bring it, or ask to go ahead without paying, on the same day. Then order the transcript: that has a deadline too, 14 days.
+served
`;
