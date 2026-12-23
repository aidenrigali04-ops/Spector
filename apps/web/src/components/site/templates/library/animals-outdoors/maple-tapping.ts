export default String.raw`
slug: maple-tapping
title: *Maple tapping* lease
name: Maple tapping lease
also: sugarbush lease, sap lease agreement, maple tap rental agreement, maple syrup land lease, sugar bush rental contract, birch tapping agreement
use: Rents trees by the tap, says how to drill without hurting them, and who fixes the lines when a moose walks through.
kind: contract
area: real-estate
when: You have maples and no evaporator, or an evaporator and not enough maples.
not: You're selling the trees themselves. Use the [firewood-timber-sale].
sign: The landowner and the sugarmaker. A lease of several years should be recorded, or at least say what happens if the land is sold.
state: Vermont, New York, Maine and Michigan | have programs that lower the tax on working forest. Ask whether tapping fits yours.
law: Contracts for things that grow on land | UCC § 2-107 | https://www.law.cornell.edu/ucc/2/2-107
q: What's a tap worth? | In surveys from Vermont, most leases fall between 50 cents and $1.25 a tap each year, with more near big sugarhouses. Some follow the price of syrup.
q: Does it hurt the trees? | Not if you follow the rules here: healthy trees, one new hole a year, away from last year's.
with: beehive-placement, farmland-lease, firewood-timber-sale, easement-agreement
---
@ The people
land: Landowner | Agnes and Rolf Tanner
maker: Sugarmaker | Ridge Fire Maple, Colette Dube
date: Date | 2027-09-01 | date
@ The woods
where: Which woods | about 40 acres of sugar maple above the upper meadow at 602 Tunbridge Road, Royalton, Vermont | long
taps: Taps, at most | 2200 | number
way: Roads and trails | the log road from Tunbridge Road, by truck on frozen ground and by side-by-side the rest of the year | long
@ The money
rent: Rent for each tap, each year | 1.1 | money
extra? If syrup prices rise | *share: The rent rises with them | none: The rent stays the same
base: Bulk price of syrup today, for a pound | 2.35 | money
jars: Syrup for the landowner, each year | two gallons
@ The trees
thick: Thinnest tree that may be tapped, in inches | 10 | number
two: Second tap only on trees over, in inches | 18 | number
@ How long
from: From | 2027-10-01 | date
until: Until | 2037-05-31 | date
out: Months to remove everything at the end | 6 | number
---
# Maple tapping lease
**{land}** (the **"Landowner"**) lets **{maker}** (the **"Sugarmaker"**) tap maple trees in {where} (the **"Woods"**). This is dated {date}.
## What the Sugarmaker can do {#can}
a) Drill up to **{taps} taps** each year, run tubing and pumps, collect the sap and take it away. The sap belongs to the Sugarmaker.
b) Use these roads: {way}. The Sugarmaker fixes the ruts by June 1, and closes the gates.
c) Cut brush, and dead or leaning trees that threaten the lines. **Any other tree needs a yes first.**
## Looking after the trees {#trees}
a) No tree under **{thick} inches** across at chest height is tapped. A second tap is only for trees over {two} inches, and there's never a third.
b) One new hole for each tap, no deeper than two inches, at least six inches to the side and twelve inches up or down from old ones.
c) Sick trees, and trees that caterpillars stripped, rest until they've recovered.
d) **Every tap comes out within three weeks after the season ends.**
e) Lines hang from trees that can carry them, and nothing is nailed in.
> Walk the woods together every April. Look at last year's holes: a healthy tree closes one in about two years.
## Rent {#rent}
a) The rent is **{rent} for each tap, each year**, paid by May 1. The Sugarmaker counts the taps in February and shows the count.
[extra=share] b) If the bulk price of syrup goes above or below {base} a pound, the rent for that year moves by the same percentage, but never below {rent}.
[extra=none] b) The rent stays the same for the whole time.
c) The Landowner also gets {jars}. It's the part that people remember.
## Sharing the woods {#share}
a) The Landowner can still walk, ski, hunt and cut firewood, away from the lines, and tells the Sugarmaker before logging or shooting there.
b) The Landowner won't cut, or let anyone cut, the maples that are being tapped.
c) If a branch, a squirrel or a moose breaks a line, the Sugarmaker fixes it. If the Landowner or a guest does it, the Landowner pays for the parts.
d) If a storm or a disease takes more than a quarter of the taps, either side can ask to change the rent or end this.
## Whose things {#things}
Tubing, tanks, pumps and sheds stay the Sugarmaker's, even when they're fastened to the ground. The power is on the Sugarmaker's own meter.
## Insurance {#insurance}
The Sugarmaker carries at least $1,000,000 in liability insurance, names the Landowner on it, and pays for harm that comes from the work.
## How long {#term}
a) From **{from}** until **{until}**.
b) New lines take years to pay for. So **the Landowner can end this early only if the Sugarmaker breaks it** and doesn't fix that within 30 days after a written notice. The Sugarmaker can end it with 60 days' notice after any season.
c) If the land is sold, the new owner takes over this lease. We'll sign a one-page notice of it, so that it can be recorded.
d) At the end, the Sugarmaker has {out} months to take everything out, down to the last spout.
+law Vermont | the state courts in Windsor County, Vermont
+general
+sign landowner | {land}
+sign sugarmaker | {maker}
`;
