export default String.raw`
slug: quitclaim-deed
title: *Quitclaim* deed
name: Quitclaim deed
also: quit claim deed, non-warranty deed, deed to add a spouse, deed to transfer property to family, deed to an LLC or trust
use: Passes on whatever share of a home or land you own, with no promise about what that is.
kind: record
area: real-estate
when: You're moving a home into a trust or your own company, adding or removing a husband or wife, or giving it to family.
not: You're selling to a stranger. They'll want a [warranty-deed].
not: You want it to pass only when you die. See the [transfer-on-death-deed].
sign: The person giving it up signs in front of a notary. Then record it at the county office where the land is.
state: Florida, Georgia, South Carolina, Connecticut, Louisiana | need two witnesses as well as a notary.
state: California | asks for a change of ownership form with the deed. Many other states ask for a tax form of their own.
state: Texas | title companies distrust quitclaims there. Ask about a special warranty deed.
law: Transfers a lender can't use to call in a home loan | 12 U.S.C. § 1701j-3(d) | https://www.law.cornell.edu/uscode/text/12/1701j-3
law: How a deed must be signed, in one state | Fla. Stat. § 689.01 | https://m.flsenate.gov/Statutes/689.01
law: Reporting transfers to companies and trusts: the rule a court has thrown out for now | FinCEN, Residential Real Estate Rule | https://www.fincen.gov/rre
q: Does this get me off the loan? | No. A deed changes who owns the home, not who owes the bank. To get off the loan, someone has to refinance it or the lender has to let you go in writing.
q: Should I put my child on the deed to avoid probate? | Think twice. Your child's debts and divorce can reach the home, and they may pay far more tax when it's sold than if they'd inherited it. A trust or a deed that works at death is often better.
q: Do I have to report a transfer to my company or trust? | Not at the moment. A federal court threw out the reporting rule in March 2026, and the government has appealed. Look at FinCEN's page before you record.
with: warranty-deed, transfer-on-death-deed, living-trust
---
@ The deed
back: After recording, send it to | Marguerite Bell, 402 Pecan Grove, Baton Rouge, LA 70806 | long
date: Date | 2027-03-18 | date
from: Who's giving it up, and whether they're married | Marguerite Bell, a widow
from_address: Their address | 402 Pecan Grove, Baton Rouge, LA 70806 | long
to: Who's getting it | Marguerite Bell, as trustee of the Bell Family Trust dated March 1, 2027 | long
to_address: Their mailing address | 402 Pecan Grove, Baton Rouge, LA 70806 | long
share? If more than one person is getting it | *one: Only one person or trust | equal: They own it together, and the survivor gets it all | parts: They own shares, and each can leave theirs to anyone
@ The land
county: County or parish, and state | East Baton Rouge Parish, Louisiana
home: Street address | 402 Pecan Grove, Baton Rouge, LA 70806 | long
parcel: Parcel or tax number | 008-4127-3
legal: Legal description, copied from the last deed | Lot 14, Pecan Grove Subdivision, as shown on the official plan on file with the clerk of court, Plan Book 9, page 77 | long
last: The last deed, and where it's recorded | the deed dated June 3, 1998, Original 412, Bundle 10889
@ What it's for
paid: What's being paid | $10
why: Reason, if you'd like to state it | This transfer is into the owner's own living trust. Nothing of value was paid for it. | long
---
# Quitclaim deed
**After recording, return to:** // {back}
**Send tax bills to:** // {to}, {to_address}
> Many counties want the top three inches of the first page left empty for their stamp. Ask before you print.
**{from}** (the **"Grantor"**), of {from_address}, for {paid} and other good reasons, **conveys and quitclaims** on {date} to **{to}** (the **"Grantee"**), of {to_address}, all of the Grantor's right, title and interest in this land and everything on it:
**County and state:** {county} // **Address:** {home} // **Parcel number:** {parcel}
**Legal description:** {legal}
> Copy the legal description letter by letter from the last deed. A street address isn't enough, and one wrong number can mean a lawsuit to fix it.
The Grantor got this land by {last}.
[share=equal] The Grantees take it **as joint tenants with right of survivorship, and not as tenants in common**. When one dies, the others own all of it.
[share=parts] The Grantees take it **as tenants in common**, in equal shares. Each may leave their share to anyone.
**This is a quitclaim. The Grantor makes no promise that they own the land, or that it's free of loans, liens or other claims.**
{why?:{why}}
> If you're married, or the home is where your family lives, your husband or wife may have to sign even if their name isn't on the last deed.
+sign grantor | {from}
+sign grantor_two | Signature of the Grantor's husband or wife, if there is one:
+witness 2
+notary {from}
`;
