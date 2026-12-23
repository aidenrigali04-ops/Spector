export default String.raw`
slug: investor-rights-agreement
title: *Investor rights* agreement
name: Investor rights agreement
also: investors' rights agreement, information rights, pro rata rights agreement, board observer agreement, co-sale agreement, drag along agreement, tag along rights, seed round shareholder agreement
use: Gives new investors their numbers, their place in the next round and a seat to watch from, and gives founders a clean sale.
kind: contract
area: business
when: You're closing a priced round, and the investors want more than their shares.
not: They're putting in money on a [safe] or a [convertible-note]. Those turn into shares later, and so does this. Use a [side-letter] for now.
not: A venture fund leads a Series A. Its lawyers will send three long agreements in place of this one, and you'll want your own.
sign: The company, the founders and every investor in the round, on closing day.
state: Delaware | most investor-backed companies are formed there, and its law answers most questions about shares wherever you work.
law: Agreements about how people vote their shares | 8 Del. C. § 218 | https://delcode.delaware.gov/title8/c001/sc07/index.html
law: Limits on selling shares have to be noted | 8 Del. C. § 202 | https://delcode.delaware.gov/title8/c001/sc06/index.html
law: Shareholders can ask to see the books anyway | 8 Del. C. § 220 | https://delcode.delaware.gov/title8/c001/sc07/index.html
q: What's a pro rata right? | The right to buy enough of the next round to keep the same share. Good investors care about it more than anything else here.
q: What does "drag-along" mean? | If the people named here agree to sell the company, everyone sells, on the same terms. Without it, one small holder can hold up a sale.
q: Should every investor get these? | No. Draw a line, such as $100,000. Sending reports to 40 people, and asking 40 people about the next round, wears a company out.
with: seed-term-sheet, side-letter, shareholders-agreement, diligence-request-list
---
@ The company
company: Company | Fathom Robotics, Inc.
founders: Founders | Lena Brandt and Omar Siddiqui
date: Date | 2027-07-12 | date
@ The round
round: Shares sold | 2,400,000 shares of Series Seed Preferred Stock
investors: Investors | North Quay Ventures II, LP\nHarper Lane Capital, LLC | lines
line: A "Major Investor" holds at least this many shares | 400,000
@ What investors get
year: Days after year-end for yearly accounts | 120 | number
quarter: Days after each quarter for numbers | 45 | number
seat? Board or watching | *watch: One observer | seat: One board seat | none: Neither
which: Investor that picks them | North Quay Ventures II, LP
offer: Days to answer an offer in the next round | 15 | number
@ Selling
drag? Who has to agree to a sale? | *three: The board, most founders' shares and most preferred shares | two: The board and most preferred shares
hold: Founders' sales need approval for | four years
---
# Investor rights agreement
This is an agreement between **{company}** (the **"Company"**), a Delaware corporation, its founders, **{founders}** (the **"Founders"**), and these investors (the **"Investors"**):
- {investors}
The Investors are buying {round} (the **"Preferred Stock"**). This is dated {date}. A **"Major Investor"** is an Investor who holds at least {line} shares, counting those of its affiliates.
## Knowing how it's going {#information}
a) The Company sends each Major Investor:
i) Yearly accounts, within {year} days after the year ends
i) Quarterly numbers: sales, cash, spending and an updated list of who owns what, within {quarter} days after the quarter ends
i) Next year's budget, once the board approves it
b) A Major Investor can visit and ask questions once a year, at a time that suits the Company.
c) The Company can hold back trade secrets, and anything that would lose a lawyer's privilege. It doesn't have to send any of this to a competitor.
> Start with a one-page monthly email. Investors who hear from you often don't invoke clauses.
[seat=watch] ## An observer {#observer}
[seat=watch] {which} can send one person to watch board meetings, and gets the same papers. The observer doesn't vote, keeps what they hear private, and leaves the room when the board talks to its lawyers or about a conflict.
[seat=seat] ## A board seat {#seat}
[seat=seat] {which} can choose one director while it's a Major Investor. The Founders and the Investors vote their shares for that person, and only {which} can remove them, except for cause.
## The next round {#prorata}
a) If the Company sells new shares, it first offers each Major Investor enough to keep the share of the Company that it has now, at the same price and terms.
b) The Major Investor has {offer} days to say yes. After that, the Company can sell what's left to others for 90 days, on terms that are no better.
c) This doesn't cover shares for employees and advisors, shares from a split, shares given in a merger or to a lender with the board's approval, or a public offering.
> Put this in your cap table model before you talk to the next lead. A new fund often wants most of the round for itself.
## When a Founder sells {#cosale}
a) For {hold}, a Founder needs the board's approval to sell or transfer shares, other than to a family trust or on death.
b) If a Founder has an offer, the Company can buy the shares on those terms, within 15 days. After it, the Major Investors can, within 15 more.
c) If neither does, each Major Investor can sell its fair part alongside the Founder, on the same terms. This is called a co-sale, or tag-along.
## Selling the Company {#drag}
a) If {drag=three:the board, the holders of most of the Founders' shares, and the holders of most of the Preferred Stock}{drag=two:the board and the holders of most of the Preferred Stock} agree to sell the Company, **every person who signs this votes for it, sells, and doesn't fight it in court over the price**.
b) That holds only if each person gets what the Company's charter gives them for their kind of shares, answers for no more than what they were paid, and doesn't have to sign a promise not to compete.
> For founders, this is the clause to read twice. Who has to agree is the whole question.
## Going public {#ipo}
a) In a first public offering, nobody here sells shares for up to 180 days if the banks ask, as long as every officer, director and holder of 1 percent is under the same rule.
b) If the Company registers shares for sale after that, the Major Investors can ask to include theirs, and the banks can cut them back fairly.
## Keeping it private {#private}
Each Investor keeps the Company's information private, and uses it only to watch over its investment. It can share it with its own partners, lawyers and accountants, who have to do the same. The Company knows that Investors look at many companies, some of which may compete.
## When this ends {#ends}
It ends on the first of: the Company's first public offering, a sale of the Company, or everyone's written agreement. The promise of privacy goes on for two years.
## Changing it {#changes}
The Company and the holders of most of the Preferred Stock can change this for everyone. A change that treats one Investor worse than the others needs that Investor's yes, and one that adds to a Founder's duties needs that Founder's.
+law Delaware | the state and federal courts in Delaware
+general
+sign company | {company} | by
+sign first_founder | ____________________
+sign second_founder | ____________________
+sign investor | ____________________ | by
> Add a signature block for each investor. Someone who doesn't sign isn't bound, so don't issue their shares until they have.
`;
