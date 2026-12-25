export default String.raw`
slug: stop-contact-letter
title: Tell a debt collector to *stop*
name: Stop contact letter to a debt collector
also: cease and desist letter debt collector, stop calling letter, FDCPA cease communication letter, collection harassment letter, do not call at work letter
use: Ends the calls. After this letter a collector may write only to say that it's done, or what it will do next.
kind: letter
area: bankruptcy
when: The calls won't stop, or they come at work, at night or to your family.
not: You think that you don't owe it. Send the [debt-validation-letter] first, while your 30 days last.
sign: You. Keep the mail receipt, because that's your proof of the date.
state: Some states | give you the same right against the bank or store itself, not only against collectors.
law: They must stop when you say so in writing | 15 U.S.C. § 1692c(c) | https://www.law.cornell.edu/uscode/text/15/1692c
law: Your hours, your work, your lawyer | 12 C.F.R. § 1006.6 | https://www.law.cornell.edu/cfr/text/12/1006.6
law: What it can cost them if they don't | 15 U.S.C. § 1692k | https://www.law.cornell.edu/uscode/text/15/1692k
q: Does the debt go away? | No. They can still sue you, and if that's the only way left to reach you, some do. If court papers come, answer them in time.
q: What if they call again? | Write down the date, the time and the words. You can sue within a year, and win up to $1,000 plus your losses and your lawyer's fees.
with: debt-validation-letter, debt-settlement-agreement, credit-dispute-letter
---
@ You
me: Your name and address | Danielle Prewitt\n1405 Neil Avenue, Apartment 3\nColumbus, OH 43201 | lines
signer: Your full name | Danielle Prewitt
date: Date | 2027-03-01 | date
@ The collector
to: Name and address | Lakeshore Recovery Partners, LLC\nP.O. Box 8841\nCleveland, OH 44101 | lines
ref: Their reference number | LRP-5520381
@ What should stop
stop? What do you want? | *all: No contact at all | some: Only by mail | lawyer: They should talk to my lawyer
lawyer: Your lawyer, and how to reach them | Simone Achebe, Achebe Consumer Law, (555) 010-0155, simone@achebelaw.example | long
bad? Have they broken the rules already? | *yes: Yes | no: No
what: What they did, with dates | Called my work on February 16 and 18, after I said that my employer doesn't allow it.\nCalled at 6:40 in the morning on February 20.\nTold my sister on February 21 that I owe money. | lines
---
{me}
{date}
**By certified mail**
{to}
**Your reference {ref}: {stop=all:stop contacting me}{stop=some:write to me, and don't call}{stop=lawyer:contact my lawyer, not me}**
To whom it may concern:
[stop=all] **Stop contacting me about this debt**, in every way: calls, letters, texts, emails, messages on social media, and visits. Under 15 U.S.C. § 1692c(c), once you have this letter you may write to me only to say that you're stopping, or that you're going to do something specific.
[stop=some] **Don't call or text me about this debt, at any number, at home or at work.** Phone calls are inconvenient for me at every hour. Write to me by mail, at the address above.
[stop=lawyer] **I have a lawyer for this debt: {lawyer}.** Under 15 U.S.C. § 1692c(a)(2), you must talk to my lawyer, and not to me.
> {stop=all:This is the strongest version, and it has a price: you may hear nothing more until a lawsuit. If you're hoping to make a deal, choose mail only.}{stop=some:This keeps the door open for an offer, in writing, where you can read it twice.}{stop=lawyer:It only works if the lawyer has really agreed to help you with this debt.}
Also:
- Don't contact my family, my friends, my neighbors or my employer about it.
- If you give or sell this debt to someone else, send this letter with it.
[bad=yes] ### What you've done so far
[bad=yes] - {what}
[bad=yes] I believe that this broke the Fair Debt Collection Practices Act. I'm keeping a record, and I haven't given up any claim.
Nothing in this letter means that I owe this debt, or promises to pay it.
Sincerely,
+sign me | {signer}
`;
