export default String.raw`
slug: interrogatories
title: *Written questions* to the other side
name: Interrogatories
also: rule 33 interrogatories, first set of interrogatories, sample interrogatories breach of contract, personal injury interrogatories, employment interrogatories
use: Written questions the other side has 30 days to answer under oath, for a contract, injury or job case.
kind: court
area: litigation
when: You're in a federal case and past the first planning conference.
not: You want documents. Use the [document-requests].
not: You want someone who isn't in the case. They get a subpoena, not these.
sign: Your lawyer, or you if you have none. Send it to the other side, and don't file it.
state: Federal limit | 25 questions, counting the separate parts. Ask the judge if you need more.
state: State limits | differ a lot. Some allow 30 or 35, and some states have form questions that don't count.
law: The limit, the oath and the 30 days | Fed. R. Civ. P. 33 | https://www.law.cornell.edu/rules/frcp/rule_33
law: How far you can go | Fed. R. Civ. P. 26(b)(1) | https://www.law.cornell.edu/rules/frcp/rule_26
q: What are these good for? | Names, dates, numbers and positions. For the story, take a deposition: lawyers write these answers, and they write them carefully.
q: They answered "vague and burdensome". Now what? | Write to them and explain, question by question, why you're entitled to an answer. The discovery letter in this library is made for it.
with: document-requests, requests-for-admission, deposition-notice, discovery-letter
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The questions
who? Who's asking | *p: The plaintiff | d: The defendant
nth: Which set | First
case? What kind of case | *deal: A contract | hurt: An injury | job: A job
event: The event it's about | the failure of freezer 3 at the Newark warehouse on July 18, 2026
since: Going back to | 2026-01-01 | date
more: Your own questions | State the temperature of freezer 3 at each hour from noon on July 17 to noon on July 19, 2026, and how it was measured.\nDescribe every earlier failure or repair of freezer 3. | lines
@ Who signs
client: Who they're signing for | the plaintiff
@ Sending it to the other side
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption {who=p:Plaintiff's}{who=d:Defendant's} {nth} set of interrogatories
**To:** {who=p:{defendant}}{who=d:{plaintiff}}
Under Rules 26 and 33 of the Federal Rules of Civil Procedure, please answer each question separately, in writing and **under oath, within 30 days** after these were served.
### How to read these
- **"You"** means the party answering, and anyone acting for it.
- **"The event"** means {event}.
- **"Identify" a person** means their full name, their last known address, phone and employer, and how they're connected to this case.
- **"Identify" a document** means its date, author, kind and who has it now. You can hand over a copy instead.
- If you withhold something as privileged, say what it is and why, as Rule 26(b)(5) requires.
- If you object to part of a question, answer the rest, and say what you're leaving out.
- Unless a question says otherwise, it goes back to {since}.
> Short definitions get answers. Four pages of them get objections.
### Questions about anyone
1) Identify each person who helped answer these questions.
2) Identify each person you believe knows something about the event or about the {who=p:defenses}{who=d:claims} in this case, and say what each knows.
3) Identify each person you may call as a witness, and each expert you've hired to testify.
4) Identify each statement, recorded or written, that anyone has given about the event.
5) Identify each insurance policy that might pay some or all of a judgment, with its limits.
6) Say what you've done to keep evidence about this case, when you did it, and whether anything has been lost.
### Questions about {case=deal:the contract}{case=hurt:the injury}{case=job:the job}
[case=deal] 7) Identify each document that you say is part of the contract, and each change to it.
[case=deal] 8) For each promise you say the other side broke, give the date, the facts, and what you did about it.
[case=deal] 9) If you say that you were excused from doing something the contract required, give every fact behind that.
[case=deal] 10) Describe each time the parties talked about the event: when, who took part, and what was said.
[case=deal] 11) List each amount you claim or dispute, and show how you worked it out.
[case=hurt] 7) Describe how the event happened, minute by minute if you can.
[case=hurt] 8) List each injury you say came from the event, and whether each has healed.
[case=hurt] 9) Identify each doctor, hospital or other provider who treated you for those injuries, and for the same parts of the body in the ten years before.
[case=hurt] 10) List each cost and each day of work that you say you lost, and show how you worked it out.
[case=hurt] 11) Identify each phone, camera or vehicle at the scene that may have recorded any of it.
[case=job] 7) Give each job title, the dates, the pay and the supervisor for the time worked.
[case=job] 8) Give every reason for each decision that's challenged in this case, who made it, and who was asked about it.
[case=job] 9) Identify each person treated better or worse in a similar position, and say how.
[case=job] 10) Identify each complaint, by anyone, about the same supervisor or the same practice, and what was done about it.
[case=job] 11) List all income and each search for work since the job ended.
[more?] ### Questions about this case
[more?] 12) {more}
> Count before you send. A question with three unrelated parts is three questions, and the other side can stop answering at 25.
Dated: ______________
+counsel
+served
`;
