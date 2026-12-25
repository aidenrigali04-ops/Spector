export default String.raw`
slug: side-letter
title: Investor *side* letter
name: Investor side letter
also: side agreement, investor rights letter, pro rata side letter, management rights letter, information rights letter
use: Gives one investor a few extra rights, such as news, a board observer or a place in the next round.
kind: contract
area: business
when: An investor buying a SAFE or a note asks for something the standard form doesn't say.
not: You're closing a priced round. These rights belong in its main documents.
sign: An officer signs for the company and the investor signs, on the same day as the investment.
law: Rights to inspect a company's books | 8 Del. C. § 220 | https://delcode.delaware.gov/title8/c001/sc07/index.html
q: Do I have to tell my other investors about a side letter? | You do if anyone holds a "most favored nation" right, and it's wise in any case. Investors compare notes, and a secret one costs trust.
q: Which of these should I refuse? | Be slow to give anyone a veto, or a right to invest that never ends. Both make your next round harder to close.
with: safe, convertible-note, seed-term-sheet
---
@ The two sides
company: Company's full name | Tidewater Robotics, Inc.
investor: Investor | Harbor Light Ventures, LP
date: Date | 2027-04-05 | date
investment: What the investor is buying | a simple agreement for future equity for $250,000
@ The extra rights
info? Regular news | *quarterly: A short report each quarter | yearly: Yearly accounts only | no: Nothing
prorata? A place in the next rounds | *next: The next priced round only | two: The next two priced rounds | no: No
observer? A board observer | yes: Yes | *no: No
founder: Founder who has to stay | Priya Raman
key? If that founder leaves | *tell: The company tells the investor within five days | no: Leave this out
---
# Side letter
{date}
To {investor} (the **"Investor"**), about your purchase of {investment} from {company} (the **"Company"**).
To encourage you to make that investment, the Company agrees to the following, in addition to what the investment documents say.
[info=quarterly,yearly] ## News {#info}
{info=quarterly:Within 45 days after each quarter, the Company will send the Investor a short report with its cash, monthly spending, sales and main news. It will also send its yearly financial statements within 120 days after each year ends.}{info=yearly:The Company will send the Investor its yearly financial statements within 120 days after each year ends.} They don't have to be audited unless the board has them audited anyway. The Company may leave out trade secrets and anything it must keep private for its lawyers' advice to stay protected.
> Offer the report before you're asked for it. A page a quarter keeps investors calm and ready to help.
[prorata=next,two] ## Investing again {#prorata}
In {prorata=next:the Company's next priced round}{prorata=two:each of the Company's next two priced rounds}, the Investor may buy enough shares, on the same terms as the new investors, to keep the percentage it holds just before the round, counting what its investment turns into. The Company will give at least 10 days' notice, and the Investor must answer within that time. This right doesn't cover shares for employees, acquisitions, lenders or partners.
[observer=yes] ## Board observer {#observer}
The Investor may send one person, whom the Company finds acceptable, to watch board meetings without a vote. The observer gets what directors get, must keep it private, and may be asked to leave when the board is talking to its lawyers or about the Investor.
> An observer has no vote and no duty to the company. Give this to one investor at most.
[key=tell] ## If {founder} leaves {#key}
The Company will tell the Investor in writing within five days if {founder} stops working for it full time, and why, as far as it's allowed to say.
## Keeping it private {#private}
The Investor will keep what it learns under this letter private and use it only to look after its investment. It may share it with its own partners, accountants and lawyers who must also keep it private. It won't share it with a competitor of the Company.
## How long this lasts {#term}
a) These rights end when the Company is sold, goes public, or closes, or when the Investor has sold more than half of its investment.
b) If the Company signs an investors' agreement in a priced round that covers the same subject, that agreement replaces this letter on it.
c) These rights belong to the Investor alone. They can be passed on only to a fund managed by the same people.
> Point (b) matters. Without it, you'd carry one-off promises into every later round.
+law
+sign company | {company} | by
+sign investor | {investor} | by
`;
