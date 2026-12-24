export default String.raw`
slug: initial-board-consent
title: First *board* consent
name: Initial board consent
also: organizational board resolutions, first board resolutions, organizational minutes, board consent in lieu of meeting, bank account resolution, resolution to open a bank account
use: The new board's first acts: officers, founder shares, a bank account and the company's paperwork, all in one signing.
kind: record
area: business
when: The first directors have been elected and the company has to start doing things.
when: You're about to sell founders their shares. The board has to approve that first.
not: The company is already running and one matter needs approval. Use a [board-consent].
sign: Every director signs. If even one doesn't, hold a meeting. Email or electronic signatures are fine.
state: Delaware | lets a board act without a meeting only if all of its members consent in writing or electronically.
law: Boards can act by unanimous written consent | 8 Del. C. § 141(f) | https://delcode.delaware.gov/title8/c001/sc04/index.html
law: The board sets the price for shares | 8 Del. C. §§ 152 and 153 | https://delcode.delaware.gov/title8/c001/sc05/index.html
law: The 30-day tax election for shares that vest | 26 C.F.R. § 1.83-2 | https://www.law.cornell.edu/cfr/text/26/1.83-2
q: Can the board backdate this? | No. Date it the day the last director signs. A share price approved "as of" last month can cause tax trouble for whoever got the shares.
q: Does a founder vote on their own shares? | Yes, all directors sign a unanimous consent. Each one's interest is written into it, which is what the law asks for.
with: founder-stock-purchase, 83b-election, corporate-bylaws, incorporator-action
---
@ The company
company: Company's full name | Tidewater Robotics, Inc.
date: Date it takes effect | 2027-02-15 | date
@ The directors
number? How many directors | one: One | *two: Two | three: Three
one: First director | Priya Raman
two: Second director | Marcus Bell
three: Third director | Leah Okafor
@ The officers
ceo: President and chief executive officer | Priya Raman
secretary: Secretary | Marcus Bell
treasurer: Treasurer | Marcus Bell
@ The founders' shares
price: Price for each share | $0.0001
f1: First founder to receive shares | Priya Raman
f1_shares: Their number of shares | 4000000 | number
f2: Second founder to receive shares | Marcus Bell
f2_shares: The second founder's number of shares | 4000000 | number
vesting: How the shares are earned | over four years, with nothing earned in the first year
@ Money and offices
bank: Bank | Chesapeake Community Bank
office: Main office | 212 Eastport Way, Annapolis, MD 21403
year_end: Last day of the fiscal year | December 31
---
# Action by written consent of the // board of directors of {company}
The undersigned are all of the directors of {company}, a Delaware corporation (the **"Corporation"**). Acting without a meeting under section 141(f) of the Delaware General Corporation Law, they adopt these resolutions, effective {date}.
## Formation {#formation}
**Resolved,** that everything done to form the Corporation is approved, and that its certificate of incorporation and bylaws will be kept in its minute book.
## Officers {#officers}
**Resolved,** that these people are elected to the offices beside their names, to serve at the board's pleasure:
|| Office | Name
| President and chief executive officer | {ceo}
| Secretary | {secretary}
| Treasurer | {treasurer}
> One person can hold several offices. Many two-founder companies split these three between them.
## Founders' shares {#shares}
a) The board has considered the Corporation's assets, its stage and its prospects, and finds in good faith that its common stock is worth {price} a share today.
b) **Resolved,** that the Corporation will sell common stock at that price, for cash, an assignment of technology, or both, to:
|| Founder | Shares of common stock
| {f1} | {f1_shares}
| {f2} | {f2_shares}
c) **Resolved,** that the shares will be earned {vesting}, on the terms of the Corporation's stock purchase agreement. Once paid for, they'll be validly issued, fully paid and nonassessable.
d) The board knows that directors who are also founders have a personal interest in these sales, and finds the sales fair to the Corporation.
e) The Corporation will rely on federal and state exemptions from registering the shares, and the officers will make any filings those need.
> The step people skip. Shares that were never approved by the board may not legally exist, and every later round rests on them.
## Tax elections {#tax}
Each founder has been told that if shares have still to be earned, an election under section 83(b) of the Internal Revenue Code must be filed within 30 days after the purchase, and that filing it is the founder's own responsibility.
## Technology {#technology}
**Resolved,** that the officers will have every founder sign an assignment to the Corporation of the technology made for its business, and every employee and contractor sign a confidentiality and invention assignment agreement before starting work.
## Bank account {#bank}
**Resolved,** that the officers may open accounts at {bank} and other banks and name who can sign on them, and that any standard form of resolution the bank needs is adopted here, with a copy kept in the minute book.
## Offices and filings {#filings}
**Resolved,** that:
a) the Corporation's main office is {office};
b) its fiscal year ends on {year_end};
c) the officers will get a federal employer identification number and register the Corporation wherever it does business; and
d) the Corporation will pay the expenses of forming it and repay anyone who advanced them.
## General authority {#general}
**Resolved,** that the officers may sign documents, pay fees and do whatever else is needed to carry out these resolutions, and that anything they've already done toward them is approved.
This consent may be signed in separate copies and electronically, and will be filed with the minutes of the board.
+sign first_director | {one}, director
[number=two,three] +sign second_director | {two}, director
[number=three] +sign third_director | {three}, director
`;
