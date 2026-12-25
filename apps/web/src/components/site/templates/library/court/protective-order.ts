export default String.raw`
slug: protective-order
title: Agreed *protective order*
name: Stipulated protective order
also: confidentiality order, stipulated protective order template, 502(d) order, attorneys eyes only order, clawback agreement
use: Lets both sides hand over trade secrets and private records in a lawsuit, knowing where they'll end up.
kind: court
area: litigation
when: Discovery is about to start and someone will have to produce prices, medical records, source code or payroll.
not: You want papers kept out of the public file. That takes a separate motion, and a much better reason.
sign: Both sides' lawyers. It has no force until the judge signs it.
state: Many courts and judges | have a model order that they prefer. Start from theirs, and show what you changed.
law: When a court can protect secrets | Fed. R. Civ. P. 26(c)(1)(G) | https://www.law.cornell.edu/rules/frcp/rule_26
law: Why the last section matters: a mistake here can't be used anywhere else | Fed. R. Evid. 502(d) | https://www.law.cornell.edu/rules/fre/rule_502
q: Two levels or one? | One is simpler. Add "lawyers only" if the two sides compete and prices, formulas or customer lists will change hands.
q: What if they stamp everything confidential? | Challenge it. The side that stamped it has to show why.
with: document-requests, privilege-log, mutual-nda, stipulation-of-dismissal
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The order
levels? How many levels | *one: One: confidential | two: Two: confidential, and lawyers only
kinds: What can be marked confidential | prices, customer lists, trade secrets, payroll, medical and bank records, and personal details of people outside the case | long
days: Days to answer a challenge | 10 | number
end: Days to return or destroy it after the case | 60 | number
law1: Plaintiff's lawyer | Amelia Ortiz, Ortiz and Vance LLP
law2: Defendant's lawyer | Daniel Cho, Cho Whitfield LLP
---
+caption Stipulated protective order
The parties expect to exchange private information in this case. They agree to these rules, and ask the court to make them an order under Rule 26(c) of the Federal Rules of Civil Procedure.
### 1. What's covered
a) Whoever hands something over can mark it **"Confidential"** if, in good faith, it believes that it contains {kinds}.
[levels=two] b) It can mark it **"Lawyers Only"** if it's so sensitive that showing it to the other side itself would do real harm in business.
c) Testimony can be marked at the deposition, or within 30 days after the transcript arrives. Until then all of it is Confidential.
d) What's already public, or was received some other proper way, isn't covered. Nobody may mark things by the boxful.
### 2. Who may see it
Marked material may be used **only for this case**, and shown only to:
- the lawyers in the case and their staff
- {levels=one:the parties, as far as they need it for the case}{levels=two:the parties, as far as they need it for the case, but not what's marked Lawyers Only}
- experts and consultants who aren't competitors, after they've signed the promise attached
- the author, anyone who received it before, and witnesses, during testimony
- the court, court reporters, a mediator, and vendors who handle documents
> "Only for this case" is the most important line. It keeps discovery from becoming market research.
### 3. Keeping it safe
a) Everyone keeps marked material secure, and tells the other side right away about a leak.
b) **Nobody may put it into an AI tool that keeps it, learns from it or lets others see it.** A tool that's under contract not to do those things is treated like any other vendor.
### 4. Disagreeing with a mark
Anyone can challenge a mark in writing. The parties talk within {days} days. If they still disagree, the side that marked it has {days} days to ask the court to keep it, and has to show why. It stays protected until the court decides.
### 5. Filing it
Nobody may file marked material publicly without permission from the side that marked it, or from the court. A mark doesn't by itself justify sealing. Whoever wants something sealed follows the court's rules and gives reasons.
### 6. If someone else asks for it
A party that gets a subpoena for another's marked material tells that party within three business days, and gives it a fair chance to object.
### 7. Mistakes
a) Forgetting to mark something can be fixed later.
b) **Under Federal Rule of Evidence 502(d), handing over something privileged in this case doesn't give up the privilege, here or in any other federal or state case**, whether or not it was careful. Whoever receives it returns or destroys it when asked, and doesn't use it.
> Get this paragraph into a signed order, not only an agreement. An agreement binds the two of you. An order binds everyone.
### 8. When the case ends
Within {end} days after the case is over, appeals included, everyone returns or destroys marked material and says so in writing. Lawyers may keep one set of filings, transcripts and their own work, still under this order.
### 9. The court
This order doesn't decide whether anything can be used as evidence. The court can change it at any time, and keeps the power to enforce it after the case ends.
Agreed:
+sign plaintiff_lawyer | {law1}
+sign defendant_lawyer | {law2}
**So ordered.**
+sign judge | United States District Judge or Magistrate Judge
=== Promise to follow the protective order
I've read the protective order in {plaintiff} v. {defendant}, no. {case_no}. I'll follow it, I'll use marked material only for this case, and I'll return or destroy it when I'm asked. I accept that this court can enforce that against me.
+sign reader | Name:
`;
