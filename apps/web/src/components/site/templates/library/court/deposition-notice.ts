export default String.raw`
slug: deposition-notice
title: Notice of *deposition*
name: Deposition notice
also: notice of taking deposition, 30(b)(6) notice, corporate deposition notice, remote deposition notice, deposition topics
use: Tells everyone when, where and how you'll question a witness under oath, or a company on set topics.
kind: court
area: litigation
when: You want to question someone in the case, or a company that's in it.
not: The witness isn't in the case and doesn't work for someone who is. They need a subpoena as well.
sign: Your lawyer, or you if you have none. Send it to everyone in the case. Talk about dates first.
state: Federal limits | ten depositions for each side, one day of seven hours each, unless you agree or the judge says otherwise.
state: Reasonable notice | often means 14 days. Some local rules give a number.
law: Notice, length and how it's recorded | Fed. R. Civ. P. 30 | https://www.law.cornell.edu/rules/frcp/rule_30
law: Witnesses who aren't in the case | Fed. R. Civ. P. 45 | https://www.law.cornell.edu/rules/frcp/rule_45
q: What's special about questioning a company? | You list topics, and the company picks someone and prepares them. What they say is the company's answer. The two sides have to talk about the topics first.
q: Can they refuse to come? | Not by ignoring it. They have to ask the court for protection, or agree on another day.
with: document-requests, protective-order, interrogatories
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The witness
who? Who's taking it | *p: The plaintiff | d: The defendant
kind? Who you'll question | person: One person | *company: A company, on topics
name: Name | Coldstream Logistics, LLC
topics: Topics for a company | The storage contract of March 2, 2026, and what each side did under it.\nFreezer 3: how it worked, its maintenance, its alarms, and its failure on July 18, 2026.\nWhat Coldstream knew, and when, before it delivered the goods on July 20, 2026.\nColdstream's insurance claim about the event.\nWhat Coldstream did to keep evidence. | lines
@ When and where
date: Date | 2027-06-10 | date
time: Time | 9:30 a.m. Eastern
how? How | *room: In person | video: By video
place: Where | Ortiz and Vance LLP, 48 Court Street, Suite 900, Brooklyn, New York | long
film? Recording | text: By a court reporter | *both: By a court reporter and on video
bring: What the witness should bring | The complete maintenance file for freezer 3 | lines
@ Who signs
client: Who they're signing for | the plaintiff
@ Sending it to the other side
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption Notice of deposition of {name}
Please take notice that under Rule 30{kind=company:(b)(6)}{kind=person:(b)(1)} of the Federal Rules of Civil Procedure, {who=p:the plaintiff}{who=d:the defendant} will take the deposition of **{name}**:
|| When | {date}, at {time}, and from day to day until it's done
| Where | {how=room:{place}}{how=video:By video. A link will be sent to every lawyer two days before.}
| How it's recorded | {film=text:By a court reporter}{film=both:By a court reporter, and on video}
| How long | Up to seven hours on the record
The witness will be questioned under oath by an officer authorized to give it.
> Call before you send this. A date picked without asking usually gets moved, and judges notice who didn't call.
[kind=company] ### Who the company has to send
[kind=company] {name} must choose one or more people to speak for it, and tell us before the deposition what each will cover. They must be ready to say what the company knows, or can reasonably find out, on these topics:
[kind=company] - {topics}
[kind=company] The rule requires us to talk about these topics in good faith, before or promptly after this notice. We suggest a call this week.
> Describe each topic so well that someone could prepare for it. A judge will cut a topic like "all facts about the case".
[bring?] ### What to bring
[bring?] - {bring}
[bring?] If the witness is in the case or works for someone who is, treat this as a request under Rule 34, with the time that rule gives.
Everyone in the case may attend and ask questions.
Dated: ______________
+counsel
+served
`;
