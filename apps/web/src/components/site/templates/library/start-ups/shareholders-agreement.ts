export default String.raw`
slug: shareholders-agreement
title: *Shareholders'* agreement
name: Shareholders’ agreement
also: stockholders agreement, shareholder agreement, close corporation agreement, S corporation shareholder agreement
use: The owners of a private company agree who sits on the board, what needs everyone's yes, and how shares change hands.
kind: contract
area: business
when: Two or more people own a corporation and no outside investor has written the rules for you.
when: One owner holds more than half, and the others want a say in the big decisions.
not: You only need to settle what happens when an owner dies or leaves. The [buy-sell-agreement] is shorter.
not: You own an LLC. These terms belong in the [llc-operating-agreement].
sign: Every shareholder signs, and an officer signs for the company. In a community property state, ask spouses to sign too.
state: Every state | lets shareholders agree in writing on how to vote. Many also want the limits on selling shares printed on the certificate or in the notice sent to owners, or a buyer may not be bound.
law: Written limits on selling shares | 8 Del. C. § 202 | https://delcode.delaware.gov/title8/c001/sc06/index.html
law: Agreements about how to vote | 8 Del. C. § 218 | https://delcode.delaware.gov/title8/c001/sc07/index.html
q: What do minority owners usually need? | Three things: a seat or a vote on big decisions, a right to see the accounts, and a right to sell alongside the majority. This agreement has all three.
q: What is a drag-along? | If owners of a large majority agree to sell the whole company, the rest have to sell too, on the same terms. Buyers rarely want 85% of a company.
with: buy-sell-agreement, corporate-bylaws, stockholder-consent
---
@ The company
company: Company's full name | Bluestem Milling Company
state: State it's incorporated in | Kansas
date: Date | 2027-03-01 | date
@ The owners
s1: First shareholder | Grace Lindholm
s1_share: The first shareholder's percentage | 55 | number
s2: Second shareholder | Peter Lindholm
s2_share: The second shareholder's percentage | 30 | number
s3: Third shareholder | Amir Haddad
s3_share: The third shareholder's percentage | 15 | number
@ The rules
seats? The board | *each: One seat for each shareholder | major: The largest owner names two, the others one each
big: Share of the votes for big decisions, as a percentage | 75 | number
drag: Share of the votes that can force a sale, as a percentage | 80 | number
limit: Spending that counts as a big decision, from | 50000 | money
---
# Shareholders' agreement
This agreement, dated {date}, is between {company}, a {state} corporation (the **"Company"**), and its shareholders:
|| Shareholder | Owns
| {s1} | {s1_share}%
| {s2} | {s2_share}%
| {s3} | {s3_share}%
It covers all the shares they own now or later (the **"Shares"**).
## The board {#board}
a) The shareholders will vote so that the board is made up as follows: {seats=each:three directors, one chosen by each shareholder named above for as long as they own at least 10% of the Shares}{seats=major:four directors, two chosen by {s1} and one each by {s2} and {s3}, for as long as each owns at least 10% of the Shares}.
b) Only the shareholder who chose a director can have that director removed or replaced, except for cause.
c) The board meets at least once a quarter. No decision may be made at a meeting that a director wasn't told about.
> {seats=each:An odd number of seats avoids ties.}{seats=major:Four seats can tie. Agree that the chair has a second vote, or add a seat for someone independent.}
## Big decisions {#big}
The Company won't do any of these without the written yes of holders of {big}% of the Shares:
a) issue shares, or options or promises of shares;
b) borrow, lend or guarantee, or spend on one thing, {limit} or more;
c) pay a shareholder or a shareholder's relative anything outside the approved budget;
d) buy or sell a business, or sell or license an important part of what it owns;
e) change what the Company does, its certificate or its bylaws; or
f) sell, merge or close the Company, or file for bankruptcy.
> Do the sum with your own percentages. The number should mean that no one person decides alone, and no one small owner can block everything.
## Pay and payouts {#money}
a) Shareholders who work for the Company are paid a salary set in the yearly budget.
b) Each quarter, the board will decide in good faith how much cash the Company needs to keep. It will pay out the rest by percentage.
c) If the Company is an S corporation, it will pay out at least enough by April 1 for each shareholder to cover the tax on their part of last year's profit. No one may do anything that would end that tax status.
## Seeing the books {#books}
Each shareholder gets yearly financial statements within 120 days after the year ends, and quarterly figures within 45 days after the quarter ends. Each may look at the Company's books on five days' notice, for a proper reason, and must keep what they see private.
## Selling Shares {#transfer}
a) No one may sell, give away or pledge Shares except as this agreement allows. Any other transfer doesn't count, and the Company won't record it.
b) **First offer.** A shareholder who has a written offer from a real buyer must send a copy to the Company and the other shareholders. The Company has 20 days, and the others then have 20 more, to buy all of those Shares on the same terms. The others buy in proportion to what they own.
c) **Selling alongside.** If they don't buy, and the sale would give the buyer more than half of the Shares, each other shareholder may sell the same proportion of theirs to the buyer, on the same terms.
d) **Selling together.** If holders of {drag}% of the Shares agree to sell the whole Company to someone unconnected with them, the rest will sell too, for the same price per share and on the same terms. No one has to pay back more than they received, or agree not to compete.
e) A shareholder may transfer Shares to a trust for themselves or their family, if they keep control of it and it signs this agreement.
f) Every buyer must sign this agreement first.
> Points (c) and (d) are a pair. One protects the small owner from being left behind, and the other protects the large one from being held up.
## New Shares {#new}
If the Company issues Shares for money, each shareholder may first buy enough to keep their percentage, on the same terms, within 20 days of notice.
## Working for the Company {#work}
While they work for the Company or hold more than 10% of the Shares, no shareholder will own or run a business that competes with it, except as an investor holding less than 5% of a public company. They'll keep its private information private during that time and afterward.
## If the shareholders can't agree {#deadlock}
a) If a big decision fails twice, 30 days apart, any shareholder may ask for mediation. All will attend at least one session within 30 days.
b) If that doesn't settle it, and the Company can't run properly without an answer, a shareholder who owns at least 25% may name a price per share in writing. Each of the others must then choose, within 60 days, either to buy that shareholder's Shares or to sell their own to that shareholder, at that price.
> The person who names the price doesn't know which side of it they'll be on, so they name a fair one. It favors whoever has more cash, though, so think before you keep it.
## How this works with the bylaws {#bylaws}
If this agreement and the bylaws differ, the shareholders will vote to change the bylaws to match. Every certificate or notice of Shares will say that they're subject to this agreement. It ends when the Company is sold, goes public or closes, or when all the shareholders agree in writing.
+disputes Kansas | the state courts in McPherson County, Kansas
+general
+sign company | {company} | by
+sign first_shareholder | {s1}
+sign second_shareholder | {s2}
+sign third_shareholder | {s3}
`;
