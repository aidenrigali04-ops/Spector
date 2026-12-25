export default String.raw`
slug: stipulation-of-dismissal
title: Agreement to *dismiss* a case
name: Stipulation of dismissal
also: stipulated dismissal, joint stipulation of dismissal, voluntary dismissal with prejudice, rule 41 stipulation, dismiss lawsuit form
use: Ends a federal case by agreement, usually once a settlement has been signed and paid.
kind: court
area: litigation
when: You've settled, and everyone agrees that the case is over.
not: The other side hasn't answered yet. The plaintiff can file a one-line notice alone.
not: It's a class action or a wage case. The judge usually has to approve.
sign: Everyone who has appeared in the case, through their lawyers.
state: State courts | often have a form, and some want a judge's signature.
law: How a case ends by agreement | Fed. R. Civ. P. 41(a)(1)(A)(ii) | https://www.law.cornell.edu/rules/frcp/rule_41
law: Why the court can't enforce your settlement unless it says so | Kokkonen v. Guardian Life Insurance Co., 511 U.S. 375 (1994) | https://www.law.cornell.edu/supremecourt/text/511/375
q: With or without prejudice? | With prejudice means it can never be filed again. It's what a defendant is paying for. If you say nothing, it's without.
q: Should I file it before I'm paid? | No. Hold the signed paper until the money clears, or ask the judge to keep the case open until then.
with: settlement-agreement, mutual-release, proposed-order
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The end of it
how? It ends | *with: With prejudice: for good | without: Without prejudice: it can be filed again
all? What's dismissed | *all: The whole case, counterclaims included | some: Only some of it
some: What's dismissed, and what stays | the claims against Martin Webb are dismissed. The claims against Coldstream Logistics, LLC go on. | long
costs? Costs and fees | *own: Each side pays its own | paid: As the settlement says
keep? Should the court keep the power to enforce the settlement? | no: No | *yes: Yes
@ Who signs
law1: Plaintiff's lawyer | Amelia Ortiz, Ortiz and Vance LLP
law2: Defendant's lawyer | Daniel Cho, Cho Whitfield LLP
---
+caption Stipulation of dismissal
Under Rule 41(a)(1)(A)(ii) of the Federal Rules of Civil Procedure, all parties who have appeared agree:
[all=all] 1) This case, with every claim and counterclaim in it, is dismissed **{how=with:with prejudice}{how=without:without prejudice}**.
[all=some] 1) This much is dismissed **{how=with:with prejudice}{how=without:without prejudice}**, under Rule 41(a)(2) if that's needed: {some}
2) {costs=own:Each side pays its own costs and lawyers' fees.}{costs=paid:Costs and lawyers' fees are paid as the settlement agreement says.}
[keep=yes] 3) The parties ask the court to keep the power to enforce their settlement agreement, and to say so in an order.
> {keep=yes:A stipulation takes effect without a judge, and that's the catch: unless an order says that the court keeps jurisdiction, you'd have to start a new lawsuit to enforce the settlement.}{keep=no:Without a judge's order that keeps jurisdiction, enforcing the settlement means a new case, usually in state court.}
Agreed on ______________:
+sign plaintiff_lawyer | {law1}, for {plaintiff}
+sign defendant_lawyer | {law2}, for {defendant}
[keep=yes] **So ordered.** The court keeps jurisdiction to enforce the parties' settlement agreement.
[keep=yes] +sign judge | United States District Judge
`;
