export default String.raw`
slug: motion-to-seal
title: Motion to *seal* a document
name: Motion to file under seal
also: motion to file under seal, sealing motion, motion for leave to file under seal, motion to redact, administrative motion to seal, confidential filing motion
use: Asks a federal judge to keep one document, or a few lines of it, out of public view, and says exactly why.
kind: court
area: litigation
when: You have to file something that would really harm someone if anyone could read it.
not: It's a Social Security number, a birthday, a child's name or an account number. Black those out yourself. Rule 5.2 says to.
not: You need rules for private papers traded between the parties. Use the [protective-order].
sign: The lawyer. Many courts also want a declaration from someone who knows the facts.
state: Each district | has its own steps, and some want a joint filing, or notice to whoever marked the paper private. Read the local rule and the judge's own.
law: What to black out, and when a judge can seal | Fed. R. Civ. P. 5.2 | https://www.law.cornell.edu/rules/frcp/rule_5.2
law: The public's right to see court papers | Nixon v. Warner Communications, 435 U.S. 589 (1978) | https://www.law.cornell.edu/supremecourt/text/435/589
q: We have a protective order. Isn't that enough? | No. That covers what the parties trade. The court's own file is open unless the judge finds a reason to close it, page by page.
q: What's a good enough reason? | For papers tied to the heart of the case, most courts want a "compelling" one: trade secrets, medical details, someone's safety. Embarrassment isn't.
q: Should I seal the whole thing? | Almost never. Ask for lines. Judges deny broad requests, and then the whole paper is public.
with: protective-order, declaration, proposed-order, privilege-log
---
@ The case
court: Court | United States District Court, District of Colorado
case_no: Case number | 1:27-cv-00688
plaintiff: Plaintiff | Alder Peak Instruments, Inc.
defendant: Defendant | Corvane Systems, LLC
@ What to seal
party: Who's asking | the plaintiff, Alder Peak Instruments, Inc.
doc: Document | Exhibit 14 to the motion for summary judgment
parts: Exactly what to seal | Page 3, lines 4 to 19: the ratio and firing temperature of the coating\nPage 7, the table: prices paid by three customers | lines
@ Why
why: Why it's private | Those lines give the recipe for Alder Peak's coating. It has spent eleven years on it, keeps it in a locked file, and shares it with six employees. | long
harm: What would happen if it were public | A competitor could copy the coating within weeks, and no court order could undo that. | long
less: Why nothing smaller would do | Everything else in the exhibit stays open, including who wrote it, when, and what it's about. | long
who: Person whose declaration backs this up | Dr. Hana Whitlock, head of materials
other? What the other side says | *no: It doesn't oppose | yes: It opposes | silent: No answer yet
long: Keep it sealed until | the end of the case, or until the information is public some other way
@ Who signs
client: Who they're signing for | the plaintiff
served_to: Who it's served on | Philip Marsh, Marsh and Dale LLP, for the defendant
---
+caption Motion to file under seal
{^party}, asks for permission to file part of {doc} under seal, under Rule 5.2 and the court's local rules.
1) **What.** Only these parts:
- {parts}
A copy with those parts blacked out is filed with this motion, for the public. A full copy, with the parts highlighted, goes to the court under seal.
> Highlight, don't describe. A judge who can see the ten lines you mean, in yellow, can rule in a minute.
2) **The public's right.** Court papers are open to everyone unless there's a strong enough reason. __Nixon v. Warner Communications, Inc.__, 435 U.S. 589, 597–98 (1978). We ask only for what meets that test.
3) **Why these lines are private.** {why}
4) **The harm.** {harm} The declaration of {who} gives the facts.
> One specific harm beats three general ones. "Competitive harm" alone has lost a great many of these motions.
5) **Nothing smaller would do.** {less}
6) **How long.** We ask that the parts stay sealed until {long}.
7) **The other side.** {other=no:We've talked with the other side, and it doesn't oppose this.}{other=yes:We've talked with the other side, and it opposes this.}{other=silent:We asked the other side, and haven't heard back.}
> If the other side marked it private, say so, and tell them the day you file. In many courts they then have a week to defend the label, or it comes off.
We ask the court to allow this filing. A proposed order is attached.
Dated: ______________
+counsel
+served
`;
