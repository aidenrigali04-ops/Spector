export default String.raw`
slug: offer-of-judgment
title: *Offer* of judgment
name: Offer of judgment
also: rule 68 offer, offer to allow judgment, offer of judgment FLSA, settlement offer under rule 68
use: A defendant offers to let judgment be entered for a set sum, and shifts the risk of going on to the other side.
kind: court
area: litigation
when: You're defending, you think you'll lose something, and you'd rather name the number yourself.
not: You're the plaintiff. Federal Rule 68 isn't for you, though some states let either side do it.
not: You want it private. A judgment is public. Offer a [settlement-agreement].
sign: The defendant's lawyer. **Serve it at least 14 days before trial, and don't file it** unless it's accepted.
state: State rules | differ a lot. Some, such as Florida and California, can make the loser pay fees or interest as well.
law: How it works, and the 14 days | Fed. R. Civ. P. 68 | https://www.law.cornell.edu/rules/frcp/rule_68
law: When "costs" include lawyers' fees | Marek v. Chesny, 473 U.S. 1 (1985) | https://www.law.cornell.edu/supremecourt/text/473/1
q: What happens if they say no? | If they win less than you offered, they pay your costs from that day on, and in some cases they can't recover their own lawyers' fees from then on either.
q: Why do these go wrong? | They don't say whether fees are included. Then the plaintiff accepts, and asks for fees on top. Say it one way or the other.
with: settlement-agreement, stipulation-of-dismissal, answer
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The offer
sum: Amount | 65000 | money
fees? Costs and lawyers' fees | *in: Included in the amount | plus: Added on top, set by the court
what: Claims it covers | every claim in the complaint, against every defendant
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
served_how? How it's served | ecf: Through the court's e-filing system | *email: By email, as the parties agreed | mail: By mail | hand: By hand
---
+caption Offer of judgment
**To:** {plaintiff}, through its lawyer
Under Rule 68 of the Federal Rules of Civil Procedure, {defendant} offers to let judgment be entered against it, and in favor of {plaintiff}, on these terms:
1) **Amount.** {sum}.
2) **Costs and fees.** {fees=in:That amount includes everything: damages, interest, costs, and any lawyers' fees that could be claimed up to the date of this offer.}{fees=plus:Costs up to the date of this offer are added, with reasonable lawyers' fees if a law or contract allows them, in an amount that the court sets.}
> {fees=in:Keep the word "includes" and the list after it. Courts read any doubt against the person who made the offer.}{fees=plus:This is the open-ended version. Before you use it, add up what the other side's lawyers have probably spent.}
3) **What it covers.** {^what}.
4) **How to accept.** Serve written notice that you accept **within 14 days** after this was served. Either side can then file the offer and the notice, and the clerk enters judgment. After 14 days, the offer counts as withdrawn.
5) **If you don't accept.** If the judgment you finally get isn't better than this, Rule 68(d) makes you pay the costs from today on.
6) **No admission.** This is made only under Rule 68. It doesn't admit anything, and it can't be used as evidence except to settle who pays costs.
Dated: ______________
+counsel
+served
`;
