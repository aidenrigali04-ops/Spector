export default String.raw`
slug: notice-of-removal
title: Notice of *removal* to federal court
name: Notice of removal to federal court
also: removal to federal court, removal petition, 28 USC 1446 notice, diversity removal, federal question removal
use: Moves a case from state court to federal court, within 30 days of being served.
kind: court
area: litigation
when: You've been sued in state court over a federal law, or by someone from another state for more than $75,000.
not: You were sued in your own home state and the only ground is that the parties come from different states. The law doesn't allow it.
sign: The defendant's lawyer, or the defendant. Every defendant who's been served has to agree.
state: Every state court | stops working on the case once it gets its copy. File that copy the same day.
law: Which cases can move | 28 U.S.C. § 1441 | https://www.law.cornell.edu/uscode/text/28/1441
law: How, and the 30 days | 28 U.S.C. § 1446 | https://www.law.cornell.edu/uscode/text/28/1446
law: Different states, and more than $75,000 | 28 U.S.C. § 1332 | https://www.law.cornell.edu/uscode/text/28/1332
law: When the answer is due afterwards | Fed. R. Civ. P. 81(c) | https://www.law.cornell.edu/rules/frcp/rule_81
q: When do the 30 days start? | When you're formally served, not when someone emails you a copy. If the case only became removable later, they start with the paper that shows it.
q: When is my answer due? | Often within seven days after you file this. Look at Rule 81(c), and don't wait for a new summons.
q: Can they send it back? | Yes. They have 30 days to complain about a mistake in how it was done, and no limit if the federal court had no power over the case.
with: answer, motion-to-dismiss, corporate-disclosure-statement, notice-of-appearance
---
@ The federal court
court: Federal court | United States District Court, Western District of Texas
case_no: Case number, or "to be given" | to be given by the clerk
plaintiff: Plaintiff | Marisol Vega
defendant: Defendant | Brightline Retail, Inc.
@ The state case
state_court: State court | the 200th District Court of Travis County, Texas
state_no: State case number | D-1-GN-27-001822
filed: Date it was filed there | 2027-02-08 | date
served: Date the defendant was served | 2027-02-19 | date
about: What it's about | a fall in the defendant's Austin store on October 3, 2026 | long
@ Why it belongs in federal court
ground? Ground | *states: Different states, and more than $75,000 | law: A federal law
p_from: Plaintiff's home state | Texas
d_from: Defendant's home states | Delaware, where it was incorporated, and Ohio, where it has its main office
worth: Why it's worth more than $75,000 | the petition asks for between $250,000 and $1,000,000 | long
statute: Federal law the claim is under | the Americans with Disabilities Act, 42 U.S.C. § 12182
others: Other defendants | no other defendant has been served | long
@ Who signs
client: Who they're signing for | the defendant
served_to: Who it's served on | Lena Fuentes, Fuentes Law, PLLC, for the plaintiff
---
+caption Notice of removal
{defendant} removes this case from {state_court} (case number {state_no}) to this court under 28 U.S.C. §§ 1441 and 1446.
1) **The state case.** {plaintiff} filed it on {filed}. It's about {about}.
2) **In time.** The defendant was served on {served}, so this is filed within 30 days.{ground=states: It's also filed within a year of the start of the case.}
[ground=states] 3) **Different states.** The plaintiff is a citizen of {p_from}. The defendant is a citizen of {d_from}. No plaintiff shares a state with any defendant, and no defendant is a citizen of the state where the case was filed. That was so when the case was filed, and is so today.
[ground=states] 4) **More than $75,000.** Without interest and costs, more than $75,000 is at stake: {worth}. The court has power under 28 U.S.C. § 1332(a).
[ground=law] 3) **A federal claim.** The complaint asks for relief under {statute}. The court has power over that claim under 28 U.S.C. § 1331, and over the related state claims under 28 U.S.C. § 1367(a).
> {ground=states:A company is a citizen of two places: where it was incorporated and where it's run from. An LLC is a citizen of every state its members come from, so trace each one.}{ground=law:The federal claim has to be in the plaintiff's own complaint. A federal defense isn't enough.}
5) **Everyone agrees.** {^others}.
6) **The right district.** This court covers the place where the state case was filed.
7) **Papers attached.** Attached are copies of every summons, complaint and order the defendant was served with.
8) **Notice.** The defendant is giving written notice to the plaintiff, and filing a copy with the clerk of the state court, right after filing this.
The defendant gives up no defense by removing the case, including that the court has no power over it, or that it wasn't properly served.
> Many districts want a civil cover sheet, a list of lawyers and the state docket too. Check the local rules before you upload.
Dated: ______________
+counsel
+served
`;
