export default String.raw`
slug: co-ownership-agreement
title: Property *co-ownership* agreement
name: Property co-ownership agreement
also: buy a house with a friend, tenants in common agreement, TIC agreement, joint property agreement, house sharing ownership contract, family home co-ownership, vacation home sharing agreement
use: For friends, relatives or partners who buy a home together: who pays, who lives there, and how someone gets out.
kind: contract
area: real-estate
when: Two or more people who aren't married to each other are buying one property.
when: Brothers and sisters have inherited a house and are keeping it.
not: You're a couple living in a home one of you owns. Use the [cohabitation-agreement].
not: You're buying to rent it out as a business. Set up an LLC with the [llc-operating-agreement].
sign: Every owner, before or on the day you buy. A notary lets you put a short notice of it on the land records.
state: Every state | lets any co-owner ask a court to force a sale. This agreement puts a slower, fairer path first.
state: California | has a law that lets co-owners buy out the one who asks for a sale, at a price an appraiser sets.
law: Buying out the co-owner who wants to sell, in California | Cal. Civ. Proc. Code § 874.317 | https://california.public.law/codes/code_of_civil_procedure_section_874.317
law: What each owner can deduct | IRS, Publication 936, Home mortgage interest | https://www.irs.gov/publications/p936
q: Joint tenants or tenants in common? | Joint tenants own equal shares, and the survivor gets the whole. Tenants in common can own different shares, and leave theirs to anyone. Friends usually want the second.
q: What if one of us stops paying the mortgage? | The bank can come after all of you for all of it. That's why this agreement has a cushion, a deadline and a way to buy the other out.
q: What if we fall out? | Then you'll be glad you wrote down how the price is set. Couples get a divorce court. Friends get nothing unless they've agreed on it first.
with: cohabitation-agreement, home-purchase-agreement, roommate-agreement, quitclaim-deed
---
@ Who and what
first: First owner | Hana Kobayashi
second: Second owner | Beatriz Fontaine
home: The property | 1426 NE Going Street, Portland, OR 97211
price: Purchase price | 540000 | money
date: Date | 2027-05-03 | date
@ What each puts in
one_in: First owner's down payment | 65000 | money
two_in: Second owner's down payment | 43000 | money
one: First owner's share, in percent | 55 | number
two: Second owner's share, in percent | 45 | number
@ Every month
costs: How the monthly costs are split | The mortgage, property tax, insurance and repairs by ownership share. Utilities half each. | long
cushion: Kept in the joint account for repairs | 6000 | money
big: Repairs both must agree to, above | 1000 | money
@ Living there
live: Who lives where | Hana upstairs and Beatriz in the garden apartment. The yard, laundry and garage are shared. | long
rent? Renting out a part of it | *ask: Only if both agree | free: Each may rent out their own part
@ Getting out
wait: Years before anyone can sell | 3 | number
days: Days to decide on buying the other out | 60 | number
---
# Property co-ownership agreement
**{first}** and **{second}** (the **"Owners"**) are buying {home} (the **"Property"**) together for {price}. This agreement is made on {date}.
## Who owns what {#own}
a) {first} owns {one}% and {second} owns {two}%, as **tenants in common**. The deed will say so.
b) {first} put in {one_in}, and {second} put in {two_in}. When the Property is sold, each gets that back first, without interest.
c) If one Owner dies, their share goes to whoever their will names, and that person is bound by this agreement.
> Read the deed before you sign it. In some states a deed that says nothing gives you equal shares, whatever you paid.
## Paying for it {#paying}
a) The monthly costs are split like this: {costs}
b) Each Owner pays their part into a joint account by the 25th, and the bills are paid from it. The account keeps {cushion} for repairs, topped up by share.
c) If an Owner can't pay, the other may pay for them. That's a loan at 6% a year, and it comes out of their share of the sale if it isn't paid back.
d) **If someone is 90 days behind**, the other may start a buyout under part {#out}, without waiting for the years in it to pass.
> The mortgage is a promise to the bank by all of you. It doesn't care which of you is behind.
## Living there {#living}
a) {live}
b) Each looks after their own part and keeps it insured inside. Neither changes the outside, or anything shared, without the other's yes.
c) {rent=ask:Nobody rents out any part of the Property unless both agree in writing.}{rent=free:Each may rent out their own part, picks their own tenants, keeps the rent, and answers for the damage.}
d) A partner may move in. That doesn't give them a share.
## Repairs and changes {#repairs}
Small repairs come out of the joint account. Anything over {big} needs both Owners, unless it's an emergency. If an Owner pays for an improvement alone, write down whether they'll get it back at the sale. If nothing is written, they won't.
## Getting out {#out}
a) Nobody sells their share, or asks a court to divide the Property, for {wait} years from today, unless both agree or part {#paying}(d) applies.
b) After that, an Owner who wants out tells the other in writing. **The other has {days} days to choose to buy them out.**
c) The price is the Property's value, less what's owed on it and 4% for the costs of a sale, times that Owner's share, after the down payments are counted. If they can't agree on the value, each hires a licensed appraiser, and they use the average.
d) The buyer has 90 more days to pay, and has to get the other Owner off the mortgage.
e) If nobody buys, the Property is put up for sale with an agent both accept, and both take any offer within 3% of the asking price.
> The clause that matters most. Without it, the only way out is a lawsuit called partition, and it eats the money you're fighting over.
## No surprises {#surprises}
Neither Owner will borrow against the Property, let a lien stay on it for more than 30 days, or sell their share to a stranger without offering it to the other first at the same price.
+general
+disputes Oregon | the state courts in Multnomah County, Oregon
+sign first_owner | {first}
+sign second_owner | {second}
`;
