export default String.raw`
slug: stop-payments-letter
title: Letter to *stop* automatic payments
name: Letter to stop automatic payments
also: stop payment letter, revoke ACH authorization letter, cancel automatic withdrawal, stop payday loan withdrawals, cancel auto pay letter, stop recurring debit
use: Ends a company's permission to take money from your account, and tells your bank to block it.
kind: letter
area: bankruptcy
when: A company keeps taking money, and you want it to stop.
not: You want to end the contract too, such as a gym. Send the [cancel-membership] as well.
not: The money's gone and you never agreed to it. Use the [bank-fraud-dispute].
sign: You. Get it to the bank **at least three business days** before the next payment.
state: Every state | follows the same federal rule for bank accounts. Payday lenders have extra limits in many of them.
law: Your right to stop a payment | 12 C.F.R. § 1005.10(c) | https://www.law.cornell.edu/cfr/text/12/1005.10
law: A lender can't make automatic payments a condition of a loan | 15 U.S.C. § 1693k | https://www.law.cornell.edu/uscode/text/15/1693k
q: Do I still owe the money? | Yes, if you owed it before. This only changes how it's paid. Agree on another way, or they may send it to a collector.
q: Will the bank charge me? | Often, about $30 for a stop. Ask what it covers: one payment, or all of them from that company.
q: What if they take it anyway? | Tell the bank within 60 days that it was unauthorized. It has to give the money back.
with: bank-fraud-dispute, cancel-membership, payment-plan, lender-hardship-letter
---
@ You
me: Your name | Shauna Pickett
my_address: Your address, phone and email | 1180 Tulip Street\nMemphis, TN 38104\n(555) 010-0138\nshauna.pickett@mail.example | lines
date: Date | 2027-05-06 | date
@ Who it's to
to? Which letter this is | *bank: To my bank | company: To the company taking the money
bank: Bank | Delta River Bank
bank_address: Bank's address | 88 Union Avenue\nMemphis, TN 38103 | lines
last: Last four digits of the account | 7715
company: Company taking the money | QuickBridge Lending
company_address: Company's address | PO Box 5560\nWilmington, DE 19808 | lines
@ The payments
sum: Amount taken each time | $186.40
when: When it's taken | every other Friday
next: Next payment is due | 2027-05-14 | date
ref: Your account number with the company | QB-300918
---
{me}
{my_address}
{date}
[to=bank] {bank}
[to=bank] {bank_address}
[to=company] {company}
[to=company] {company_address}
**{to=bank:Stop payment order, and notice that permission has ended}{to=company:I'm ending my permission for automatic payments}**
To whom it may concern:
[to=bank] **Please stop every future payment to {company} from my account ending in {last}.** It takes {sum} {when}. The next one is due on {next}.
[to=bank] I've told {company} in writing that it no longer has my permission. Any payment it takes after today is unauthorized. If one gets through, please return the money, as Regulation E says.
[to=bank] Please tell me in writing that you've done this, what it costs, and how long it lasts.
[to=company] **You no longer have my permission to take money from my account**, or to send a charge to my bank for account {ref}. That's from today, and covers the {sum} you take {when}, and the one due on {next}.
[to=company] I'm not saying that I don't owe you anything. Please send me a bill showing the balance, and tell me how else I can pay.
[to=company] If you take a payment after getting this, I'll ask my bank for it back, and complain to the Consumer Financial Protection Bureau.
> {to=bank:You can do this by phone too. The bank may ask for it in writing within 14 days, so send this either way.}{to=company:Send this one and the bank's on the same day. Switch the choice on the left to get the other letter.}
> Keep a copy, and watch the account for two months.
Sincerely,
+sign account_holder | {me}
`;
