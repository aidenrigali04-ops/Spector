export default String.raw`
slug: gift-agreement
title: Agree on a *large gift*
name: Charitable gift agreement
also: pledge agreement, major gift agreement, donor agreement, restricted gift agreement, endowment agreement, naming rights agreement, scholarship fund agreement
use: Records a large gift: when it's paid, what it's for, whose name goes on it, and what happens if plans change.
kind: contract
area: tax
when: A donor is giving over several years, for one purpose, for an endowment, or in return for a name on a wall.
not: It's an ordinary gift with no strings. Send the [donor-receipt]. If a foundation is paying for a project with reports, use the [grant-agreement].
sign: The donor and an officer of the charity, once the board has accepted the terms.
state: Can a pledge be enforced? | In most states, yes, once the charity has relied on it, and in some even without that. Say what you both mean.
state: Endowments | almost every state has a law on how much can be spent each year, and on changing an old purpose that no longer works.
state: A donor-advised fund | shouldn't be used to pay off a binding personal pledge, because the tax rules on that are strict. If the money will come from one, choose "a hope, not a debt."
law: The receipt that goes with every payment | 26 U.S.C. § 170(f)(8) | https://www.law.cornell.edu/uscode/text/26/170
law: What the IRS says about receipts | IRS, written acknowledgments | https://www.irs.gov/charities-non-profits/charitable-organizations/charitable-contributions-written-acknowledgments
law: Gifts of property | IRS, Form 8283 | https://www.irs.gov/forms-pubs/about-form-8283
q: Can the donor choose who gets the scholarship? | They can set fair rules. They can't pick the person, or be most of the committee, without risking the deduction.
q: What if the purpose stops making sense? | Without a clause like the one here, you'd need a court. With it, the board can move the money to the nearest thing.
q: Can the donor get it back? | Not normally. A gift that can come back may not be deductible now. That's why this agreement moves it to another charity instead.
with: donor-receipt, grant-agreement, conflict-of-interest-policy, nonprofit-bylaws
---
@ Who
donor: Donor | Vincent and Laura Amadi
org: Charity | Riverside Community Garden Association
date: Date | 2027-06-10 | date
@ The gift
amount: Total | 60000 | money
parts: When it's paid | $20,000 by July 1, 2027\n$20,000 by July 1, 2028\n$20,000 by July 1, 2029 | lines
bind? What kind of promise is it? | *yes: A binding pledge | hope: A hope, not a debt
death? If the donor dies before it's all paid | *estate: The estate pays the rest | ends: The rest isn't owed
@ What it's for
for: The purpose | build and run a teaching garden for children at Alder Street School | long
kind? How will it be used? | *spend: Spent on the purpose | endow: Kept as an endowment
rate: Share spent each year, in percent | 4 | number
@ Thanks
name? Is there a name on it? | *yes: Yes | anon: No, they want to stay anonymous | no: No
naming: What will be named, and how | The Amadi Children's Garden, on a wooden sign at the gate | long
years: Years that the name stays | 20 | number
report: What you'll tell them, and when | a letter each December, with photos and what was spent | long
---
# Charitable gift agreement
**{donor}** (the **"Donor"**) is making a gift to **{org}** (the **"Charity"**), a 501(c)(3) organization. They agree to this on {date}.
## The gift {#gift}
a) The gift is **{amount}**, paid like this:
- {parts}
[bind=yes] b) **This is a binding pledge.** The Charity will plan, hire and build because of it. The Donor may pay early.
[bind=hope] b) **This is what the Donor hopes to give, and isn't a debt.** The Charity won't spend money that hasn't come.
[bind=yes][death=estate] c) If the Donor dies before it's all paid, their estate owes the rest.
[bind=yes][death=ends] c) If the Donor dies before it's all paid, the rest isn't owed.
d) The Donor may pay in money or in shares that are traded on an exchange. The Charity decides whether to accept anything else, and may sell what it's given.
> If the donor plans to pay from a donor-advised fund, choose "a hope." Paying off a binding personal pledge that way can cause tax trouble.
## What it's for {#purpose}
[kind=spend] a) The Charity will use the gift, and what it earns, only to {for}.
[kind=endow] a) The Charity will keep the gift as an endowment, and use what it spends each year only to {for}.
[kind=endow] b) It invests the gift with its other endowments. Each year it may spend about {rate} percent of the average value over the last three years. It may spend more or less if the law and good sense call for that.
[kind=spend] b) The Charity may start spending as soon as each payment arrives. It keeps track of this money separately in its books.
c) The Charity alone decides how to do that: who to hire, what to build, and who benefits. The Donor can offer ideas.
> Keep the purpose as wide as the donor can live with. "Teaching children to garden" will outlast "at Alder Street School."
## If things change {#change}
a) If the purpose becomes impossible, wasteful or against the law, the Charity's board will first talk with the Donor, if it can.
b) It may then use the money for the purpose that comes closest to what the Donor wanted.
c) If the Charity closes, what's left goes to another 501(c)(3) organization with a similar purpose.
d) The money never comes back to the Donor.
## Thanks {#thanks}
[name=yes] a) In thanks, the Charity will use this name: {naming}. It stays for {years} years, or as long as the place does if that's shorter.
[name=yes] b) If the place is moved or rebuilt, the Charity will offer a similar one.
[name=yes] c) **The Charity may take the name down** if a payment is more than 180 days late, or if the board decides, by a vote of two-thirds and after hearing the Donor, that keeping it would seriously hurt the Charity's good name. That doesn't give anyone the money back.
[name=anon] a) The Donor wants to stay anonymous. Only the board, the staff who need to know, and the tax authorities will know the name.
[name=no] a) The Donor hasn't asked for anything to be named.
d) The Donor gets nothing of value in return for this gift.
> Write the way out while everyone is happy. More than one museum has wished that it had.
## Keeping in touch {#report}
The Charity sends the Donor {report}, and a tax receipt for each payment.
## Taxes and advice {#tax}
The Charity can't promise how the gift will be taxed. The Donor should ask their own adviser before signing.
+law Oregon | the state courts in Lane County, Oregon
+general
+sign donor | {donor}
+sign charity | {org} | by
`;
