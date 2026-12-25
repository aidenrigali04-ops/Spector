export default String.raw`
slug: inheritance-disclaimer
title: Turning down an *inheritance*
name: Inheritance disclaimer
also: disclaimer of inheritance, qualified disclaimer, refuse an inheritance, renounce inheritance, disclaim inheritance form
use: Lets something you'd inherit pass to the next person in line, as if you had died first.
kind: record
area: estate-planning
when: You don't need it and the next person does, or it would push up your own estate.
not: You want to choose who gets it. You can't. Take it, then make a gift, and ask about gift tax.
not: You owe back taxes or child support, get Medicaid, or are bankrupt. Talk to a lawyer first.
sign: You, in front of a notary, **within nine months of the death and before you've touched any of it**. Deliver it to the executor or the bank.
state: Most states | have their own rules for delivery, and for recording it when land is involved.
state: Under 18, or unable to decide? | A court usually has to approve.
law: The four conditions, and the nine months | 26 U.S.C. § 2518 | https://www.law.cornell.edu/uscode/text/26/2518
law: One state's rules | Fla. Stat. § 739.104 | https://m.flsenate.gov/Statutes/739.104
law: Turning it down doesn't stop a federal tax lien | Drye v. United States, 528 U.S. 49 (1999) | https://www.law.cornell.edu/supct/html/98-1101.ZS.html
q: Can I turn down only part? | Yes: a share, a sum, or one account and not another. Say exactly which.
q: Who gets it instead? | Whoever would get it if you'd died before the person who left it. Read the will or the beneficiary form first, and be sure you like the answer.
q: Can I change my mind? | No. Once it's delivered, it's final.
with: executor-letter, beneficiary-receipt, last-will
---
@ You
me: Your full name | Caroline Beaumont
address: Your address | 77 Tradd Street, Charleston, SC 29401 | long
rel: How you're related to the person who died | daughter
@ The person who died
dead: Full name | Eugene Beaumont
died: Date of death | 2027-05-20 | date
@ What you're turning down
how: How it comes to you | under his will dated March 3, 2024
what? What you're turning down | all: Everything that would come to me | *part: Only part of it
part: The part you're turning down | the brokerage account at Lowcountry Securities ending 5561, and everything it has earned since he died | long
@ Delivery
to: Who you're giving this to | Philip Beaumont, Executor of the Estate of Eugene Beaumont
date: Date | 2027-10-08 | date
---
# Disclaimer of an inheritance
I, **{me}**, of {address}, am the {rel} of {dead}, who died on {died}.
## What I'm turning down {#what}
I'd receive property {how}. **I refuse, for good and without conditions, {what=all:everything that would come to me that way, and anything else I'd inherit from {dead}}{what=part:this: {part}}.**
[what=part] I'm keeping my right to everything else that comes to me.
## What I swear to {#facts}
a) I haven't accepted, used, sold, borrowed against or received any benefit from it.
b) Nobody has paid me or promised me anything for doing this.
c) I'm not choosing who gets it instead. It goes where the will, the beneficiary form or the law sends it, as if I had died before {dead}.
d) I'm at least 18, and I'm not bankrupt.
e) No more than nine months have passed since {died}.
> Even one dividend moved to your own account can undo this. Don't cash, sign or spend anything from it first.
## What I want the law to do with it {#law}
I mean this as a qualified disclaimer under section 2518 of the Internal Revenue Code, and as a disclaimer under state law. I know I can't take it back.
## Delivery {#delivery}
I'm delivering this to {to} on {date}, and keeping proof. If it covers land, I'll also have it recorded in the county where the land is.
+sign person | {me}
+notary {me}
### Received
I received the original of this on ______________.
+sign receiver | {to}
`;
