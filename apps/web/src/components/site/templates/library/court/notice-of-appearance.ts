export default String.raw`
slug: notice-of-appearance
title: Notice of *appearance*
name: Notice of appearance
also: entry of appearance, attorney appearance form, notice of appearance of counsel, substitution of counsel
use: Tells the court and everyone in the case who your lawyer is, so that every filing reaches them.
kind: court
area: litigation
when: A lawyer is joining a case, on their own or alongside others, or taking over from another lawyer.
not: You want to help with only one hearing. Ask whether the court allows a limited appearance.
sign: The lawyer who's appearing. If one lawyer replaces another, the client and both lawyers sign.
state: Admission | the lawyer has to be admitted in that court, or get permission for this case only, which usually takes a local lawyer and a fee.
state: Many courts | have a form of their own, or let you do this in the e-filing system in two clicks.
law: Who has to sign what's filed | Fed. R. Civ. P. 11(a) | https://www.law.cornell.edu/rules/frcp/rule_11
law: How papers are served on a lawyer who has appeared | Fed. R. Civ. P. 5(b) | https://www.law.cornell.edu/rules/frcp/rule_5
q: Does this give up the argument that the court has no power over us? | Not in federal court, as long as you raise it in your first motion or your answer. It costs nothing to say so here, and this form does.
with: answer, motion-for-extension, limited-scope-agreement
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The appearance
kind? What kind | *add: Joining the case | swap: Taking over from another lawyer | limited: For one thing only
old: Lawyer who's leaving | Daniel Cho, Cho Whitfield LLP
only: What it's limited to | the hearing on the motion to dismiss on April 21, 2027
lead? Role | *lead: Lead lawyer | co: Alongside the lead lawyer
@ Who signs
client: Who they're signing for | Defendant Coldstream Logistics, LLC
lawyer: Lawyer signing, or you if you have none | Priscilla Grant
bar: Bar number | New York bar no. 5552310
firm: Firm, address, phone and email | Grant Mercado LLP\n77 Hudson Street, New York, NY 10013\n(555) 010-0162\npgrant@grantmercado.example | lines
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption {kind=swap:Notice of appearance and substitution of counsel}{kind!=swap:Notice of appearance}
Please take notice that **{lawyer}** appears in this case for {client}{lead=lead:, as lead counsel}{lead=co:, alongside its other lawyers}{kind=limited:, only for {only}}.
[kind=swap] {lawyer} takes the place of {old}, who has no further part in the case. The client agrees. No deadline changes because of this.
Please send every notice, order, motion and other paper to:
{firm}
I'm admitted to practice in this court. {client} keeps every defense, including those about jurisdiction, venue and service.
> Add a second email that somebody reads every day, such as a docketing address. Missed deadlines usually start with one full inbox.
Dated: ______________
+sign lawyer | {lawyer}, {bar}
[kind=swap] +sign leaving | {old}
[kind=swap] +sign client | {client}
+served
`;
