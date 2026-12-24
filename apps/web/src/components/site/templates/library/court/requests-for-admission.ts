export default String.raw`
slug: requests-for-admission
title: Requests to *admit* facts
name: Requests for admission
also: RFA, rule 36 requests, request to admit, requests for admission breach of contract, genuineness of documents
use: Gets the facts nobody really disputes out of the way, so the trial is about the rest.
kind: court
area: litigation
when: You want documents accepted as real, and simple facts settled, before a motion or a trial.
not: You want an explanation. Use the [interrogatories] or a deposition.
sign: Your lawyer, or you if you have none. Send it to the other side, and don't file it.
state: Silence | counts as a yes. In federal court, whatever isn't answered in 30 days is admitted.
state: Some states | require a bold warning about that on the first page. This form has one.
law: How it works, and what an admission does | Fed. R. Civ. P. 36 | https://www.law.cornell.edu/rules/frcp/rule_36
law: Who pays when a denial turns out to be wrong | Fed. R. Civ. P. 37(c)(2) | https://www.law.cornell.edu/rules/frcp/rule_37
q: I missed the deadline. Is it over? | Not always. Ask the court right away to withdraw the admissions. Judges often agree if the case is young and nobody is harmed.
q: How many can I send? | Federal rules set no limit, but many local rules do. Look before you send eighty.
with: interrogatories, motion-for-summary-judgment, document-requests
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The requests
who? Who's asking | *p: The plaintiff | d: The defendant
nth: Which set | First
docs: Documents to accept as real | The storage contract dated March 2, 2026 (Exhibit 1)\nThe temperature log of freezer 3 for July 18, 2026 (Exhibit 2)\nThe health department's order of July 21, 2026 (Exhibit 3) | lines
facts: Facts to admit | You signed the contract that is Exhibit 1.\nSection 4 of that contract required you to keep the goods at zero degrees Fahrenheit or colder.\nOn July 18, 2026, freezer 3 was warmer than 32 degrees Fahrenheit for more than ten hours.\nYou knew that before you delivered the goods on July 20, 2026.\nYou didn't tell the plaintiff before you delivered them.\nYou haven't paid the plaintiff anything for its loss. | lines
@ Who signs
client: Who they're signing for | the plaintiff
@ Sending it to the other side
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption {who=p:Plaintiff's}{who=d:Defendant's} {nth} set of requests for admission
**To:** {who=p:{defendant}}{who=d:{plaintiff}}
**If you don't answer within 30 days after this was served, everything below counts as admitted.** Rule 36(a)(3) of the Federal Rules of Civil Procedure.
Under Rules 26 and 36, please admit or deny each statement, separately and in writing.
### How to answer
- Admit it, deny it, or say in detail why you can't do either.
- If only part is true, admit that part and deny the rest.
- "I don't know" is an answer only if you've made a reasonable effort to find out, and you say so.
- "You" means the party answering, and anyone who acted for it.
### Documents
Please admit that each of these is a true copy of what it appears to be, and that it was made and kept in the ordinary course of business:
1) {docs}
> This saves you a witness at trial for every piece of paper. It's the best use of this form.
### Facts
Please admit that:
2) {facts}
> One fact in each, with no adjectives. "You negligently and recklessly" gets a denial. "You signed Exhibit 1" gets a yes.
Dated: ______________
+counsel
+served
`;
