export default String.raw`
slug: privilege-log
title: *Privilege* log
name: Privilege log
also: privilege log template, attorney client privilege log, work product log, redaction log, rule 26(b)(5) log
use: Lists what you're holding back as privileged, with enough detail that nobody has to take your word for it.
kind: court
area: litigation
when: You've been asked for documents, and some are advice from a lawyer or were made for the lawsuit.
not: Nothing is privileged, only embarrassing or private. Ask for a [protective-order] instead.
sign: Your lawyer, or you if you have none. Send it with the documents, or soon after.
state: Local rules | differ on the details. Some courts accept a log by category, and many leave out anything after the complaint was filed.
law: What a log has to show | Fed. R. Civ. P. 26(b)(5)(A) | https://www.law.cornell.edu/rules/frcp/rule_26
law: What happens when a privileged paper slips out | Fed. R. Evid. 502 | https://www.law.cornell.edu/rules/fre/rule_502
law: What the privilege protects in a company | Upjohn Co. v. United States, 449 U.S. 383 (1981) | https://www.law.cornell.edu/supremecourt/text/449/383
law: Protection for a lawyer's own preparation | Hickman v. Taylor, 329 U.S. 495 (1947) | https://www.law.cornell.edu/supremecourt/text/329/495
q: Is an email privileged because a lawyer was copied on it? | No. It has to ask for legal advice or give it. "Copying legal" on a business email protects nothing.
q: What about long email chains? | List each message that's withheld, or at least the ones that differ, and hand over the parts that aren't privileged.
with: document-requests, protective-order, discovery-letter
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The log
who? Whose log it is | p: The plaintiff's | *d: The defendant's
prod: Documents it goes with | the production of April 30, 2027, numbered CS-000001 to CS-004418
lawyers: The lawyers named in it | Renata Solis, general counsel, Coldstream Logistics\nDaniel Cho, Cho Whitfield LLP, outside counsel | lines
people: Everyone else named in it | Martin Webb, owner, Coldstream Logistics\nTia Mercer, night supervisor, Coldstream Logistics | lines
cut: Nothing after this date is listed | 2027-01-29 | date
@ Who signs
client: Who they're signing for | the defendant
---
+caption {who=p:Plaintiff's}{who=d:Defendant's} privilege log
This log covers {prod}. Under Rule 26(b)(5)(A) of the Federal Rules of Civil Procedure, it describes what's withheld without giving away what's protected.
### Who's who
**Lawyers:**
- {lawyers}
**Everyone else:**
- {people}
> Mark the lawyers. The first thing the other side checks is whether there was one in the conversation.
### What's withheld
|| No. and date | What it is | From and to | What it's about | Why it's withheld
| 1 // July 21, 2026 | Email | T. Mercer to R. Solis | Asks for legal advice about the freezer failure | Attorney-client
| 2 // July 22, 2026 | Email, with a 2-page memo | R. Solis to M. Webb | Gives legal advice about telling customers | Attorney-client
| 3 // Aug. 5, 2026 | Notes, 3 pages | R. Solis | Notes of an interview with T. Mercer, made because a lawsuit was expected | Work product
| 4 // Aug. 9, 2026 | Email, partly blacked out, CS-000871 | M. Webb to R. Solis, copy to T. Mercer | One paragraph asks for legal advice about insurance. The rest was handed over. | Attorney-client, in part
| ______ | ______ | ______ | ______ | ______
| ______ | ______ | ______ | ______ | ______
> Say the subject, not the advice. "Legal advice about telling customers" is right. "Advice that we should tell them" gives it away.
Messages with our lawyers after {cut} aren't listed, as is usual. If you'd like more detail about an entry, ask and we'll talk.
**If something privileged was handed over by mistake**, please return or destroy it when we ask, under Rule 26(b)(5)(B).
Dated: ______________
+counsel
`;
