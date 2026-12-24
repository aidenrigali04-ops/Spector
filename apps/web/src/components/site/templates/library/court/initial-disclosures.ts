export default String.raw`
slug: initial-disclosures
title: *Initial* disclosures
name: Initial disclosures
also: rule 26 disclosures, FRCP 26(a)(1) disclosures, initial disclosure form, witness and document disclosure
use: Gives the other side the four things federal courts want without being asked: people, papers, damages, insurance.
kind: court
area: litigation
when: Your federal case has started, and you've held the first planning conference.
not: Your case is one of the kinds that are exempt, such as a review of an agency's record.
sign: Your lawyer, or you if you have none. **It's due within 14 days of the planning conference.** Send it to the other side, and don't file it.
state: State courts | many have copied this rule, some with more to hand over, such as Arizona and Utah.
state: Your judge's scheduling order | wins if it sets another date.
law: What to hand over, and when | Fed. R. Civ. P. 26(a)(1) | https://www.law.cornell.edu/rules/frcp/rule_26
law: What happens to a witness you leave out | Fed. R. Civ. P. 37(c)(1) | https://www.law.cornell.edu/rules/frcp/rule_37
q: Do I have to list what hurts me? | Not here. You list what you may use yourself. If they ask for the rest later, you have to hand it over.
q: What if I learn more later? | Add to it, promptly and in writing. A witness you never named may not be allowed to testify.
with: interrogatories, document-requests, litigation-hold, protective-order
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ Your disclosures
who? Who's disclosing | *p: The plaintiff | d: The defendant
people: People with information you may use | Lena Park, operations manager at Harborline, 210 Water Street, New York: the orders, the delivery and the loss.\nInspector Dale Whitford, New York City health department, (212) 555-0100: the inspection and the order to destroy the fish.\nTia Mercer, night supervisor at Coldstream, reachable through its lawyers: the freezer log. | lines
papers: Documents you may use, and where | The storage contract of March 2, 2026, at Harborline's office\nDelivery tickets and photos from July 20, 2026, at Harborline's office\nThe health department's order, attached\nEmails between the parties, on Harborline's mail server | lines
loss: How your damages add up | Fish destroyed: $171,300 (invoices attached)\nDisposal: $6,900\nReplacement delivery to customers: $8,200\nTotal: $186,400, plus interest | lines
cover: Insurance that may pay | none that covers this loss | long
@ Who signs
client: Who they're signing for | the plaintiff
@ Sending it to the other side
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption {who=p:Plaintiff's}{who=d:Defendant's} initial disclosures under Rule 26(a)(1)
{who=p:{plaintiff}}{who=d:{defendant}} discloses the following, based on what it reasonably knows today. It will add to this or correct it as Rule 26(e) requires. It isn't giving up any privilege or any objection.
### People
These people likely have information that {who=p:the plaintiff}{who=d:the defendant} may use to support its {who=p:claims}{who=d:defenses}:
- {people}
> Name, contact details if you have them, and the subject of what they know. "Has knowledge of the facts" isn't enough. Reach the other side's employees only through its lawyers.
### Documents and things
{who=p:The plaintiff}{who=d:The defendant} has these and may use them:
- {papers}
Copies will be sent, or can be looked at on reasonable notice.
### Damages
[who=p] The plaintiff claims:
[who=p] - {loss}
[who=p] The papers behind these numbers can be looked at and copied, unless they're privileged.
[who=d] The defendant isn't claiming damages at this time.
> Do the math now, line by line. A number you haven't disclosed can be kept from the jury.
### Insurance
Insurance that may have to pay all or part of a judgment: {cover}. {who=d:The policy is attached.}
Dated: ______________
+counsel
+served
`;
