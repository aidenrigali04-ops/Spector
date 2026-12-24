export default String.raw`
slug: lender-hardship-letter
title: *Hardship* letter to a lender
name: Hardship letter to a lender
also: mortgage hardship letter, loan modification letter, forbearance request letter, credit card hardship letter, hardship letter for foreclosure, request to lower payments
use: Asks a bank or lender for lower payments, a pause or a new deal, before or after you've fallen behind.
kind: letter
area: bankruptcy
when: Your income has dropped, and you can pay something but not all of it.
not: A collector you've never dealt with is calling. Use the [debt-validation-letter] first.
not: You have a sale date for your home. Call a housing counselor and a lawyer today, then send this.
sign: Everyone whose name is on the loan.
state: Many states | have a mediation program for people facing foreclosure. Ask your court clerk or a housing counselor.
law: What a mortgage company must do when you apply for help | 12 C.F.R. § 1024.41 | https://www.law.cornell.edu/cfr/text/12/1024.41
law: Free housing counselors, approved by the government | Consumer Financial Protection Bureau | https://www.consumerfinance.gov/find-a-housing-counselor/
q: Should I stop paying so they'll take me seriously? | No. That damages your credit and starts the clock on a foreclosure. Many lenders will help you before you miss a payment.
q: Does anyone charge for this help? | Housing counselors approved by the government are free. Anyone who wants money up front to save your home is breaking the law in most cases.
q: How long do they have to answer? | A mortgage company that gets a complete application more than 37 days before a foreclosure sale generally has 30 days, and can't hold the sale in the meantime.
with: payment-plan, debt-settlement-agreement, debt-validation-letter, stop-payments-letter
---
@ You
me: Your name | Ernest and Pilar Whitaker
my_address: Your address, phone and email | 903 Delmar Street\nToledo, OH 43605\n(555) 010-0183\npwhitaker@mail.example | lines
date: Date | 2027-02-10 | date
@ The loan
lender: Lender or servicer | Great Lakes Home Lending
lender_address: Its address for hardship requests | Loss Mitigation Department\nPO Box 9400\nCleveland, OH 44101 | lines
number: Loan or account number | 4410028837
kind? What it is | *home: A mortgage | card: A credit card | other: A car or another loan
pay: Payment now, each month | 1385 | money
behind: How far behind you are, or "not behind" | one payment behind, since January | long
@ What happened
why: What happened, and when | Ernest's plant cut his shift on November 4, 2026, and his pay fell from $4,900 a month to $3,100. | long
next: What will change, and when | He starts a new job at $4,600 a month on May 3, 2027. The offer letter is attached. | long
@ The money, each month
in: What comes in | 4350 | money
out: What goes out, without this payment | 3480 | money
can: What you can pay for now | 850 | money
want: What you're asking for | payments of $850 for four months, with the difference added to the end of the loan, and no late fees | long
---
{me}
{my_address}
{date}
{lender}
{lender_address}
**Request for help with {kind=home:mortgage}{kind=card:credit card}{kind=other:loan} number {number}**
To whom it may concern:
We want to keep up with this debt, and right now we can't pay all of it. We're asking for {want}.
> Say what you want in the first paragraph. The person reading has 40 of these to get through.
**What happened.** {why}
**Where we are.** We're {behind}. The payment is {pay} a month.
**What will change.** {next}
### Our budget each month
|| What | Amount |
| Comes in | {in} |
| Goes out, without this payment | {out} |
| What we can pay now | {can} |
> Offer a number you can meet even in a bad month. Missing the new payment is worse than asking for a lower one.
We've attached pay stubs, two months of bank statements and our last tax return.
[kind=home] Please treat this as a request for every kind of help you offer, and tell us in writing within five business days if anything is missing. Please don't start or go on with a foreclosure while you look at it. Tell us the name and direct number of the person handling it.
[kind!=home] Please tell us in writing what you decide, stop late fees while you do, and say how you'll report the account to the credit bureaus.
This isn't an admission that every charge on the account is right. Thank you for reading this.
Sincerely,
+sign borrower | {me}
`;
