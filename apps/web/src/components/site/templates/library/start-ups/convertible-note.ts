export default String.raw`
slug: convertible-note
title: Convertible *promissory* note
name: Convertible promissory note
also: convertible note, convertible loan, bridge note, seed note
use: A loan to a young company that turns into shares when it raises a priced round, or is repaid if it doesn't.
kind: contract
area: business
when: An investor wants the safety of a loan and the upside of shares.
when: You need a bridge to a round that's close.
not: You don't want a due date or interest. Use the [safe].
not: It's an ordinary loan, never to become shares. Use the [promissory-note].
sign: An officer signs for the company, after the board approves it, and the lender signs to accept the terms.
state: Most states | cap interest rates, though many exempt loans to companies. Rates of 4% to 8% are common for these notes and are rarely a problem.
law: The minimum rate the IRS expects on a loan | 26 U.S.C. § 1274(d) | https://www.law.cornell.edu/uscode/text/26/1274
law: Selling privately, and the notice called Form D | 17 C.F.R. § 230.503 | https://www.law.cornell.edu/cfr/text/17/230.503
q: What happens on the due date? | Whatever this note says. In practice a young company rarely has the cash, so the two sides extend it or turn it into shares. This note lets you pick which happens if nobody acts.
q: Does the interest get paid? | Usually not in cash. It's added to what's owed and turns into shares with the rest.
with: safe, seed-term-sheet, board-consent
---
@ The two sides
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
lender: Lender | Anna Whitcomb
person? The lender is | *person: A person | firm: A company or fund
@ The loan
date: Date | 2027-04-05 | date
amount: Amount of the loan | 100000 | money
rate: Yearly interest, as a percentage | 6 | number
due: Due date | 2029-04-05 | date
@ Turning into shares
floor: Smallest round that turns this into shares | 1000000 | money
discount: Discount on the round's price, as a percentage | 20 | number
cap: Valuation cap | 6000000 | money
late? If the due date comes first | *choose: The lender chooses cash or shares | shares: It turns into common stock | cash: It's repaid in cash
---
# Convertible promissory note
For money received, **{company}**, a {state} corporation (the **"Company"**), promises to pay **{lender}** (the **"Lender"**) {amount} (the **"Loan"**), with interest, on the terms of this note, dated {date}.
> The note itself hasn't been registered under securities law, and neither will the shares be. The lender can't freely sell either one.
## Interest and due date {#interest}
a) The Loan earns simple interest at {rate}% a year, counted on a 365-day year, until it's repaid or turns into shares.
b) Unless it has already turned into shares, the Loan and its interest (together, the **"Balance"**) are due on {due} (the **"Due Date"**).
c) The Company may not pay early without the Lender's written consent.
> Lenders ask for (c) because a company about to take off could otherwise repay the loan and keep the upside.
## Turning into shares in a round {#convert}
a) If, before the Balance is paid, the Company sells preferred stock at a fixed price mainly to raise money, and brings in at least {floor} of new money (a **"Priced Round"**), the Balance turns into the same preferred stock when that round first closes.
b) The price per share is the lower of these two:
i) the price new investors pay, less {discount}%; or
i) {cap}, divided by the number of the Company's shares just before the round, counting all options, promised options and the stock plan as if they were issued, but not counting this note or others like it.
c) The Lender will sign the same documents as the round's other investors. A part of a share is paid in cash.
d) The new shares' price-based rights, such as what each one is paid first in a sale, are worked out from the price in (b).
> The cap here doesn't count the notes themselves. That's kinder to founders than the way most SAFEs count.
## If the due date comes first {#maturity}
{late=choose:If the Balance is still owed on the Due Date, the Lender chooses, by written notice, to be repaid in cash or to turn the Balance into common stock at the price in {#convert}(b)(ii), worked out on that day.}{late=shares:If the Balance is still owed on the Due Date, it turns into common stock on that day at the price in {#convert}(b)(ii), worked out on that day.}{late=cash:If the Balance is still owed on the Due Date, the Company repays it in cash within 10 days after the Lender asks in writing.}
## If the Company is sold {#sale}
If the Company is sold before the Balance is paid or turned into shares, the Lender is paid whichever is more: the Balance plus half of the Loan again, or what the Lender would have received by turning the Balance into common stock just before the sale at the price in {#convert}(b)(ii). A sale means a deal in which someone gets most of the Company's voting power, or nearly all of its assets.
## If something goes wrong {#default}
a) The Company is in default if it doesn't pay within 10 days after a payment is due; breaks another promise in this note and doesn't fix it within 30 days after written notice; or goes into bankruptcy, a receivership or a winding up.
b) If it's in default, the Lender may demand the whole Balance in writing. In a bankruptcy the whole Balance is due without a demand.
c) The Company will pay the Lender's reasonable costs of collecting, including attorney's fees.
## Where this ranks {#rank}
This note is unsecured. It ranks behind money the Company owes to a bank or other commercial lender, now or later, and equally with the Company's other convertible notes. The Lender will sign what a bank reasonably needs to confirm that.
## What each side confirms {#confirms}
a) The Company confirms that its board has approved this note, and that it will authorize enough stock for it to turn into.
b) The Lender confirms that they're an accredited investor under Rule 501 of the Securities Act, are lending for themselves and not to resell, have had their questions answered, and can afford to lose the whole Loan.
c) The Lender isn't a stockholder, and has no vote, until this note turns into shares.
## Series of notes {#series}
If the Company issues other notes on this form, the Company and the holders of most of the money owed on them may change or extend all of them together, as long as every holder is treated alike.
> Without this, one holder can block an extension that everyone else wants.
+law
+general
+sign company | {company} | by
[person=person] +sign lender | {lender}
[person=firm] +sign lender | {lender} | by
`;
