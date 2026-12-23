export default String.raw`
slug: seed-term-sheet
title: *Seed* round term sheet
name: Seed round term sheet
also: term sheet, preferred stock term sheet, Series Seed, priced round, Series A term sheet, venture capital term sheet
use: The main terms of a priced investment on two pages, agreed before anyone pays lawyers to write the long documents.
kind: contract
area: business
when: You and a lead investor have agreed on a value for the company and want the rest settled quickly.
not: You're taking small checks before there's a price. Use a [safe] or a [convertible-note].
sign: An officer signs for the company and someone with authority signs for the lead investor. Only the sections marked binding bind anyone.
state: Delaware | is assumed. Investors in a priced round nearly always ask a company formed elsewhere to become a Delaware corporation first.
law: What a preferred stock's terms must be written into | 8 Del. C. § 151 | https://delcode.delaware.gov/title8/c001/sc05/index.html
law: Selling privately to accredited investors | 17 C.F.R. § 230.506 | https://www.law.cornell.edu/cfr/text/17/230.506
q: Which term matters most after the price? | The liquidation preference. "One times, non-participating" means investors get their money back or their share of the sale, whichever is more, but not both. Push back on anything richer.
q: Is a term sheet binding? | Mostly not. Exclusivity, confidentiality and who pays the lawyers bind you as soon as you sign, so read those three closely.
q: What is the option pool shuffle? | If the new employee pool is counted in the value before the investment, it comes entirely out of the founders' shares. Agree on the size with a hiring plan in hand, and not as a round number.
with: safe, side-letter, stock-option-plan, investor-rights-agreement
---
@ The round
company: Company's full name | Tidewater Robotics, Inc.
lead: Lead investor | Harbor Light Ventures, LP
date: Date | 2028-01-18 | date
raise: Total being raised | 3000000 | money
lead_amount: Lead investor's part of it | 2000000 | money
pre: Value of the company before the money | 12000000 | money
pool: Employee option pool after the round, as a percentage | 10 | number
@ The rights
pref? What investors get first in a sale | *one: Their money back, or their share, whichever is more | part: Their money back and then a share too, up to three times
dividends? Dividends | *asdeclared: Only if the board declares them | six: 6% a year, if the board declares them
board? Board seats | *three: Three: two common, one investor | five: Five: two common, two investor, one independent
@ Getting it done
closing: Date you hope to close | 2028-03-01 | date
noshop: Days you won't talk to other investors | 30 | number
fees: Most the company pays for the lead's lawyers | 35000 | money
---
# Term sheet for the seed preferred stock of // {company}
This term sheet, dated {date}, sets out the main terms on which {lead} (the **"Lead"**) and others (together, the **"Investors"**) would invest in {company}, a Delaware corporation (the **"Company"**). Except for {#binding}, it isn't binding, and no one is obliged to invest until final documents are signed.
> Two pages now save weeks later. Settle every number here, because changing one in the long documents reopens the others.
## The money {#money}
|| Term | What's agreed
| Security | Seed preferred stock (the **"Preferred"**)
| Amount raised | {raise}, of which the Lead invests {lead_amount}
| Value before the money | {pre}, counting all shares, options, the enlarged pool, and everything SAFEs and notes turn into
| Price per share | That value divided by that count of shares
| Option pool | Enlarged before closing, so that {pool}% of the Company after the round is free to grant
| Target closing | {closing}
> Ask for a table of who owns what, before and after, at the same time as this. It shows the real price.
## What each preferred share gets {#preferred}
a) **In a sale or winding up.** {pref=one:Investors choose, share by share, between getting the price they paid plus any declared dividends, and turning into common stock and sharing in the proceeds. They don't get both.}{pref=part:Investors first get the price they paid plus any declared dividends, and then share the rest with common stock as if converted, until they've received three times what they paid.}
b) **Dividends.** {dividends=asdeclared:Only when the board declares them, on the same terms as common stock.}{dividends=six:Six percent a year on the price paid, not cumulative, only when the board declares them, and before any dividend on common stock.}
c) **Turning into common stock.** At any time at the holder's choice, one for one to start with. All of it converts if most of the Preferred votes for that, or when the Company goes public in a sale raising at least $50,000,000.
d) **If shares are later sold for less.** The conversion price adjusts by a broad-based weighted average, with the usual exceptions for employee options, acquisitions and similar issues.
> {pref=one:This is the fair, standard version. Keep it.}{pref=part:Called "participating". In a modest sale it takes a second helping that would have gone to founders and employees.}
## Votes and the board {#control}
a) The Preferred votes together with common stock, as if converted.
b) {board=three:The board has three directors: two elected by common stock and one by the Preferred.}{board=five:The board has five directors: two elected by common stock, two by the Preferred, and one independent whom the others all approve.}
c) The Company needs the consent of holders of most of the Preferred to: sell or close the Company; change its certificate in a way that hurts the Preferred; issue shares that rank equal or senior to it; pay dividends or buy back shares, except from people leaving; borrow more than $500,000; or change the number of directors.
## The Investors' other rights {#rights}
a) **Information.** Investors who put in at least $250,000 get yearly and quarterly financial statements and a yearly budget.
b) **Investing again.** Those Investors may buy their proportion of future issues of shares.
c) **Founders' sales.** If a founder sells shares, the Company may buy them first, then those Investors, who may also sell alongside the founder.
d) **Drag-along.** If the board, most of the common stock held by people working for the Company, and most of the Preferred approve a sale, everyone sells.
e) **Registration.** The usual rights to have shares registered after the Company goes public.
## The founders and the team {#team}
a) The founders' shares will be earned over four years, with credit for time already served, as agreed before signing. If a founder is let go without cause within a year after a sale, all of theirs are earned.
b) Every present and past employee and contractor will have signed a confidentiality and invention assignment agreement before closing.
## Before closing {#conditions}
Closing depends on finished documents, the Investors' satisfaction with their review of the Company, and approval by the Company's board and stockholders. The Company's lawyers write the first draft.
## What's binding {#binding}
These points bind the Company and the Lead from the day both sign, whether or not the round closes:
a) **Exclusivity.** For {noshop} days, the Company and its founders won't look for, encourage or accept another offer to invest in or buy the Company, and will tell the Lead promptly about any they receive.
b) **Confidentiality.** Neither will show this term sheet to anyone except its own directors, partners, lawyers, accountants and lenders, and other possible investors in this round.
c) **Costs.** If the round closes, the Company pays the Lead's reasonable legal costs, up to {fees}. If it doesn't, each pays its own.
d) **Law.** Delaware law governs these points.
> Keep exclusivity short. Thirty days is plenty for an investor who means it, and you lose your other options while it runs.
This term sheet lapses if both haven't signed within seven days of its date.
+sign company | {company} | by
+sign lead_investor | {lead} | by
`;
