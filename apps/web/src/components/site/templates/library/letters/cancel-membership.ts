export default String.raw`
slug: cancel-membership
title: *Cancel* a membership
name: Cancellation letter for a gym or subscription
also: gym cancellation letter, cancel subscription letter, stop recurring charges letter, revoke authorization to debit account, membership cancellation letter, cancel auto renewal
use: Ends a gym membership or a subscription in writing, and takes back your permission to charge your card or bank.
kind: letter
area: business
when: The cancel button doesn't work, the gym wants you to come in, or the charges keep coming.
not: You want money back for something that went wrong. Use the [refund-demand].
sign: Whoever signed up. Send it in a way that proves the day it arrived.
state: New York and Florida | give you three business days to change your mind about a gym contract.
state: New York | also lets you out if you move more than 25 miles away, or can't use the gym for more than three months because of your health.
state: Florida | also lets you out if the gym closes or moves more than 5 miles, or if you can no longer use it for your health.
state: California | if you signed up online, you have to be able to cancel online.
state: Everywhere | companies that sign you up online must give you a simple way to stop the charges.
law: Online sign-ups: a simple way to stop | 15 U.S.C. § 8403 | https://www.law.cornell.edu/uscode/text/15/8403
law: Stopping automatic payments at your bank | 12 C.F.R. § 1005.10(c) | https://www.law.cornell.edu/cfr/text/12/1005.10
law: Florida gyms | Fla. Stat. § 501.017 | https://m.flsenate.gov/Statutes/501.017
law: New York gyms | N.Y. Gen. Bus. Law § 624 | https://newyork.public.law/laws/n.y._general_business_law_section_624
law: California renewals | Cal. Bus. & Prof. Code § 17602 | https://california.public.law/codes/business_and_professions_code_section_17602
q: Can I just block the card? | You can, but if you still owe under the contract, they may send it to a collector. Cancel first, then block.
q: They're still charging me. What now? | Tell your bank to stop the payment at least three business days before the next one. If it's a credit card, dispute the charge as a [billing-error-letter].
q: Do I owe the rest of the year? | Look for the words "early termination" in the contract. If you're moving, ill or injured, many states let you out.
with: refund-demand, billing-error-letter, arbitration-opt-out, demand-for-payment
---
@ You
me: Your name and address | Bianca Torres\n815 Magnolia Avenue\nJacksonville, FL 32207 | lines
signer: Who signs | Bianca Torres
date: Date | 2027-02-01 | date
@ The company
to: Name and address | Ironwood Fitness, LLC\nMember Services\n3300 Beach Boulevard\nJacksonville, FL 32207 | lines
number: Member or account number, and the email you used | IF-20418, bianca.torres@mail.example
@ What you're ending
kind? What is it? | *gym: A gym or a club | sub: A subscription
since: When you joined | 2026-04-12 | date
fee: What they charge | 59.99 | money
every: How often | on the 12th of each month
@ Why
why? Your reason | *none: I just want to stop | move: I'm moving away | ill: I'm ill or injured | new: I've only just signed up
move: Where you're moving, and when | Savannah, Georgia, about 140 miles away, on February 20 | long
ill: What to say about it | My doctor has told me to stop training until at least the autumn. A note is enclosed. | long
tried? Have you tried to cancel before? | *yes: Yes | no: No
before: When and how | I asked at the front desk on January 8, and was told that only the manager could do it. | long
@ Taking back permission
pay? How do they take the money? | *bank: From my bank account | card: From a card
---
{me}
{date}
**By certified mail and email**
{to}
**Please cancel my {kind=gym:membership}{kind=sub:subscription}: {number}**
To whom it may concern:
**I'm canceling my {kind=gym:membership}{kind=sub:subscription}, as of the day you get this letter.** I joined on {since}, and you charge me {fee} {every}.
[why=move] I'm moving to {move}. Please use the part of the contract, or of the state's law if there is one, that covers members who move away.
[why=ill] {ill} Please use the part of the contract, and of the state's law, that covers members who can't use it for health reasons.
[why=new] I signed up only a few days ago, and I'm using my right to change my mind. Please return everything that I've paid.
[tried=yes] I've already asked once. {before} Please count the cancellation from that day.
> Make the first sentence the whole message. If the rest gets lost, that one has done its job.
### No more charges
[pay=bank] I take back my permission for you to take money from my bank account. I'm telling my bank to refuse any more payments to you.
[pay=card] I take back my permission for you to charge my card. I'll dispute any charge that you make after today.
[pay=bank] > Tell your bank too, at least three business days before the next payment. It can ask you to confirm it in writing within 14 days.
### What I'd like from you
a) A written confirmation, with the date the {kind=gym:membership}{kind=sub:subscription} ended.
b) A refund of anything that I've paid for time after that date.
c) The exact words of the contract, if you believe that I still owe something.
Please send it within 10 days. If the charges go on, I'll report it to the state attorney general and the Federal Trade Commission.
Sincerely,
+sign me | {signer}
`;
