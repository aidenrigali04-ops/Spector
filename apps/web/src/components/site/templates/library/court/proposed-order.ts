export default String.raw`
slug: proposed-order
title: *Proposed* order
name: Proposed order
also: proposed order template, order granting motion, blank court order, order for judge to sign, draft order
use: Gives the judge a ready page to sign when they agree with your motion.
kind: court
area: litigation
when: You're filing a motion, and your court wants an order with it, as most do.
not: You're only telling the court something. A notice doesn't need an order.
sign: Only the judge. Your name goes at the bottom as the person who prepared it, if your court asks.
state: Many judges | want it by email as a Word file, so they can change it. Leave plenty of room for that.
law: What a motion has to ask for | Fed. R. Civ. P. 7(b) | https://www.law.cornell.edu/rules/frcp/rule_7
law: Orders that stop someone from doing something need more detail | Fed. R. Civ. P. 65(d) | https://www.law.cornell.edu/rules/frcp/rule_65
q: Should it explain why? | Usually not. Say what's ordered, who has to do it and by when. Some state courts do want findings in it.
q: Can I add something I didn't ask for in the motion? | No. Judges remember who tried.
with: motion-for-extension, motion-to-compel, motion-to-dismiss, protective-order
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The order
motion: The motion, whose it is, and when it was filed | the plaintiff's motion to compel, filed on May 24, 2027
view? Did the other side object? | yes: Yes | *no: No | agreed: Both sides agree
orders: What's ordered | The motion is granted.\nBy June 11, 2027, the defendant must produce the documents asked for in requests 2, 4 and 5 of the plaintiff's first set of document requests.\nBy the same date, the defendant must state in writing how it searched for them.\nThe plaintiff may file a statement of its reasonable costs by June 25, 2027. | lines
by: Prepared by | Amelia Ortiz, Ortiz and Vance LLP
---
+caption [Proposed] order
This matter came before the court on {motion}. {view=yes:The other side objected.}{view=no:The other side didn't object.}{view=agreed:Both sides agree.} Having considered it, and for good cause, the court orders:
1) {orders}
> Dates, not "within 14 days". A date can't be miscounted.
**So ordered.**
Signed on ______________, 20____, at ____________________________.
+sign judge | United States District Judge or Magistrate Judge
Prepared by: {by}
`;
