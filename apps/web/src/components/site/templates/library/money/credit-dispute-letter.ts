export default String.raw`
slug: credit-dispute-letter
title: Fix a mistake on your *credit report*
name: Credit report dispute letter
also: credit bureau dispute letter, 609 letter, dispute credit report error, Equifax dispute letter, Experian dispute letter, TransUnion dispute letter, remove collection from credit report
use: Tells a credit bureau exactly what's wrong and shows the proof, which starts a 30-day clock.
kind: letter
area: bankruptcy
when: You've read your report, and something in it is wrong, not yours, or too old to be there.
not: Someone opened accounts in your name. Start with the [identity-theft-letter].
sign: You. Send one to each bureau that shows the mistake, and one to the company that reported it.
state: Free reports | come from AnnualCreditReport.com, the only site that federal law stands behind. You don't have to pay anyone to fix a mistake.
state: Most bad marks | have to come off after seven years, and bankruptcies after ten.
law: They have 30 days to look into it | 15 U.S.C. § 1681i | https://www.law.cornell.edu/uscode/text/15/1681i
law: What the company that reported it has to do | 15 U.S.C. § 1681s-2(b) | https://www.law.cornell.edu/uscode/text/15/1681s-2
law: How long bad marks can stay | 15 U.S.C. § 1681c | https://www.law.cornell.edu/uscode/text/15/1681c
law: How to reach each bureau | CFPB, How to dispute an error | https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/
q: What's a "609 letter"? | A myth, mostly. Section 609 is about getting your file, and no magic letter erases a debt that's real. A plain letter with proof works better.
q: What if they say that it's been verified? | Ask how they checked it, add a 100-word statement to your file, and complain to the CFPB. After that, a consumer lawyer may take the case for free, because the other side pays if you win.
with: identity-theft-letter, debt-validation-letter, billing-error-letter, paid-in-full-letter
---
@ You
me: Your name and address | Jerome Whitfield\n26 Alder Court\nDover, DE 19901 | lines
signer: Your full name | Jerome Whitfield
born: Date of birth | 1988-07-11 | date
last4: Last four digits of your Social Security number | 4410
date: Date | 2027-08-02 | date
@ Who you're writing to
bureau? Which bureau | equifax: Equifax | *experian: Experian | transunion: TransUnion | company: The company that reported it
to: Its address for disputes | Attention: Consumer disputes\nUse the address on its website or on your report | lines | It changes now and then, so check
number: Report number, and its date | 0417-22-8860, July 27, 2027
@ What's wrong
item1: First mistake: the account | Bayside Family Dental, account ending 3391, shown as "in collections, $1,200"
why1? What's wrong with it | *paid: I paid it | mine: It isn't mine | amount: The amount or a date is wrong | old: It's too old | twice: It's listed twice
fix1: Say it in your own words | I paid the last of it on May 2, 2027. The dentist's letter that says "paid in full" is enclosed. | long
more? Is there another mistake? | *no: No | yes: Yes
item2: Second mistake: the account | Hartwell Department Stores, account ending 7702
fix2: Say what's wrong with this one | This account belongs to my father, who has the same name. | long
proof: What you're enclosing | The page of the report, with the mistake circled\nThe dentist's letter of May 10, 2027\nA copy of my driver's license and a utility bill, to show who I am | lines
---
{me}
{date}
**By certified mail**
{bureau=equifax:Equifax}{bureau=experian:Experian}{bureau=transunion:TransUnion}{bureau=company:Credit reporting disputes} // {to}
**Please correct my credit report**
To whom it may concern:
{bureau=company:You're reporting something about me that's wrong.}{bureau!=company:There's a mistake in my report no. {number}.} Please look into it and fix it.
### What's wrong
**{item1}**
{why1=paid:This has been paid.}{why1=mine:This isn't mine.}{why1=amount:This isn't right.}{why1=old:This is too old to be on my report.}{why1=twice:This is the same debt, listed twice.} {fix1}
[more=yes] **{item2}**
[more=yes] {fix2}
> One mistake, one short paragraph, one piece of proof. Long letters copied from the internet get marked "frivolous" and set aside.
### What I'm asking
Please correct or delete {more=yes:both}{more=no:it}. {bureau!=company:Under 15 U.S.C. § 1681i, you have 30 days to investigate, and must send my proof on to the company that reported it. Then please send me the result in writing, with a free copy of my report if anything changes.}{bureau=company:Then tell every credit bureau that you report to, and tell me in writing what you did.}
If you decide that it's right as it is, please tell me how you checked, and who you asked.
### Enclosed
- {proof}
To help you find my file: I was born on {born}, and the last four digits of my Social Security number are {last4}.
> Send copies, never originals. Don't write your whole Social Security number in a letter unless the bureau says it needs it.
Sincerely,
+sign me | {signer}
`;
