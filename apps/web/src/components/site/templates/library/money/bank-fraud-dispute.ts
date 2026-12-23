export default String.raw`
slug: bank-fraud-dispute
title: *Fraud* dispute letter to a bank
name: Fraud dispute letter to a bank
also: unauthorized transfer dispute letter, Zelle fraud dispute, debit card fraud letter, Reg E dispute letter, stolen money from bank account, Cash App or Venmo fraud letter, bank error letter
use: Makes a bank or payment app look into money taken from your account, and put it back while it does.
kind: letter
area: bankruptcy
when: Money left your bank account or app and you didn't send it.
not: It's a wrong charge on a credit card. Use the [billing-error-letter]: different rules, better protection.
not: Someone has opened accounts in your name. Start with the [identity-theft-letter].
sign: You. Call first, today, then send this so that there's a record.
state: Some states | give more time or more protection than federal law. Your state's attorney general can tell you.
law: What you can lose, and by when | 12 C.F.R. § 1005.6 | https://www.law.cornell.edu/cfr/text/12/1005.6
law: How the bank must look into it | 12 C.F.R. § 1005.11 | https://www.law.cornell.edu/cfr/text/12/1005.11
law: The act behind both | 15 U.S.C. § 1693g | https://www.law.cornell.edu/uscode/text/15/1693g
q: How much can I lose? | Up to $50 if you tell the bank within two business days of learning that your card or code was stolen. Up to $500 after that. More, if you wait over 60 days from the statement that shows it.
q: I sent the money myself, to a scammer. Does this work? | Often not, because you pressed send. But if they tricked you out of a password or code and sent it themselves, the law calls that unauthorized. Say exactly who pressed the button.
q: Must they give the money back while they look? | If they need more than 10 business days, usually yes, for the time being. They get up to 45 days, and 90 in some cases.
with: billing-error-letter, identity-theft-letter, stop-payments-letter, credit-dispute-letter
---
@ You
me: Your name | Leonard Fisk
my_address: Your address, phone and email | 60 Garnet Street\nPueblo, CO 81003\n(555) 010-0155\nleonard.fisk@mail.example | lines
date: Date | 2027-04-07 | date
@ The bank
bank: Bank or app | Frontier Plains Bank
bank_address: Its address for disputes | Electronic Transfer Disputes\nPO Box 2210\nDenver, CO 80201 | lines
last: Last four digits of the account | 3390
@ What was taken
taken: Each transfer: date, amount and where it went | April 3, 2027: $950 by Zelle to "K. Mora"\nApril 3, 2027: $640 by debit card at an electronics website | lines
total: Total | 1590 | money
found: Date you found out | 2027-04-04 | date
called: Date you called, who you spoke to, and any number they gave | April 5, 2027, Dana in the fraud department, case 77-20418 | long
how? What you think happened | *stolen: Someone got my card, phone or password | trick: Someone tricked me out of a code | unsure: I don't know
story: What happened, in a few sentences | My phone stopped working on the evening of April 2. The next day a stranger was using my number. I didn't make, allow or gain from either transfer. | long
---
{me}
{my_address}
{date}
{bank}
{bank_address}
**Notice of unauthorized transfers from the account ending in {last}**
To whom it may concern:
**I didn't make or allow these transfers, and I got nothing from them:**
- {taken}
The total is {total}. I found out on {found}, and called on {called}.
> Dates decide how much you can lose. Put them in even if you've said them on the phone.
**What happened.** {how=stolen:Someone got hold of my card, phone or password without my permission. }{how=trick:Someone lied to me to get a code or password, and then made the transfers themselves. }{how=unsure:I don't know how it was done. }{story}
> {how=trick:Be exact about who made the transfer. If the thief did, it's unauthorized under federal rules, even though you were tricked into helping.}{how!=trick:Stick to what you know. A guess that turns out wrong gives the bank a reason to say no.}
### What I'm asking for
This is a notice of error under the Electronic Fund Transfer Act and Regulation E, 12 C.F.R. § 1005.11. Please:
- look into it and tell me the result within 10 business days
- if you need longer, put {total} back in my account while you look
- return any fees this caused
- block the card and log-ins that were used, and send me new ones
- if you say no, send me the papers you relied on, as the rule lets me ask
I've filed, or will file, reports with the police and at IdentityTheft.gov, and I'm attaching what I have.
> No luck? Complain to the Consumer Financial Protection Bureau at consumerfinance.gov/complaint. Banks answer those.
Sincerely,
+sign account_holder | {me}
`;
