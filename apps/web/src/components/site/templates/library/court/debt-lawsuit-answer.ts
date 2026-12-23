export default String.raw`
slug: debt-lawsuit-answer
title: Answer to a *debt collection* lawsuit
name: Answer to a debt collection lawsuit
also: answer to credit card lawsuit, answer to summons for debt, debt collection answer form, sued by a debt collector, response to debt lawsuit, Midland or Portfolio Recovery lawsuit answer
use: Answers a lawsuit over a credit card, loan or medical bill, so that you don't lose without a hearing.
kind: court
area: bankruptcy
when: You've been handed a summons and complaint about a debt, in a state court.
not: You've only had letters or calls. Use the [debt-validation-letter].
not: The case is in federal court about something else. Use the [answer].
sign: You. File it with the court, and send a copy to the collector's lawyer, **before the deadline on the summons**.
state: California | gives 30 days, and has a form of its own, PLD-C-010.
state: Texas | wants it by 10 a.m. on the Monday after 20 days have passed. In justice court it's 14 days.
state: New York | gives 20 days if the papers were handed to you, and 30 if they came another way. Its courts have a fill-in form.
law: What a collector can't say or do | 15 U.S.C. § 1692e | https://www.law.cornell.edu/uscode/text/15/1692e
law: How long you have to sue a collector, and what for | 15 U.S.C. § 1692k | https://www.law.cornell.edu/uscode/text/15/1692k
q: What if I really do owe it? | Answer anyway. They still have to prove that they own the debt and that the amount is right, and people who answer usually settle for less.
q: What happens if I ignore it? | The collector wins without proving anything. Then it can go after wages and bank accounts, often for ten years or more.
q: Does it cost money to answer? | Some courts charge a fee. Ask the clerk for a fee waiver if you're on benefits or a low income.
q: How old is too old? | Most states give collectors three to six years from your last payment. An old debt isn't gone, but you win if you say so in your answer. If you don't say it, you lose the point.
with: debt-validation-letter, debt-settlement-agreement, payment-plan, set-aside-default
---
@ The case
court: Court, as the summons says it | Justice Court, Precinct 5, Travis County, Texas
case_no: Case number | J5-CV-27-103344
plaintiff: Who's suing | Lakemont Receivables, LLC
defendant: Your name, as the papers have it | Renee Dalton
got: Date you got the papers | 2027-03-02 | date
@ Answering each paragraph
admit: Paragraph numbers that are true | 1 and 2
deny: Paragraph numbers that are wrong | 4, 5, 6 and 7
unsure: Paragraph numbers you can't know about | 3
@ Your defenses
own? Do they own the debt? | *doubt: They haven't shown it | yes: Yes
old? Is it too old? | *old: Yes, or it may be | no: No
last: Last payment, as well as you remember | 2021-05-15 | date
amount? Is the amount right? | *wrong: No, or I can't tell | right: Yes
wrong: What's wrong with the amount | It adds $1,140 in fees and interest that no agreement I've seen allows. | long
else: Anything else | I paid $400 on this account on April 3, 2021, and it isn't counted. | long
@ You
address: Your address, phone and email | 2208 Elmont Drive, Apartment 6, Austin, TX 78741\n(555) 010-0162\nrenee.dalton@mail.example | lines
served_to: Who you're sending a copy to | Kessler Group, PC, lawyers for Lakemont Receivables, LLC
served_on: Date you send it | 2027-03-12 | date
served_how? How you send it | *mail: By mail | hand: By hand | ecf: Through the court's e-filing system
---
+caption Defendant's answer
I'm {defendant}, the defendant, and I'm representing myself. I got the papers on {got}. This is my answer.
### Answers
**I deny everything in the complaint that I don't clearly admit here.**
a) I admit paragraphs {admit}.
b) I deny paragraphs {deny}.
c) I don't know enough to admit or deny paragraphs {unsure}, so I deny them.
> Admit only plain facts, such as your name and address. Leave out "I couldn't pay because I lost my job." It isn't a defense, and it admits the debt.
### Defenses
[own=doubt] - **The plaintiff hasn't shown that it owns this debt.** I never did business with it. I ask it to prove each sale of the account, from the first lender to itself.
[old=old] - **It's too late to sue.** My last payment was on or about {last}, and the time the law gives to sue on this debt has run out.
[amount=wrong] - **The amount is wrong.** {wrong}
[else?] - {else}
- The complaint doesn't have the agreement, the statements or the payment history that would prove what it says.
> "Statute of limitations" is the name for the second one. It's the strongest defense there is, and only works if it's in your answer.
### What I'm asking for
I ask the court to dismiss this case, or to make the plaintiff prove every part of it at a trial, and to give me my costs and anything else that's fair.
Dated: ______________
+sign defendant | {defendant}
{address}
### Certificate of service
On {served_on} I sent a copy of this answer to {served_to} {served_how=mail:by first-class mail}{served_how=hand:by hand}{served_how=ecf:through the court's electronic filing system}.
+sign defendant | {defendant}
> Take two copies to the clerk and ask for one back with a stamp. The stamp is your proof.
`;
