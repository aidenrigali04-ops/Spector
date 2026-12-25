export default String.raw`
slug: transfer-on-death-deed
title: *Transfer on death* deed
name: Transfer on death deed
also: TOD deed, beneficiary deed, ladybird deed alternative, avoid probate house deed, revocable transfer on death deed
use: Leaves your home to someone when you die, without probate, and changes nothing while you live.
kind: record
area: estate-planning
when: Your home is your main asset, you know who should have it, and your state allows this deed.
not: Your state doesn't have it. A [living-trust] works everywhere.
not: You want them to own it now. Use the [quitclaim-deed] or the [warranty-deed].
sign: You, in front of a notary. Add two witnesses, which New York and some others need. **Record it before you die**, or it's worth nothing.
state: About two states in three | allow it. New York joined in 2024. Florida, New Jersey, Pennsylvania and Connecticut are among those that don't.
state: California, Texas, Illinois and others | have wording or a form of their own that the county expects. Look there first.
state: Deadlines to record | some states allow only a short time after signing. Go the same week.
law: One state's law, with its form | Minn. Stat. § 507.071 | https://www.revisor.mn.gov/statutes/cite/507.071
law: Medicaid claims after someone dies | 42 U.S.C. § 1396p(b) | https://www.law.cornell.edu/uscode/text/42/1396p
law: What the home is worth for tax when they sell it: its value the day you died | 26 U.S.C. § 1014 | https://www.law.cornell.edu/uscode/text/26/1014
q: Can I change my mind? | Yes, until you die. Record a paper that cancels it, or record a new one. Tearing it up isn't enough, and a will can't undo it.
q: Does the mortgage go away? | No. They get the home with the loan, the taxes and any liens on it. They can turn it down.
q: Can Medicaid still make a claim? | In some states, yes. If you may need nursing home care, talk to a lawyer before you sign.
with: quitclaim-deed, last-will, living-trust
---
@ You
owner: Owner, exactly as on your deed | Josephine Marie Tran
status: Married or single | a single woman
address: Your mailing address | 418 Larkspur Avenue, Duluth, MN 55803 | long
@ The property
place: Address of the property | 418 Larkspur Avenue, Duluth, MN 55803 | long
county: County and state | St. Louis County, Minnesota
parcel: Parcel number | 010-2710-01450
legal: Legal description, copied from your deed | Lot 14, Block 6, Lakeview Division of Duluth, according to the recorded plat | long
@ Who gets it
who: Who gets it | my son, Peter Tran, of Saint Paul, Minnesota
share? If there's more than one | *equal: Equal shares, each their own | joint: Together, and the last one living keeps it all
back: If none of them is living | my granddaughter, Mai Tran, of Saint Paul, Minnesota
date: Date | 2027-03-18 | date
---
# Transfer on death deed
**After recording, return to:** {owner}, {address}
**Parcel number:** {parcel}
> Leave the top right corner of the first page empty. The recorder stamps there.
### Read this before you sign
This deed gives your property to the person you name **when you die**. Until then it's still all yours: you can sell it, mortgage it or change your mind. It must be recorded in the county where the property is before you die.
## Owner {#owner}
I'm **{owner}**, {status}. I own this property.
## Property {#property}
The property is at {place}, in {county}. Its legal description is:
{legal}
> Copy this from your own deed, letter for letter. A street address alone isn't enough, and one wrong lot number can undo everything.
## Who gets it when I die {#who}
a) When I die, I transfer my interest in the property to **{who}**. If I've named more than one person, they take it {share=equal:in equal shares, each owning their own part}{share=joint:together, and the last of them living owns it all}.
b) If nobody named above outlives me, I transfer it to **{back}**.
## What this deed does and doesn't do {#effect}
a) It takes effect only when I die. Until then, the people named here have no rights in the property, their creditors can't touch it, and I don't need to tell them.
b) I can cancel it at any time by recording a signed paper that says so, or a new transfer on death deed. My will can't change it.
c) It cancels every earlier transfer on death deed I've recorded for this property.
d) The property passes with the mortgages, taxes and liens that are on it when I die, and with no promises about the title.
Signed on {date}.
+sign owner | {owner}
+witness 2
+notary {owner}
`;
