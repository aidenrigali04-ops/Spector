export default String.raw`
slug: referral-agreement
title: *Referral* agreement
name: Referral agreement
also: referral fee agreement, finder's fee agreement, finders agreement, introducer agreement
use: Someone sends you customers, and you pay them when one signs up.
kind: contract
area: business
when: A partner, past client or influencer will send business your way for a share of it.
not: You're a lawyer, doctor, real estate agent or lender. Most have strict rules against paying for referrals; ask first.
not: Many people will share a link and be paid for each sale. Use the [affiliate-agreement].
not: They'll sell for you, with quotas and a territory. Use the [sales-representative-agreement].
sign: Both sides sign, before the first introduction.
state: Every state | bans some referral fees, above all in health care, real estate, insurance and law. Paying for introductions to investors can also make someone an unregistered broker.
law: Telling people you're paid to recommend something | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
law: No payment for sending patients in federal health programs | 42 U.S.C. § 1320a-7b(b) | https://www.law.cornell.edu/uscode/text/42/1320a-7b
q: What's a fair referral fee? | It depends on your margin. Between 5% and 20% of the first year's payments is common for services. Work out what you'd spend to find that customer yourself.
q: Does the person have to say they're paid? | Yes, if the customer might not expect it. The Federal Trade Commission wants it said clearly, next to the recommendation.
with: sales-representative-agreement, co-marketing-agreement, mutual-nda
---
@ Who
company: Business | Verdant Solar Installers, Inc.
referrer: Person or business sending customers | Halvorsen Roofing, LLC
date: Start date | 2027-03-01 | date
@ The fee
what: What a customer has to buy | a rooftop solar system of any size
fee? The fee is | *percent: A percentage of what the customer pays | flat: A fixed amount for each customer
percent: Percentage | 5 | number
flat: Amount for each customer | 750 | money
how_long: Months of payments that count | 12 | number
window: Days a referral stays yours | 180 | number
pay_day: Days to pay the fee after the customer pays | 30 | number
---
# Referral agreement
This agreement starts on {date}. {referrer} (the **"Referrer"**) will send possible customers to {company} (the **"Company"**), and the Company will pay for the ones who buy.
## What counts as a referral {#referral}
a) A referral counts when the Referrer sends the Company the person's name and contact details in writing, with that person's permission, before the Company has been in touch with them.
b) The Company will say within five business days whether it accepts the referral, or already knew the person.
c) If two people refer the same customer, the first one in writing counts.
> The most common argument is "we already knew them". An answer within five days ends it before it starts.
## The fee {#fee}
a) If a referred person buys {what} within {window} days after the referral, the Company will pay the Referrer {fee=percent:{percent}% of what the customer pays in the first {how_long} months, not counting taxes, shipping and refunds}{fee=flat:{flat} for that customer}.
b) It's due within {pay_day} days after the customer's payment arrives. With it, the Company will send a short list of the customers and amounts it's based on.
c) If the customer gets their money back, the Company may take that part of the fee off the next payment.
d) No fee is due on repeat business after that, or if the law doesn't allow one.
## What the Referrer may and may not do {#rules}
The Referrer:
a) will describe the Company truthfully, using only material it has approved;
b) **will tell each person, clearly and at the time, that it's paid for referrals**;
c) won't send spam, buy ads using the Company's name, or call people who've asked not to be called; and
d) can't quote prices, make promises or sign anything for the Company.
> Point (b) is a legal duty and not a courtesy. If the Referrer hides it, the Company can be in trouble too.
## The Company's customers {#customers}
The Company decides whether to accept a customer, on what terms and at what price. Everyone it accepts is its own customer.
## Independent businesses {#independent}
The two are separate businesses. Neither is the other's employee, agent or partner, and each pays its own taxes and costs. The Referrer will give the Company a completed Form W-9 before the first payment.
## Ending it {#ending}
Either party may end this agreement with 30 days' written notice. The Company will still pay for people referred before the end who buy within the {window} days. If the Referrer breaks {#rules}, the Company may end it at once and owes nothing on a sale made by breaking it.
+disputes Minnesota | the state courts in Hennepin County, Minnesota
+general
+sign company | {company} | by
+sign referrer | {referrer} | by
`;
