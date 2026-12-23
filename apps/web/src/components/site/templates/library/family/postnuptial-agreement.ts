export default String.raw`
slug: postnuptial-agreement
title: *Postnuptial* agreement
name: Postnuptial agreement
also: postnup, marital property agreement, post-marital agreement, mid-marriage agreement
use: A married couple settles who owns what from now on, without divorcing.
kind: contract
area: family
when: One of you starts a business, inherits, stops working for the children, or you're putting the marriage back together.
not: You're not married yet. Use the [prenuptial-agreement].
not: You've decided to live apart. Use the [separation-agreement].
sign: Both of you, in front of a notary, each with your own lawyer.
state: Most states | look harder at an agreement made during a marriage than at a prenup, because husband and wife owe each other special honesty.
state: New York | needs the kind of notary's acknowledgment a deed has.
state: California | presumes that a deal which helps one more than the other was made under pressure, unless that one can show it wasn't.
law: Moving property between husband and wife isn't taxed | 26 U.S.C. § 1041 | https://www.law.cornell.edu/uscode/text/26/1041
law: What Social Security asks before a divorced person can claim on the other's record: 10 years of marriage | 42 U.S.C. § 416(d) | https://www.law.cornell.edu/uscode/text/42/416
q: Is it a sign that we're splitting up? | Often it's the opposite. Settling the money can take the heat out of a fight that was never about anything else.
q: Does it stop my husband's or wife's creditors? | Sometimes for new debts, rarely for old ones. Giving things away to escape a debt you already owe can be undone by a court.
with: prenuptial-agreement, separation-agreement, last-will
---
@ The couple
one: First person | Denise Holloway
two: Second person | Ray Holloway
married: Date you married | 2014-06-07 | date
date: Date of this agreement | 2027-03-22 | date
state: State where you live | North Carolina
why: Why you're doing this | Ray is starting a restaurant with a loan, and we don't want the house to depend on it | long
@ What you own
house: Your home | 1184 Laurel Ridge Road, Boone, NC 28607 | long
keep1: What belongs to the first person alone | The house at 1184 Laurel Ridge Road, from today\nHer retirement account, now $140,000 | lines
keep2: What belongs to the second person alone | All of Holloway's Table, LLC, and its debts\nHis retirement account, now $96,000 | lines
both: What stays shared | The joint checking and savings accounts\nBoth cars\nThe furniture | lines
@ What you've decided
new? What you earn from now on | *share: Stays shared | own: Belongs to whoever earns it
even: Paid to make it even, if anything | Denise pays Ray $30,000 when the house is sold or refinanced | long
law1: First person's lawyer | Patricia Yoder, Boone
law2: Second person's lawyer | Glenn Sayers, Blowing Rock
---
# Postnuptial agreement
**{one}** and **{two}** married on {married}. They're staying married. On {date} they agree on who owns what, for this reason: {why}.
## What we've told each other {#disclosure}
Each of us has given the other a full list of what we own, owe and earn, with papers to prove it. The lists are attached and signed. Neither of us has left anything out.
> The law expects more honesty between husband and wife than between strangers. A missing account can undo all of this.
## What belongs to {one} alone {#first}
- {keep1}
## What belongs to {two} alone {#second}
- {keep2}
## What stays shared {#shared}
- {both}
Anything we forgot to list that we got while married is shared equally.
## From now on {#new}
a) {new=share:What either of us earns from today is still shared, except what comes from the things listed above as one person's alone.}{new=own:What each of us earns from today belongs to that person alone, unless we put it in both our names.}
b) Gifts and inheritances belong to whoever gets them.
c) Each of us pays the debts that go with our own things. We'll defend and repay the other if someone tries to collect one of ours from them.
## Making it even {#even}
{even}. We both think the result is fair, knowing all we know.
## Papers to sign {#papers}
Within 60 days, we'll sign the deeds, titles, account forms and beneficiary forms needed to make this true. {house} needs a new deed, and we'll tell the bank first.
> A postnup doesn't move a house by itself. Until a deed is recorded, the world still sees both names.
## If we divorce or one of us dies {#later}
a) If we divorce, this agreement says who keeps what. A judge still decides support, unless we've agreed on it in another paper, and always decides custody and child support.
b) If one of us dies, the other keeps the rights the law gives to a husband or wife, except in the things listed as the other's alone, which follow the will.
## Advice {#advice}
{one} was advised by {law1}, and {two} by {law2}. Each of us had time to think, and signs freely. Nobody threatened to leave to get a signature.
## Changes and law {#law}
We can change this in a writing we both sign in front of a notary. The law of {state} applies. If a judge won't enforce part of it, the rest still counts.
+sign first_person | {one}
+sign second_person | {two}
+notary {one} and {two}
`;
