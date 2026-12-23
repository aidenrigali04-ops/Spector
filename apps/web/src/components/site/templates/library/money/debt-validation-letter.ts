export default String.raw`
slug: debt-validation-letter
title: Letter that says *prove it*
name: Debt validation letter
also: debt verification letter, dispute debt letter, validation of debt request, letter to collection agency, debt dispute letter FDCPA
use: Makes a debt collector stop until it shows that the debt is real, that it's yours, and that the amount is right.
kind: letter
area: bankruptcy
when: A collector has written or called about a debt that you don't recognize, or whose amount looks wrong.
not: The debt is wrong on your credit report. Send the [credit-dispute-letter] as well. If you only want quiet, use the [stop-contact-letter].
sign: You. Send it within 30 days after you got the collector's notice, by certified mail.
state: Massachusetts, New York City, California and others | make collectors show more than federal law does.
state: Old debts | a collector can't sue you, or threaten to, once your state's time limit has passed. In many states, paying a little or promising to pay starts it again.
law: Your 30 days, and what stops when you write | 15 U.S.C. § 1692g(b) | https://www.law.cornell.edu/uscode/text/15/1692g
law: What the collector's notice must show | 12 C.F.R. § 1006.34 | https://www.law.cornell.edu/cfr/text/12/1006.34
law: What happens when you dispute it | 12 C.F.R. § 1006.38 | https://www.law.cornell.edu/cfr/text/12/1006.38
law: No suing over a debt that's too old | 12 C.F.R. § 1006.26 | https://www.law.cornell.edu/cfr/text/12/1006.26
q: What if I'm past the 30 days? | Send it anyway. They don't have to stop, but many do, and they have to tell the credit bureaus that you dispute it.
q: Does this work with the store or bank itself? | No, these rules are for collectors and companies that buy debts. But the letter still puts your question on record.
with: stop-contact-letter, credit-dispute-letter, debt-settlement-agreement, identity-theft-letter
---
@ You
me: Your name and address | Danielle Prewitt\n1405 Neil Avenue, Apartment 3\nColumbus, OH 43201 | lines
signer: Your full name | Danielle Prewitt
date: Date | 2027-02-08 | date
@ The collector
to: Name and address | Lakeshore Recovery Partners, LLC\nP.O. Box 8841\nCleveland, OH 44101 | lines
ref: Their reference number | LRP-5520381
got: Day you got their notice | 2027-01-29 | date
@ The debt
says: What they say you owe | 6480 | money
who: Who they say it was first owed to | Hartwell Department Stores
why? Why you dispute it | *unknown: You don't recognize it | amount: The amount is wrong | paid: You already paid it | old: It's very old | notme: It isn't yours
paid: When and how you paid | I paid it in full on June 3, 2024, by check no. 2281. A copy is enclosed. | long
amount: What's wrong with the amount | My last statement showed $3,912.40, and nobody has told me where the rest comes from. | long
---
{me}
{date}
**By certified mail**
{to}
**Your reference {ref}: I dispute this debt**
To whom it may concern:
I got your notice on {got}. You say that I owe {says}, first owed to {who}. **I dispute it, all of it**, under 15 U.S.C. § 1692g.
{why=unknown:I don't recognize this debt.}{why=amount:{amount}}{why=paid:{paid}}{why=old:If this debt is real at all, it's very old, and I believe that the time to sue over it has passed.}{why=notme:This debt isn't mine. Someone may have used my name, or you have the wrong person.}
> Don't write "my debt," don't explain why you couldn't pay, and don't send a few dollars to show good faith. Any of those can hurt you.
### Please send me
- the name and address of the company that the debt was first owed to
- a copy of the agreement, or whatever shows that I'm the one who owes it
- how you got to {says}: the amount at the start, and every charge, interest and payment since
- proof that you own the debt, or have been asked to collect it
- the date of the last payment, and the date when you think it went unpaid
- your license number, if my state needs one
### Until you do
The law says that **you must stop collecting until you've mailed me the verification.** That includes calls, letters, and hiring anyone else to do it. If you've told a credit bureau about this debt, or do so later, tell it that I dispute it.
Please write to me at the address above. Don't call me, my family or my work.
Nothing in this letter means that I owe this, or promises to pay it.
Sincerely,
+sign me | {signer}
`;
