export default String.raw`
slug: document-requests
title: Requests for *documents*
name: Document requests
also: request for production, RFP, rule 34 requests, first set of document requests, ESI request, sample requests for production
use: Asks the other side to hand over documents, messages and data, and says how you'd like to get them.
kind: court
area: litigation
when: You're in a federal case, and at least 21 days have passed since the other side was served.
not: The papers belong to someone who isn't in the case. Send a subpoena under Rule 45.
sign: Your lawyer, or you if you have none. Send it to the other side, and don't file it.
state: Answers | are due in 30 days, and must say whether anything is being held back.
state: State courts | mostly follow the same pattern, with their own deadlines.
law: Asking, and how to answer or object | Fed. R. Civ. P. 34 | https://www.law.cornell.edu/rules/frcp/rule_34
law: What's fair to ask for: what matters, in proportion to the case | Fed. R. Civ. P. 26(b)(1) | https://www.law.cornell.edu/rules/frcp/rule_26
q: How do I get texts and chats, not only email? | Name them. Say which people, which apps and which dates. Most of what matters in a case now is on somebody's phone.
q: What format should I ask for? | Searchable files with their dates and senders kept. Spreadsheets and databases as they are, not printed to PDF.
with: interrogatories, protective-order, privilege-log, discovery-letter
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The requests
who? Who's asking | *p: The plaintiff | d: The defendant
nth: Which set | First
event: The event it's about | the failure of freezer 3 at the Newark warehouse on July 18, 2026
since: From | 2026-01-01 | date
until: Until | 2026-12-31 | date
names: Whose files and phones to search | Martin Webb, Tia Mercer, Omar Haddad and the dispatch desk | long
ask: What you want | The contract between the parties, every draft of it, and every message about its terms.\nTemperature logs and alarm records for freezer 3.\nMaintenance, inspection and repair records for freezer 3 since it was installed.\nVideo of the warehouse and the loading dock from July 17 to July 21, 2026.\nAll messages with or about Harborline Foods from July 17 to August 31, 2026.\nClaims made to any insurer about the event, and the insurer's answers.\nPolicies, training and checklists for keeping frozen goods cold. | lines
where: Where to send them | by secure download link to amelia@ortizvance.example | long
@ Who signs
client: Who they're signing for | the plaintiff
@ Sending it to the other side
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption {who=p:Plaintiff's}{who=d:Defendant's} {nth} set of document requests
**To:** {who=p:{defendant}}{who=d:{plaintiff}}
Under Rules 26 and 34 of the Federal Rules of Civil Procedure, please produce the documents and things listed below **within 30 days** after this was served, {where}.
### How to read these
- **"Document"** means anything that holds information, in any form: paper, email, texts, chats, voicemail, photos, video, spreadsheets, databases, logs, calendar entries, and what people typed into AI tools and got back.
- **"You"** means the party answering, and anyone who holds documents for it.
- **"The event"** means {event}.
- Unless a request says otherwise, it covers {since} to {until}.
- Please search the files, mail and phones of {names}, **personal phones included** where they were used for work.
### How to send them
- Email and ordinary documents: searchable, one file for each document, with attachments kept together, and with date, author, sender and recipient fields.
- Texts and chats: whole conversations, a day at a time, with names, dates and times.
- Spreadsheets, databases, audio and video: the original files.
- Number every page or file.
> Agree on this with the other side before anyone starts copying. Fights about format cost more than fights about substance.
### If you object or hold something back
- Say exactly what you object to and why, and hand over the rest.
- **Say whether you're withholding anything because of the objection.** Rule 34(b)(2)(C) requires that.
- List anything you hold back as privileged, as Rule 26(b)(5)(A) requires.
### Please produce
1) {ask}
2) Every document you mention, or relied on, in your initial disclosures or in answering any interrogatory.
3) Every document you may use in a motion, at a hearing or at trial.
4) Your policies for keeping and deleting documents, and any notice telling people to keep evidence about this case.
> "Any and all documents relating to" is a lazy start that judges dislike. Say what the thing is, who has it and when it's from.
Dated: ______________
+counsel
+served
`;
