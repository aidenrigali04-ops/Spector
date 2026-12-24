export default String.raw`
slug: safe
title: Simple agreement for *future equity*
name: Simple agreement for future equity (SAFE)
also: SAFE, post-money SAFE, SAFE note, pre-seed investment agreement, angel investment agreement
use: An investor pays now and gets shares later, at a price set when the company next raises a priced round.
kind: contract
area: business
when: You're raising a first check or a small round and don't want to argue about what the company is worth today.
when: You want no interest, no due date and a document of a few pages.
not: The investor wants to be repaid if things go slowly. Use the [convertible-note].
not: You've agreed on a price per share. Start from the [seed-term-sheet].
sign: An officer signs for the company, after the board approves it, and the investor signs. No witness or notary.
state: Every state | can ask for its own notice and fee when you sell to someone who lives there, often within 15 days of the first sale.
law: Selling privately, and the notice called Form D | 17 C.F.R. §§ 230.503 and 230.506 | https://www.law.cornell.edu/cfr/text/17/230.503
law: Who counts as an accredited investor | 17 C.F.R. § 230.501(a) | https://www.law.cornell.edu/cfr/text/17/230.501
q: What is a valuation cap? | The highest company value the investor's money will ever convert at. If the company is worth more by the next round, the investor still gets shares as if it were worth the cap.
q: How much of the company am I giving away? | With a cap measured the way this one is, divide the investment by the cap. $250,000 at a $5,000,000 cap is 5%, before the new round's own shares. Add up every one you sign, because they stack.
q: Is it debt? | No. There's no interest and no date it falls due. If the company never raises a round, is never sold and never closes, the investor may never get anything.
q: Is this the Y Combinator SAFE? | No. This is Spector's own wording of the same idea. Many investors expect to see the Y Combinator form, so ask which one yours wants before you send this.
with: convertible-note, side-letter, board-consent
---
@ The two sides
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
investor: Investor | Harbor Light Ventures, LP
person? The investor is | *firm: A company or fund | person: A person
@ The money
date: Date | 2027-04-05 | date
amount: Amount invested | 250000 | money
cap: Valuation cap | 5000000 | money | The most the company can be counted as worth when this turns into shares.
discount? A discount on the next round's price | *no: No discount | ten: 10% off | twenty: 20% off
floor: Smallest round that turns this into shares | 1000000 | money
@ Extras
mfn? If someone else later gets better terms | *yes: The investor can have them too | no: Nothing changes
prorata? A right to invest in the next round | *yes: Yes, enough to keep the same percentage | no: No
---
# Simple agreement for future equity
**{investor}** (the **"Investor"**) pays **{company}**, a {state} corporation (the **"Company"**), {amount} (the **"Investment"**) on {date}. In exchange, the Company gives the Investor the right to shares of its stock on the terms below.
> Three things decide what this costs you: the amount, the cap and the discount. Everything else is housekeeping.
## When the Company raises a round {#round}
a) A **"Priced Round"** is a sale of the Company's preferred stock, at a fixed price per share, mainly to raise money, that brings in at least {floor} of new money.
b) At the first closing of a Priced Round, this agreement turns into the number of shares of preferred stock equal to the Investment divided by the Conversion Price.
c) The **"Conversion Price"** is {discount=no:the Cap Price or the price new investors pay in the round, whichever is lower}{discount=ten:the lowest of the Cap Price, 90% of the price new investors pay in the round, and the full price in the round}{discount=twenty:the lowest of the Cap Price, 80% of the price new investors pay in the round, and the full price in the round}.
d) The **"Cap Price"** is {cap} (the **"Valuation Cap"**) divided by the Company's Capitalization.
e) The Investor's shares have the same rights as the shares sold to new investors, except that the amounts based on price, such as what each share is paid first in a sale, are worked out from the Conversion Price.
f) The Investor will sign the same documents as the round's other investors, as long as they treat the Investor no worse than others holding the same kind of shares.
> Point (e) stops an investor who paid $1 a share from being paid back $3 a share.
## Counting the shares {#count}
**"Capitalization"** counts, just before the Priced Round:
a) all of the Company's issued stock, as if any preferred stock were turned into common;
b) all options and other rights to stock, whether granted, promised or still available in a stock plan, but not an increase in the plan made as part of the round; and
c) all the stock that this agreement, and every other agreement like it or convertible note, turns into.
> Counting (c) is what makes the cap "post-money": the investor's percentage is known today, and later investors on these agreements dilute the founders, not each other.
## If the Company is sold or goes public first {#sale}
a) A **"Sale"** is a deal in which someone gets most of the Company's voting power, or all or nearly all of its assets, or in which the Company's shares are first listed or sold to the public.
b) If there's a Sale before this turns into shares, the Investor is paid just before it closes whichever is more: the Investment, or what the Investor would have received holding common stock equal to the Investment divided by the Cap Price.
c) If there isn't enough to repay everyone who holds an agreement like this, they share what there is in proportion to what they invested.
## If the Company closes {#closing}
If the Company winds up for any reason before this turns into shares, the Investor is paid the Investment after the Company's debts, alongside holders of similar agreements and of preferred stock, and before anything goes to common stock.
## When this ends {#ends}
This agreement ends once the Investor has received the shares or the payment it's owed under {#round}, {#sale} or {#closing}. It earns no interest and has no due date.
[mfn=yes] ## Better terms for someone else {#mfn}
If the Company sells a similar agreement or a convertible note before a Priced Round, on terms better for its holder than these, it will send the Investor a copy within 10 days. The Investor may choose, within 20 days after that, to have this agreement changed to match, taking the bad with the good.
> Called "most favored nation". It protects whoever wrote the first check.
[prorata=yes] ## The right to invest again {#prorata}
In the first Priced Round, the Investor may buy enough shares, on the same terms as the new investors, to keep the percentage it holds just after this agreement turns into shares. The Company will give the Investor at least 10 days' notice. This right ends when that round closes.
## What the Company promises {#company-says}
The Company promises that on the date of this agreement:
a) it's properly formed and in good standing in {state}, and can carry on its business;
b) its board has approved this agreement, which doesn't break its certificate, its bylaws, the law or any contract that matters;
c) as far as it knows, it owns or can use the technology and names its business needs, without infringing anyone's rights; and
d) before a Priced Round closes, it will do what's needed to authorize the shares the Investor will receive.
## What the Investor confirms {#investor-says}
The Investor confirms that it:
a) can legally sign this agreement, and is an accredited investor under Rule 501 of the Securities Act;
b) is investing for itself and not to resell, and knows the shares aren't registered and may have to be held for years;
c) has had the chance to ask the Company questions, and can afford to lose the whole Investment; and
d) isn't a stockholder, and has no vote or dividend, until this turns into shares.
> Take investors who aren't accredited only with a lawyer's help. A few of them can change which rules your whole round falls under.
## Taxes {#taxes}
For federal and state income tax, the parties will treat this agreement as stock of the Company unless the law requires something else. Neither is relying on the other for tax advice.
## Changes and transfers {#changes}
a) This agreement may be changed by the Company and the Investor. It may also be changed by the Company and the holders of most of the money invested under agreements on the same form, if the change treats every holder alike.
b) Neither party may transfer this agreement without the other's written consent, except that the Investor may transfer it to a fund or company it controls or that's managed by the same people, and the Company may transfer it if it moves to another state.
## The rest {#rest}
a) This is the parties' whole agreement about the Investment. Notices must be in writing, and email counts.
b) If a court won't enforce part of this agreement, the rest stays in force.
c) The parties can sign separate copies, and can sign electronically.
+law
+sign company | {company} | by
[person=firm] +sign investor | {investor} | by
[person=person] +sign investor | {investor}
`;
