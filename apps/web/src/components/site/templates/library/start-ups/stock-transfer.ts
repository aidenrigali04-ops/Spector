export default String.raw`
slug: stock-transfer
title: Stock *transfer* agreement
name: Stock transfer agreement
also: stock assignment, share transfer form, stock power, sale of shares, transfer of shares
use: One owner sells or gives shares of a private company to another person, and the company records it.
kind: contract
area: business
when: You're selling, giving or moving shares in a private company to a person or a trust.
not: The buyer is taking over the whole company. Use the [stock-purchase-agreement].
sign: The person handing over the shares signs, the one receiving them signs, and an officer signs for the company to show it agrees.
state: Every state | treats most resales of private shares as needing an exemption. Selling to someone who already knows the company, without advertising, is the usual one.
law: Who may resell shares without registering them | 15 U.S.C. § 77d(a) | https://www.law.cornell.edu/uscode/text/15/77d
law: Written limits on selling shares | 8 Del. C. § 202 | https://delcode.delaware.gov/title8/c001/sc06/index.html
q: Can I sell my shares to anyone? | Usually not. Read the bylaws and any shareholders' agreement first. Most private companies can buy them before anyone else, or have to approve the buyer.
q: Is a gift of shares taxed? | The person receiving them doesn't owe income tax. The person giving may have to file a gift tax return if the value is over the yearly limit.
with: shareholders-agreement, corporate-bylaws, board-consent
---
@ The people
from: Person handing over the shares | Peter Lindholm
to: Person receiving them | Ingrid Lindholm
company: Company | Bluestem Milling Company
state: State it's incorporated in | Kansas
@ The shares
date: Date | 2027-08-02 | date
shares: Number of shares | 1000 | number
class: Kind of shares | common stock
cert: Certificate number, if there is one | 4
why? It's a | *sale: Sale | gift: Gift
price: Total price | 40000 | money
---
# Stock transfer agreement
On {date}, **{from}** (the **"Owner"**) transfers to **{to}** (the **"New Owner"**) {shares} shares of the {class} of {company}, a {state} corporation (the **"Company"**){cert?:, represented by certificate {cert}} (the **"Shares"**).
## The transfer {#transfer}
a) {why=sale:The New Owner pays the Owner {price} for the Shares today, by check or transfer.}{why=gift:The Shares are a gift. The New Owner pays nothing for them.}
b) The Owner transfers the Shares today, with every right that goes with them, and asks the Company to record the New Owner as their holder.
c) If there's a paper certificate, the Owner is handing it to the Company today to be canceled.
> The transfer isn't complete for the Company until it's in its stock ledger. Ask for proof.
## What the Owner promises {#owner}
The Owner promises that they own the Shares, that no one else has a claim or a pledge on them, and that they've told the New Owner about every agreement that limits what can be done with them.
## What the New Owner confirms {#new-owner}
The New Owner:
a) is taking the Shares for themselves and not to resell them, and knows they aren't registered and may be hard to sell;
b) has had the chance to ask about the Company and see its accounts, and isn't relying on anything the Owner said that isn't in this agreement; and
c) accepts the limits on the Shares in the Company's bylaws and in any shareholders' agreement, and will sign that agreement if asked.
> Someone buying from an insider should ask why they're selling, and get the answer in writing.
## The Company agrees {#company}
The Company agrees to this transfer, gives up any right it has to buy these Shares itself, and will record the New Owner as their holder. Every other person with a right to buy them has given it up in writing or let it lapse.
+law Kansas | the state courts in McPherson County, Kansas
+general
+sign owner | {from}
+sign new_owner | {to}
+sign company | {company} | by
`;
