export default String.raw`
slug: board-consent
title: Board *consent*
name: Board consent
also: unanimous written consent of directors, board resolution, corporate resolution, written consent in lieu of meeting
use: The directors approve something between meetings: a loan, a big contract, new officers or a round of options.
kind: record
area: business
when: Something needs the board's approval and nobody objects to it.
when: A bank, buyer or landlord wants to see a board resolution.
not: A director disagrees or wants to talk it through. Hold a meeting and keep [board-minutes].
not: It's the company's very first one. Use the [initial-board-consent].
sign: Every director signs, on paper or electronically. It takes effect when the last one does.
state: Most states | let a board act without a meeting only if every director consents. One missing signature means nothing was approved.
law: Boards can act by unanimous written consent | 8 Del. C. § 141(f) | https://delcode.delaware.gov/title8/c001/sc04/index.html
law: Deals in which a director has an interest | 8 Del. C. § 144 | https://delcode.delaware.gov/title8/c001/sc04/index.html
q: What needs board approval? | Issuing shares or options, borrowing, leases and large contracts, hiring and paying officers, buying or selling a business, and anything your bylaws or investors list. When in doubt, get it: a page now is cheaper than a repair later.
with: board-minutes, stockholder-consent, stock-option-grant
---
@ The company
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
date: Date | 2027-06-15 | date
@ The directors
number? How many directors | one: One | two: Two | *three: Three
one: First director | Priya Raman
two: Second director | Marcus Bell
three: Third director | Leah Okafor
@ What's being approved
matter? What the board is approving | *options: Stock options | contract: A contract | loan: Borrowing money | officer: A new officer | other: Something else
o1: First person getting options | Daniel Osei
o1_shares: Shares under the first option | 60000 | number
o2: Second person getting options | Mei Tanaka
o2_shares: Shares under the second option | 25000 | number
o_price: What a share is worth today | $0.12
other_side: Other party to the contract | Chesapeake Marine Terminals, LLC
deal: What the contract is for | inspect eleven piers over two years for up to $480,000 | long | Finish the sentence: "an agreement under which the Corporation will…"
lender: Lender | Chesapeake Community Bank
loan: Amount borrowed | 250000 | money
loan_use: What the loan is for | equipment and working capital
officer: New officer's name | Leah Okafor
office: Office | chief operating officer
pay: Yearly salary | 120000 | money
other: The resolution, in your own words | the Corporation will open an office in Norfolk, Virginia, and the officers may sign a lease of up to three years for it at no more than $3,200 a month | long | Finish the sentence: "Resolved, that…"
---
# Action by written consent of the // board of directors of {company}
The undersigned are all of the directors of {company}, a {state} corporation (the **"Corporation"**). Acting without a meeting, they adopt these resolutions, effective {date} or, if later, when the last of them signs.
## What the board considered {#background}
[matter=options] The board has reviewed proposed grants of stock options under the Corporation's stock plan, and the most recent independent valuation of its common stock.
[matter=contract] The board has reviewed a proposed agreement with {other_side} under which the Corporation will {deal}.
[matter=loan] The board has reviewed a proposal to borrow up to {loan} from {lender} for {loan_use}, and the main terms offered.
[matter=officer] The board has considered the Corporation's need for a {office} and {officer}'s qualifications for it.
[matter=other] The board has reviewed the matter below and the information it asked for.
Any director with a personal interest in this has told the others what it is. The board believes that approving it is in the best interests of the Corporation and its stockholders.
> Say what the board looked at. If a decision is ever questioned, this shows it was made with care.
## What's approved {#resolved}
[matter=options] a) **Resolved,** that {o_price} is what a share of common stock is worth today, as the board finds in good faith on the basis of that valuation and what has happened since.
[matter=options] b) **Resolved,** that options at that price are granted to the people below, on the vesting and other terms in the Corporation's standard option agreement:
[matter=options] || Name | Shares
[matter=options] | {o1} | {o1_shares}
[matter=options] | {o2} | {o2_shares}
[matter=options] c) **Resolved,** that shares bought under these options and paid for will be validly issued, fully paid and nonassessable.
[matter=contract] **Resolved,** that the agreement with {other_side} is approved, and that the officers may sign it, with any changes they think are for the Corporation's benefit and that don't add materially to what it owes.
[matter=loan] a) **Resolved,** that the Corporation may borrow up to {loan} from {lender} for {loan_use}, and may give the lender a security interest in its assets for it.
[matter=loan] b) **Resolved,** that the chief executive officer and the treasurer, acting together, may sign the loan documents, and that the lender may rely on this resolution until it receives written notice that it has changed.
[matter=officer] a) **Resolved,** that {officer} is elected {office}, to serve at the board's pleasure, starting {date}.
[matter=officer] b) **Resolved,** that the salary for the office is {pay} a year, and that the officers may sign an offer letter on the Corporation's usual terms.
[matter=other] **Resolved,** that {other}.
## General authority {#general}
**Resolved,** that the officers may sign documents and do whatever else is needed to carry this out, and that anything they've already done toward it is approved.
This consent may be signed in separate copies and electronically, and will be filed with the minutes of the board.
+sign first_director | {one}, director
[number=two,three] +sign second_director | {two}, director
[number=three] +sign third_director | {three}, director
`;
