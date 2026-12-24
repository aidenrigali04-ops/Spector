export default String.raw`
slug: discovery-plan
title: Joint *discovery plan*
name: Joint discovery plan (Rule 26(f) report)
also: rule 26(f) report, 26f report, joint status report, discovery plan, case management plan, joint case management statement, scheduling conference report
use: Tells the judge what both sides agreed about discovery, and where they don't, after the Rule 26(f) talk.
kind: court
area: litigation
when: The court has set a scheduling conference, or an order is due, in a federal case.
not: Your judge has a form. Many do, on the court's website, and it wins over this.
sign: The lawyers for every side. It's due within 14 days after you talk, unless the judge says otherwise.
state: Many districts | add topics of their own, such as mediation, or a trial before a magistrate judge.
law: What the plan has to cover | Fed. R. Civ. P. 26(f) | https://www.law.cornell.edu/rules/frcp/rule_26
law: What the judge puts in the schedule | Fed. R. Civ. P. 16(b) | https://www.law.cornell.edu/rules/frcp/rule_16
law: Taking back something privileged sent by mistake | Fed. R. Evid. 502(d) | https://www.law.cornell.edu/rules/fre/rule_502
q: When do we have to talk? | At least 21 days before the scheduling conference is held, or the scheduling order is due. Nobody can send discovery before that, with a few exceptions.
q: What if we don't agree on something? | Put both views in, a sentence or two each. The judge wants to decide it now, not in six months.
q: What's new about privilege logs? | Since December 2025, the plan has to say when and how each side will list what it holds back. Agree on categories, and nobody has to log 4,000 emails one by one.
with: initial-disclosures, protective-order, privilege-log, document-requests
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
talked: Date the lawyers talked | 2027-04-06 | date
who: Who was there | Amelia Ortiz for the plaintiff, and Daniel Cho for the defendant
about: The case in two sentences | The plaintiff says that a freezer failed and spoiled $310,000 of its fish. The defendant says that the contract limits what it owes. | long
@ Discovery
subjects: What discovery is needed on | The freezer's repair and alarm history\nWhat the plaintiff did to limit its loss\nWhat the contract's limit means\nThe value of the fish | lines
files: Electronic files, and in what form | Emails as PDF with their attachments, spreadsheets as they are, and freezer logs as CSV files. Both sides have stopped automatic deletion. | long
log: How privileged papers are listed | By category, within 30 days after each production. Nothing sent to or by trial counsel after October 1, 2026 has to be listed. | long
limits: Changes to the usual limits, or "none" | none
split? Anything you disagree about? | *yes: Yes | no: No
views: Both views | The plaintiff wants to inspect the freezer in April. The defendant asks to wait until its insurer has finished, in May. | long
@ Dates
d_first: Initial disclosures | 2027-04-20 | date
d_join: Last day to add parties or change pleadings | 2027-06-15 | date
d_facts: Fact discovery ends | 2027-10-29 | date
d_experts: Expert reports | the plaintiff's by November 19, 2027, and the defendant's by December 17, 2027 | long
d_all: Expert discovery ends | 2028-01-28 | date
d_motions: Last day for summary judgment motions | 2028-02-25 | date
trial: Ready for trial, and how long it will take | May 2028, three days, before a jury | long
@ Settling
settle: Talks about settling | They've traded one offer each, and would like a magistrate judge's help after the freezer has been inspected. | long
judge? A trial before a magistrate judge? | *no: Not everyone agrees | yes: Everyone agrees
@ Who signs
p_lawyer: Lawyer for the plaintiff | Amelia Ortiz, Ortiz and Vance LLP, New York bar no. 5551204
d_lawyer: Lawyer for the defendant | Daniel Cho, Cho Whitfield LLP, New York bar no. 5550877
---
+caption Joint discovery plan under Rule 26(f)
The lawyers talked on {talked}: {who}. This is their plan.
### The case
{about}
### Disclosures
Initial disclosures will be exchanged by {d_first}. No change to their form is needed.
### What discovery will cover
- {subjects}
It won't be split into stages.
> Narrow subjects help you later. When the other side asks for ten years of everything, you can point at this list.
### Electronic files
{files}
### Privileged papers
{log} The parties ask the court for an order under Federal Rule of Evidence 502(d): something privileged that's sent by mistake has to be given back, and the privilege isn't lost.
> Ask for the 502(d) order in every case. It costs nothing, and it protects you in every other court too.
### Limits
Changes to the limits in the rules: {limits}.
### Dates
|| Step | Date |
| Add parties or change pleadings | {d_join} |
| Fact discovery ends | {d_facts} |
| Expert reports | {d_experts} |
| Expert discovery ends | {d_all} |
| Summary judgment motions | {d_motions} |
| Trial | {trial} |
[split=yes] ### Where they don't agree
[split=yes] {views}
### Settling, and who tries it
{settle} {judge=no:Not all parties agree to a trial before a magistrate judge.}{judge=yes:All parties agree to a trial before a magistrate judge under 28 U.S.C. § 636(c).}
### Anything else
The parties will send papers to each other by email, and ask for a protective order for confidential business records.
Dated: ______________
+sign plaintiffs_lawyer | {p_lawyer}, for the plaintiff
+sign defendants_lawyer | {d_lawyer}, for the defendant
`;
