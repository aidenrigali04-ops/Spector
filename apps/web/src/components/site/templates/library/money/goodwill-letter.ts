export default String.raw`
slug: goodwill-letter
title: *Goodwill* letter to a creditor
name: Goodwill letter to remove a late payment
also: goodwill adjustment letter, late payment forgiveness letter, remove late payment from credit report letter, goodwill deletion letter, letter to creditor asking for forgiveness
use: Asks a bank or a card company, as a favor, to take a late payment you really did miss off your credit report.
kind: letter
area: bankruptcy
when: You paid late once, you've been a good customer since, and the mark is hurting you.
not: The mark is wrong. That isn't a favor, it's your right: use the [credit-dispute-letter].
not: You still owe the money. Agree on a [payment-plan] first, and ask then.
sign: You. Keep it short, warm and true.
state: Every state | works the same way here. It's a favor, so nobody has to say yes.
law: A late payment comes off by itself after seven years | 15 U.S.C. § 1681c | https://www.law.cornell.edu/uscode/text/15/1681c
law: Why some say they can't | 15 U.S.C. § 1681s-2 | https://www.law.cornell.edu/uscode/text/15/1681s-2
q: Does this ever work? | Sometimes, mostly for one late payment with a long good record around it. Many big banks say no as a rule. It costs a stamp.
q: Should I pay a company to do it? | No. Nobody can make a creditor remove a true mark, and it's against the law for a credit repair company to charge you before it does what it promised.
q: They said no. Now what? | Wait a month, and write to someone higher up. The mark also counts for less every month that you pay on time.
with: credit-dispute-letter, payment-plan, lender-hardship-letter, paid-in-full-letter
---
@ You
me: Your name and address | Ivy Sorensen\n12 Lakeside Terrace\nBoise, ID 83702 | lines
signer: Who signs | Ivy Sorensen
date: Date | 2027-05-24 | date
@ The creditor
to: Company, and its address for letters | Summit Valley Bank\nCustomer Relations\nPO Box 1190\nBoise, ID 83701 | lines
last: Last four digits of the account | 6612
@ The late payment
month: Which payment was late | March 2026
since: Customer since | 2017
why: What happened, in two sentences | My father was in intensive care for three weeks that month. I forgot the bill, and paid it the day that I got home. | long
fixed: What you've done so it won't happen again | I've set up automatic payments, and haven't been late since. | long
need: Why it matters now | I'm applying for my first mortgage this summer. | long
---
{me}
{date}
{to}
**A request about my account ending in {last}**
To whom it may concern:
I've been your customer since {since}, and I'm writing to ask for a kindness.
**My payment for {month} was late, and that was my fault.** {why}
> Own it in one sentence. A letter that blames the bank goes in the other pile.
{fixed}
{need} **Would you ask the credit bureaus to remove that one late mark?** I know that you don't have to.
> Ask for one thing. If you had three late payments, ask about the one that hurts most.
If you're able to do it, a short note would mean a lot. If it isn't your decision, I'd be grateful if you'd pass this on to the person who can make it.
Thank you for reading this, and for the years I've been with you.
Sincerely,
+sign me | {signer}
`;
