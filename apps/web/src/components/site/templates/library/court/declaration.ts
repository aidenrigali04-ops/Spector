export default String.raw`
slug: declaration
title: *Declaration* under penalty of perjury
name: Declaration
also: unsworn declaration, 28 USC 1746 declaration, witness statement for court, declaration in support of motion, sworn statement without notary
use: Puts what you know in writing for a court, with the force of an oath and without a notary.
kind: court
area: litigation
when: You saw, did or signed something that matters to a motion, a case or a filing with a federal agency.
not: The paper has to be notarized, as many state and private ones do. Use the [affidavit].
sign: The person who knows the facts. Nobody can sign it for them, their lawyer included.
state: Federal courts and agencies | take it in place of an affidavit almost everywhere.
state: Many states | have the same rule with their own wording. California wants the place, or the words "under the laws of the State of California".
law: The words that make it count | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
law: Only what you know yourself | Fed. R. Evid. 602 | https://www.law.cornell.edu/rules/fre/rule_602
law: What a court wants in one that supports a motion | Fed. R. Civ. P. 56(c)(4) | https://www.law.cornell.edu/rules/frcp/rule_56
q: How should I write it? | The way you'd tell a careful friend: short, in order, with dates. "I saw", "I signed", "I heard her say". Leave out opinions and guesses.
q: Can a lawyer draft it for me? | Yes, and they often do. But read every line, change what isn't exactly right, and sign only when it is.
with: affidavit, motion-for-summary-judgment, name-change-petition, small-claims-statement
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The witness
me: Your full name | Lena Park
who: Who you are in this | the operations manager of Harborline Foods, Inc., and I've worked there since 2019 | long
for: What it supports | the plaintiff's motion for partial summary judgment
facts: What you know | I arranged for Coldstream to store our fish, and I signed the contract on March 2, 2026. A true copy is Exhibit 1.\nOn July 20, 2026, at about 6:40 in the morning, I was at our loading dock when Coldstream's truck arrived.\nI opened three cartons. The fish was soft, and it smelled spoiled.\nI took the photographs that are Exhibit 4 that morning, with my own phone.\nI asked the driver whether something had gone wrong. He said, "You should call the office."\nThe health inspector came at noon, and handed me the order that is Exhibit 3. | lines
abroad? Where you'll sign it | *us: In the United States | out: In another country
---
+caption Declaration of {me}
I, **{me}**, declare:
1) I'm {who}. I'm over 18, and I make this declaration in support of {for}. I know these facts myself, and I could testify to them.
> Say how you know. A judge skips anything that sounds like hearsay or a lawyer's argument.
2) {facts}
> One fact in each paragraph. If you attach a document, say what it is and how you know that it's real.
I declare under penalty of perjury{abroad=out: under the laws of the United States of America} that the foregoing is true and correct.
Executed on ______________, at ____________________________.
+sign witness | {me}
`;
