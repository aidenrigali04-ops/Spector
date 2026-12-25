export default String.raw`
slug: identity-theft-letter
title: Letter after *identity theft*
name: Identity theft letter
also: fraudulent account letter, identity theft dispute letter, account opened in my name, ID theft affidavit letter, block fraudulent information letter
use: Tells a company or a credit bureau that an account isn't yours, and what the law makes them do about it.
kind: letter
area: bankruptcy
when: Someone opened an account, took a loan or ran up a bill in your name.
not: It's one strange charge on a card of your own. Use the [billing-error-letter].
sign: You. First make an Identity Theft Report at IdentityTheft.gov, which is free, and enclose it.
state: Freeze your credit | at all three bureaus, today. It's free, and it stops new accounts.
state: A police report | isn't always needed, but some companies ask for one. Your local police will take it.
law: Bureaus must block it within four business days | 15 U.S.C. § 1681c-2 | https://www.law.cornell.edu/uscode/text/15/1681c-2
law: Companies must send you the thief's paperwork | 15 U.S.C. § 1681g(e) | https://www.law.cornell.edu/uscode/text/15/1681g
law: Companies must stop reporting it | 15 U.S.C. § 1681s-2(a)(6) | https://www.law.cornell.edu/uscode/text/15/1681s-2
law: Fraud alerts and freezes | 15 U.S.C. § 1681c-1 | https://www.law.cornell.edu/uscode/text/15/1681c-1
law: Make your report here | IdentityTheft.gov | https://www.identitytheft.gov/
q: What do I do first? | Call the company's fraud line and close the account. Then freeze your credit, make the report, and send these letters.
q: It was a relative. Do I have to report them? | That's your choice, and it's a hard one. But without a report, most companies will say that the debt is yours.
with: credit-dispute-letter, debt-validation-letter, billing-error-letter
---
@ You
me: Your name and address | Priscilla Osei\n8 Harbor View Road\nPortland, ME 04101 | lines
signer: Your full name | Priscilla Osei
date: Date | 2027-09-20 | date
@ Who you're writing to
who? Who is it | *company: The company with the account | bureau: A credit bureau
to: Name and address | Granite Peak Finance, Inc.\nFraud Department\nP.O. Box 5190\nManchester, NH 03108 | lines
@ What happened
account: The account that isn't yours | a personal loan of $4,800, account ending 2264, opened on June 12, 2027 | long
found: How you found out | A collector called me on September 14 about a loan that I never took. | long
report: Number of your Identity Theft Report | 118230457
police? Is there a police report? | *no: No | yes: Yes
filed: Police department and report number | Portland Police, no. 27-091544
---
{me}
{date}
**By certified mail**
{to}
**Identity theft: {account}**
To whom it may concern:
**Someone used my name without my permission. This isn't mine: {account}.** I didn't open it, use it, or get anything from it. {found}
My Identity Theft Report from the Federal Trade Commission, no. {report}, is enclosed{police=yes:, with a report from {filed}}. So is a copy of my identification.
[who=company] ### Please do this
[who=company] - Close the account now, and stop all collection.
[who=company] - Take it off my name, and confirm in writing that I don't owe anything.
[who=company] - Stop reporting it to the credit bureaus, and tell them to delete it. You may not go on reporting it after you've received this report (15 U.S.C. § 1681s-2(a)(6)).
[who=company] - Don't sell the debt or send it to a collector.
[who=company] - **Send me copies of the application and of every transaction.** Under 15 U.S.C. § 1681g(e), you have 30 days, and you can't charge me.
[who=bureau] ### Please do this
[who=bureau] - **Block this account from my file within four business days**, as 15 U.S.C. § 1681c-2 says.
[who=bureau] - Tell the company that reported it that it came from identity theft.
[who=bureau] - Remove every inquiry that came from it.
[who=bureau] - Put an extended fraud alert on my file for seven years.
[who=bureau] - Send me a corrected report, free.
> {who=company:Ask for the application. It often shows the address, the phone or the email that the thief used, and the police will want that.}{who=bureau:Write to all three. They don't always tell each other.}
Please answer in writing, to the address above. I'm keeping a copy of this letter.
Sincerely,
+sign me | {signer}
Enclosed: Identity Theft Report, and a copy of my identification
`;
