export default String.raw`
slug: card-authorization
title: Card payment *authorization*
name: Card payment authorization for a law office
also: credit card authorization form, card on file agreement, recurring payment authorization, ACH authorization form, client payment authorization
use: Lets a law office charge a client's card or bank account, within limits the client sets.
kind: form
area: business
when: A client wants bills or a monthly plan paid without thinking about it.
not: You want one payment today. Send a payment link: it's safer than a form.
sign: The person whose card or account it is, even when they aren't the client.
state: Every state | makes a lawyer keep unearned fees in a trust account. The card company's fees and chargebacks must never come out of it.
state: Some states | limit or ban adding a surcharge for cards. Say so before charging one.
law: Keeping clients' money apart | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
law: Regular bank withdrawals need a signed permission | 12 C.F.R. § 1005.10 | https://www.law.cornell.edu/cfr/text/12/1005.10
q: Why isn't there a space for the card number? | On purpose. Card rules forbid keeping the security code, and a full number in a file is a theft waiting to happen. Take it in your payment system.
q: What if someone else is paying? | Have them sign this, and use the [third-party-payer-letter] too, so that nobody thinks paying means deciding.
with: engagement-letter-hourly, flat-fee-agreement, retainer-replenishment-letter, third-party-payer-letter
---
@ The office
firm: Law office | Ortiz and Vance LLP
firm_contact: Its phone and email | (555) 010-0110, billing@ortizvance.example
@ The client
client: Client | Tamika Rowe
matter: Matter | custody of Jaylen Rowe
payer: Whose card or account it is | Gloria Rowe
@ What may be charged
how? Paid with | *card: A card | bank: A bank account
last: Last four digits only | 4471
bills? What it's for | *each: Each bill, when it's due | plan: A set sum each month | trust: Topping up the advance
sum: Monthly sum, if it's a plan | 400 | money
most: Most that may be charged in one month | 1500 | money
wait: Days between the bill and the charge | 7 | number
until: Good until | 2028-03-31 | date
---
# Card payment authorization
**{payer}** (**"I"**) allows **{firm}** (the **"Office"**) to charge my {how=card:card}{how=bank:bank account} ending in {last} for the work it does for {client} on {matter}.
## What the Office may charge
{bills=each:Each bill, {wait} days after it's sent, unless I question it before then.}{bills=plan:{sum} on the 1st of each month, until what's owed is paid.}{bills=trust:What's needed to bring the advance back to the level in the engagement agreement, {wait} days after the Office tells me the amount.}
Never more than **{most} in one month** without asking me again.
> A ceiling makes people comfortable signing. It also ends the argument if a bill comes in high.
## Where the money goes
Fees the Office has already earned go to its own account. **Money paid ahead goes to its trust account, and stays mine until it's earned.** The Office pays any card fees out of its own pocket{how=card:, unless the law here lets it add them and it has told me how much}.
## My rights
- I can stop this at any time by calling or writing to {firm_contact}, at least three business days before a charge.
- I still owe the bills that are right, however I pay.
- If I question a charge, I'll call the Office before I call my bank, and the Office will answer within three business days.
- If I'm not the client, paying doesn't make me one. I don't get to see the file or make decisions.
> Lawyers have lost trust money to a chargeback. Ask your payment company in writing that it take fees and chargebacks only from the operating account.
This is good until {until}, or until the matter ends if that's sooner. I've entered the full number in the Office's payment system myself. **It isn't written here.**
+sign payer | {payer}
`;
