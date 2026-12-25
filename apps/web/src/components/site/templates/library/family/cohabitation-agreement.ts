export default String.raw`
slug: cohabitation-agreement
title: *Living together* agreement
name: Living together (cohabitation) agreement
also: cohabitation agreement, cohab agreement, domestic partnership agreement, unmarried couple property agreement, living together contract
use: An unmarried couple settles who owns the home and the things in it, who pays for what, and how to part fairly.
kind: contract
area: family
when: You're moving in together, buying a home, or one of you owns the place.
not: You're getting married. Use the [prenuptial-agreement]; this one ends on the wedding day.
not: You're friends sharing rent. Use the [roommate-agreement].
sign: Both of you. A notary isn't always needed, but it helps later.
state: Minnesota, Texas and some others | enforce promises about money between unmarried partners only if they're in writing.
state: Colorado, Iowa, Kansas, Montana, Texas, Utah and a few others | recognize common-law marriage. If you live and act as a married couple there, you may be one.
law: One state's rule: put it in writing | Minn. Stat. § 513.075 | https://www.revisor.mn.gov/statutes/cite/513.075
q: Don't we get rights after living together long enough? | Mostly no. In most states an unmarried partner has no right to support, to a share of the home, or to inherit, no matter how many years pass.
q: What else do we need? | A will, a health care proxy and beneficiary forms. Without them, a hospital or a court will turn to your parents or your children, not to your partner.
with: last-will, health-care-proxy, pet-custody-agreement
---
@ The couple
one: First person | Marisol Vega
two: Second person | Owen Tierney
date: Date | 2027-04-01 | date
state: State where you live | Pennsylvania
@ The home
home: Your home | 27 Orchard Street, Lancaster, PA 17602 | long
owns? Who owns or rents it | *one: One of us owns it | both: We own it together | rent: We rent it
owner: The one who owns it | Marisol Vega
parts: Shares, if you own it together | 60 percent Marisol, 40 percent Owen
leave: Days to move out after a breakup | 60 | number
@ Money
split: How you share the costs | in proportion to what each of us earns, now 55 percent Marisol and 45 percent Owen | long
earn? What each of you earns and saves | *own: Stays our own | share: Is shared
mine: Things that belong to one of you | The blue car and the piano: Marisol\nThe tools and the canoe: Owen | lines
@ Just in case
pet: Pets, and who keeps them | Pickle the cat stays with Marisol
---
# Living together agreement
**{one}** and **{two}** live together at {home}. They aren't married. They make this agreement on {date}, because the law gives unmarried couples few rules of their own.
## What each of us owns {#own}
a) What we each had before stays our own. So do gifts and inheritances. In particular:
- {mine}
b) {earn=own:What each of us earns, saves and buys while we live together is our own. Something we buy together belongs to us in the shares we paid.}{earn=share:What we earn and save while we live together belongs to both of us equally, whoever's name is on it.}
c) Each of us pays our own debts. We share a debt only if we both signed for it.
> Keep a simple list of big things you buy together, with the date and who paid. It takes a minute and saves a fight.
## The home {#home}
[owns=one] a) {owner} owns the home, and living there or helping with its costs doesn't give the other a share of it.
[owns=one] b) If the other pays for something that raises its value, such as a new roof, they get that money back when we part, less a tenth for each year since.
[owns=both] a) We own the home together: {parts}. We pay the loan, the taxes and big repairs in the same shares.
[owns=both] b) If we part, either of us may buy the other out within 90 days at the price an appraiser sets. If neither does, we sell it and divide what's left in those shares.
[owns=rent] a) We rent the home. If we part, whoever's name is on the lease stays, or if both are, whoever can pay the rent alone.
[owns=rent] b) The one who leaves gets back their part of the deposit from the one who stays.
## Everyday costs {#costs}
We share rent or loan payments, utilities, food and repairs {split}. We'll look at this again whenever one of us has a big change in income.
## If we part {#part}
a) Either of us can end this by saying so in writing. The one who doesn't own the home, or isn't staying, has {leave} days to move out and pays their usual share until then.
b) Each of us takes what's ours. We divide what we own together equally, taking turns choosing if we have to.
c) Neither of us will ask the other for support.
d) {pet}.
## Children {#children}
If we have a child together, this agreement doesn't decide custody or child support. A judge does, by what's best for the child.
## If one of us dies or gets sick {#care}
Neither of us inherits from the other, or makes medical decisions for the other, unless we've signed the papers for that. We'll each sign a will and a health care proxy within 90 days.
> This is the part people skip. Put a date in the calendar now.
## If we marry {#marry}
This agreement ends on the day we marry, unless we turn it into a prenuptial agreement first.
## The rest {#rest}
Each of us has told the other truthfully what we own and owe, and has had the chance to talk to a lawyer. The law of {state} applies. We can change this in a writing we both sign.
+sign first_person | {one}
+sign second_person | {two}
`;
