export default String.raw`
slug: warranty-deed
title: *Warranty* deed
name: Warranty deed
also: general warranty deed, special warranty deed, grant deed, statutory warranty deed, limited warranty deed
use: Passes ownership of a home or land to a buyer, with the seller's promise that the title is good.
kind: record
area: real-estate
when: You've sold a home or land and it's closing day.
not: You're giving it to family or your own trust and nobody's paying. A [quitclaim-deed] is usually enough.
sign: Every owner signs in front of a notary, and often a husband or wife who isn't an owner. Record it the same day.
state: Florida, Georgia, South Carolina, Connecticut, Louisiana | need two witnesses as well as a notary.
state: California | uses a grant deed, which makes two promises and no more. New York often uses a "bargain and sale" deed.
state: Many states | charge a transfer tax when the deed is recorded, and won't record it without their own form.
law: How a deed must be signed, in one state | Fla. Stat. § 689.01 | https://m.flsenate.gov/Statutes/689.01
law: Reporting the sale of a home to the IRS | IRS, About Form 1099-S | https://www.irs.gov/forms-pubs/about-form-1099-s
q: General or special? | A general warranty covers every problem with the title, whenever it began. A special warranty covers only what happened while the seller owned it. Buyers of homes usually get the general one.
q: Do I still need title insurance? | Yes. A seller's promise is only as good as the seller's bank account years from now. Title insurance is a one-time cost and lasts as long as you own the home.
with: home-purchase-agreement, quitclaim-deed
---
@ The deed
back: After recording, send it to | North Shore Title Company, 30 Waterfront Drive, Two Harbors, MN 55616 | long
date: Date | 2027-05-28 | date
from: Sellers, and whether they're married | Walter Brandt, a single man
from_address: Sellers' address | 9 Harbor View, Two Harbors, MN 55616 | long
to: Buyers | Tomas Solberg and Ingrid Solberg, a married couple
to_address: Buyers' mailing address | 14 Lark Hill Road, Two Harbors, MN 55616 | long
share? How the buyers own it | *equal: Together, and the survivor gets it all | parts: In shares, and each can leave theirs to anyone | one: There's only one buyer
@ The land
county: County and state | Lake County, Minnesota
home: Street address | 14 Lark Hill Road, Two Harbors, MN 55616 | long
parcel: Parcel or tax number | 29-5460-02070
legal: Legal description, copied from the last deed | Lot 7, Block 2, Lark Hill Addition, Lake County, Minnesota | long
@ The promise
paid: Price, or what the law lets you say in its place | $10 and other good and valuable consideration
kind? How far the promise goes | *general: Every problem with the title | special: Only problems from the seller's time
except: What the promise doesn't cover | property tax for this year and later, recorded utility easements, and the rules of the Lark Hill Addition | long
---
# {kind=general:Warranty deed}{kind=special:Special warranty deed}
**After recording, return to:** // {back}
**Send tax bills to:** // {to}, {to_address}
**{from}** (the **"Grantor"**), of {from_address}, for {paid}, which the Grantor has received, **grants, conveys and warrants** on {date} to **{to}** (the **"Grantee"**), of {to_address}, this land and everything built on it:
**County and state:** {county} // **Address:** {home} // **Parcel number:** {parcel}
**Legal description:** {legal}
> The county may add the price to its records from the tax form, so many deeds say only "$10 and other consideration".
[share=equal] The Grantees take it **as joint tenants with right of survivorship, and not as tenants in common**. When one dies, the other owns all of it.
[share=parts] The Grantees take it **as tenants in common**, in equal shares. Each may leave their share to anyone.
### What the Grantor promises
The Grantor promises the Grantee, and everyone who owns the land after them, that:
1) the Grantor owns the land and has the right to sell it
2) it's free of loans, liens and other claims, except those listed below
3) nobody with a better right will disturb the Grantee's ownership
4) the Grantor will sign anything more that's needed to make the title good
5) {kind=general:the Grantor will defend the title against anyone who claims a right to the land}{kind=special:the Grantor will defend the title against anyone whose claim comes from something the Grantor did or allowed, and against nobody else}
### What the promises don't cover
{^except}.
> Read this list closely if you're the buyer. Everything here becomes your problem at closing.
+sign grantor | {from}
+sign grantor_two | Signature of a second Grantor, or of the Grantor's husband or wife:
+witness 2
+notary {from}
`;
