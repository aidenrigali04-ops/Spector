export default String.raw`
slug: stock-warrant
title: Common stock *warrant*
name: Common stock warrant
also: warrant to purchase stock, stock purchase warrant, lender warrant, warrant agreement, strategic partner warrant
use: Gives a lender, partner or big customer the right to buy your shares later at a price set today.
kind: contract
area: business
when: A lender, a landlord or a large customer wants a share of the upside, and you'd rather give that than cash.
not: It's for an employee or a consultant. Use the [stock-option-grant], under a plan.
not: Someone is investing money now. Look at the [safe] or the [convertible-note].
sign: The company and the holder. The board approves it, and sets the shares aside, first.
state: Delaware | wants the terms of any right to buy stock approved by the board and set out in writing.
state: Most states | want a short notice and a fee soon after a private sale of securities, which a warrant is.
law: The board's power to issue one | 8 Del. C. § 157 | https://delcode.delaware.gov/title8/c001/sc05/index.html
law: Selling to a few investors without registering | 17 C.F.R. § 230.506 | https://www.law.cornell.edu/cfr/text/17/230.506
q: How is it different from an option? | It works the same way. People say "option" when it's for someone who works for you and comes from a plan, and "warrant" when it's for an outsider.
q: What is a net exercise? | The holder pays with the warrant's own gain, not cash. With 1,000 shares at $1 and a value of $4, they give up 250 shares and get 750.
q: How many shares should we give? | It's a matter of bargaining. Before you agree to a number, work out what share of the whole company it is, counting every option and note.
with: stock-option-grant, board-consent, promissory-note, side-letter
---
@ Who
company: Company | Northbeam Labs, Inc.
company_is: State and type of company | a Delaware corporation
holder: Who gets the warrant | Harbor Street Lending, LLC
holder_address: Their address and email | 20 Harbor Street, Boston, MA 02110, notices@harborstreet.example | long
date: Date | 2027-02-01 | date
why: What they gave for it | the loan of $500,000 it made to the Company today | long
@ The deal
shares: Number of shares | 25000 | number
price: Price for each share | $1.20
expires: Last day to use it | 2034-02-01 | date
vest? When it can be used | *now: From today | earn: Once something has happened
earn: What has to happen first | the Holder has bought $250,000 of the Company's services | long
---
# Common stock warrant
**Neither this warrant nor the shares it buys have been registered under the Securities Act of 1933 or any state's securities law. They can't be sold or transferred unless they're registered, or the law excuses it.**
**{holder}** (the **"Holder"**), of {holder_address}, may buy shares from **{company}**, {company_is} (the **"Company"**), on these terms. The Company gives this warrant on {date} in return for {why}.
> The words in bold are the usual warning on private shares. Keep them.
## What it buys {#buys}
a) The Holder may buy up to {shares} shares of the Company's common stock (the **"Shares"**) at {price} each (the **"Price"**).
b) {vest=now:The Holder may use it from today.}{vest=earn:The Holder may use it only once this has happened: {earn}.}
c) It ends at 5 p.m. on {expires}, or sooner under part {#sale}. Whatever hasn't been used by then is gone.
## Using it {#using}
a) The Holder sends the Company a signed notice like the one attached, with the Price, by wire or check. It may be used a part at a time.
b) **Without cash.** Instead of paying, the Holder may give up part of this warrant and get Shares worth its gain. That number is the Shares being used, times the value of a Share less the Price, divided by the value of a Share.
c) The value of a Share is its market price, if it's publicly traded, or what's paid for it in a sale of the Company. Otherwise the board sets it in good faith.
d) The Company will record the Shares in the Holder's name within 10 days, and will pay cash for any part of a share.
## Keeping it fair {#fair}
a) If the Company splits or combines its common stock, or pays a dividend in shares, the number of Shares and the Price change in step, so that the Holder is no better or worse off.
b) If the common stock is turned into something else, this warrant buys what the owner of that many Shares would have got.
c) The Company will keep enough unissued shares set aside for this warrant. Once bought, they'll be validly issued and fully paid.
## If the company is sold or goes public {#sale}
a) The Company will tell the Holder at least 15 days before a sale of the Company, a merger in which its owners lose control, a public offering, or closing down.
b) This warrant ends when a sale closes. If a Share is then worth more than the Price, and the Holder hasn't said otherwise, it's used without cash just before.
> The automatic part protects a holder who misses the letter.
## Not a stockholder yet {#not-yet}
Until it's used, this warrant gives the Holder no vote, no dividends and no other right of a stockholder.
## Passing it on {#transfer}
The Holder may not transfer this warrant or the Shares without the Company's written consent, except to a business under the same control. Whoever takes it, takes it on these terms. After a public offering the Holder won't sell Shares for up to 180 days, if the Company's directors and officers agree to the same.
## What the Holder confirms {#confirms}
The Holder is acting for itself and not to resell. It's an accredited investor under Rule 501 of the Securities Act, has been able to ask the Company questions, and knows it could lose everything it pays.
> An accredited investor is, roughly, a person or business with enough money or knowledge that the law lets them take the risk.
+general
+law Delaware | the state and federal courts in New Castle County, Delaware
+sign company | {company} | by
+sign holder | {holder} | by
=== Notice to buy {#notice}
To {company}: we're using the warrant dated {date} to buy ______________ Shares.
[] We're paying the Price by wire or check.
[] We're using it without cash, under part {#using}(b).
Signed for the Holder: ______________________________ Date: ______________
`;
