export default String.raw`
slug: diligence-request-list
title: *Due diligence* request list
name: Due diligence request list
also: due diligence checklist, data room checklist, M&A due diligence list, investor due diligence checklist, startup data room index, acquisition document request list
use: Lists every paper that a buyer or an investor will ask for, so you can find what's missing before they do.
kind: form
area: business
when: You're raising a round, selling a company, or buying one.
not: You haven't agreed on the main terms yet. Start with a [letter-of-intent] or a [seed-term-sheet].
sign: Nobody has to. Get a [mutual-nda] signed before you open the folder.
state: Every state | the state where the company was formed can give you a certificate that says it's in good standing. Order it early.
law: Shares have to be approved the right way to be valid | 8 Del. C. § 152 | https://delcode.delaware.gov/title8/c001/sc05/index.html
law: When a deal is too big to close without telling the government | 15 U.S.C. § 18a | https://www.law.cornell.edu/uscode/text/15/18a
q: How long does it take to gather all this? | If you've kept a folder since day one, an afternoon. If not, a month. Start before anyone asks.
q: What kills deals? | Missing signatures. A former engineer who never signed over the code. A cofounder who left with half the shares.
q: Should I give them everything on the first day? | No. Send the company and money parts first. Hold back customer names and pay by person until the deal is nearly done.
with: letter-of-intent, stock-purchase-agreement, asset-purchase-agreement, investor-rights-agreement
---
@ The deal
company: Company | Fathom Robotics, Inc.
from: Who's asking | North Quay Ventures II, LP
why? What it's for | *invest: An investment | buy: Buying the company
date: Date | 2027-06-01 | date
due: Send it by | 2027-06-15 | date
back: Years to look back | 3 | number
room: Where to put the files | the shared folder "Fathom data room"
who: Questions go to | Ellis Grant, ellis@northquay.example
size: Only contracts worth more than this a year | 25000 | money
---
# Due diligence request list
**Company:** {company}
**Asked by:** {from}, for {why=invest:an investment in}{why=buy:the purchase of} the Company
**Date:** {date}
Please put these in {room} by **{due}**, going back {back} years. If something doesn't exist, write "none". Questions go to {who}.
> "None" is a fine answer. Silence isn't: it comes back as a question, then as a delay.
### 1. The company
[] Certificate of incorporation or articles, with every change
[] Bylaws or operating agreement
[] Minutes and written consents of the board and the owners
[] Certificate of good standing, and the states where it's registered to do business
[] A chart of any companies it owns
### 2. Who owns it
[] The cap table: shares, options, warrants, notes and SAFEs
[] Every stock purchase agreement, with vesting
[] Section 83(b) elections, with proof of mailing
[] The option plan, the grants, and the board's approval of each
[] The latest 409A valuation
[] Agreements about voting, first refusal, or who can sell
[] Securities filings: Form D, and state notices
> Check this part yourself tonight. A promise of "2 percent" in an old email is the most common surprise.
### 3. Money
[] Accounts for {back} years, and this year so far
[] The budget, and what you expect for the next 12 months
[] Bank statements for the last 12 months
[] Loans, credit lines, guarantees, and anything pledged
[] What customers owe, and what the company owes, by age
### 4. Tax
[] Income tax returns: federal and state
[] Sales tax: where you collect it, and why not elsewhere
[] Payroll tax returns
[] Letters from any tax office
### 5. Ideas and software
[] **Signed agreements that give the company its people's inventions**: founders, employees and contractors, past and present
[] Patents, trademarks, copyrights and domain names, with renewal dates
[] A list of open source software, and its licenses
[] Licenses in, and licenses out
[] Any claim that you've copied someone, or that someone's copied you
> Look for the contractor from the first year. If they never signed, get it now, while everyone's still friends.
### 6. Customers and suppliers
[] The ten largest customers and suppliers, with their contracts
[] Any contract worth more than {size} a year
[] Your standard contract, and any that differ from it
[] Contracts with exclusivity, a price promise, or a ban on competing
[] **Contracts that end, or need permission, if the company is sold**
### 7. People
[] A list: job, start date, pay, bonus, place, employee or contractor
[] Offer letters and agreements for the leaders
[] Handbook, benefit plans and any severance promises
[] Visas that depend on the company
[] Complaints, investigations and people who left in the last year
### 8. Data and security
[] Privacy policy, now and before
[] What personal data you hold, and where
[] Security policy, test results and any SOC 2 report
[] Any breach, and what you did
[] The AI tools you use, and what goes into them
### 9. Rules, disputes and insurance
[] Permits and licenses
[] Lawsuits, threats and settlements for {back} years
[] Letters from any government office
[] Insurance policies, and claims
### 10. Property
[] Leases for offices, stores and equipment
[] A list of what the company owns that's worth more than {size}
[why=buy] ### 11. For a sale
[why=buy] [] Brokers or advisors who are owed a fee
[why=buy] [] Bonuses or shares that come due when the company's sold
[why=buy] [] Approvals needed from owners, lenders, landlords or officials
[why=buy] > Add up every payment that a sale sets off, before you agree on a price.
### What's missing
|| Number | What's missing | Who's fixing it | By when |
| | | | |
| | | | |
| | | | |
`;
