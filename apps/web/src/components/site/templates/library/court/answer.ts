export default String.raw`
slug: answer
title: *Answer* to a complaint
name: Answer and defenses
also: answer to lawsuit, response to complaint, affirmative defenses, reply to summons, answer and counterclaim
use: Responds to a federal complaint paragraph by paragraph, raises your defenses, and keeps you out of default.
kind: court
area: litigation
when: You've been served with a summons and a complaint in federal court.
not: The complaint is flawed on its face, or you're in the wrong court. Look at the [motion-to-dismiss] first.
sign: Your lawyer, or you if you have none. **It's due 21 days after you were served**, or 60 days after a request if you waived service.
state: State court | has its own deadline, often 20 to 30 days, and usually its own form. Look at the summons.
state: The federal government | gets 60 days.
law: How to admit, deny and defend | Fed. R. Civ. P. 8(b) and (c) | https://www.law.cornell.edu/rules/frcp/rule_8
law: When it's due, and the defenses you can lose | Fed. R. Civ. P. 12 | https://www.law.cornell.edu/rules/frcp/rule_12
law: What happens if you do nothing | Fed. R. Civ. P. 55 | https://www.law.cornell.edu/rules/frcp/rule_55
law: Claims you have to bring now or lose | Fed. R. Civ. P. 13(a) | https://www.law.cornell.edu/rules/frcp/rule_13
q: What if I don't know whether something is true? | Say so. "Lacks knowledge" counts as a denial. But you have to look into what you could easily find out.
q: What if I skip a paragraph? | You've admitted it. Check that every number in the complaint has an answer.
q: Which defenses disappear if I forget them? | Four of them, if they're left out of your first response: no power over you, wrong district, faulty papers, and faulty delivery.
with: motion-to-dismiss, motion-for-extension, litigation-hold, jury-demand, debt-lawsuit-answer
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ Answering each paragraph
admit: Paragraphs you admit | 1, 2, 3, 4, 5, 7 and 13
deny: Paragraphs you deny | 9, 14 and 15
unsure: Paragraphs you can't know about | 6 and 10
mixed: Paragraphs you admit in part | Paragraph 8: admits that a freezer failed on July 18, 2026, and denies the rest.\nParagraph 11: admits that it got the letter and didn't pay, and denies that it owes anything.\nParagraph 12: repeats its answers to the paragraphs above. | lines
@ Your defenses
defenses: Defenses, each with its facts | Limit of liability: section 11 of the contract limits any claim to the price of one month's storage, $9,200.\nFailure to limit the loss: the plaintiff refused replacement fish that the defendant offered at cost on July 21, 2026.\nPayment: the defendant's insurer paid the plaintiff $25,000 on September 9, 2026. | lines
counter? Do they owe you anything from the same events? | *no: No | yes: Yes, add a counterclaim
owed: What they owe you, and why | three unpaid storage bills from August to October 2026, under the same contract | long
sum: How much | 27600 | money
jury? Do you want a jury? | yes: Yes | *no: No
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Answer and defenses{counter=yes:, with counterclaim}{jury=yes: and jury demand}
{defendant}, the defendant, answers the complaint like this. The numbers are the complaint's own. **Anything not clearly admitted is denied**, headings included.
> That last sentence is your safety net. A paragraph you forget is otherwise admitted.
### Answers
a) **Admitted:** paragraphs {admit}.
b) **Denied:** paragraphs {deny}.
c) **Lacks enough knowledge to admit or deny**, and so denies: paragraphs {unsure}.
[mixed?] d) **Admitted in part:**
[mixed?] - {mixed}
> Many judges prefer every paragraph copied out with its answer below it. Check the local rules. The content is the same.
### Defenses
The defendant raises these defenses, without taking on a burden the law puts on the plaintiff:
- The complaint doesn't state a claim that the court can grant relief on.
- {defenses}
> Give a fact for each. A page of bare labels ("laches, estoppel, waiver") invites a motion to strike it.
[counter=yes] ### Counterclaim
[counter=yes] 1) The court can hear this under 28 U.S.C. § 1367(a) and Rule 13(a), because it comes out of the same events as the complaint.
[counter=yes] 2) {plaintiff} owes {defendant} {sum} for {owed}.
[counter=yes] 3) {defendant} did what it had promised, asked to be paid, and hasn't been.
### What the defendant asks for
{defendant} asks the court to dismiss the complaint for good, {counter=yes:enter judgment for {sum} with interest on the counterclaim, }award its costs, and grant anything else that's just.
[jury=yes] ### Jury demand
[jury=yes] {defendant} demands a jury trial on everything a jury can decide.
Dated: ______________
+counsel
+served
`;
