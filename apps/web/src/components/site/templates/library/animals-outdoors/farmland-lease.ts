export default String.raw`
slug: farmland-lease
title: *Farmland* lease
name: Farmland lease
also: farm lease agreement, cash rent farm lease, crop share lease, agricultural land lease, cropland rental agreement, field rental agreement, garden plot lease
use: Rents a field for crops, for cash or a share of the harvest, and protects the soil for whoever comes next.
kind: contract
area: real-estate
when: You own land and don't farm it, or you farm land that you don't own.
not: It's only grass for animals. Use the [grazing-lease]. For a building in town, use the [commercial-lease].
sign: The landowner and the farmer. If a couple or a family owns it, everyone on the deed signs.
state: Iowa | a farm lease goes on for another crop year unless one side gives written notice, by September 1, to end it on March 1.
state: Other farm states | have rules like that, each with its own date. Look yours up before you count on the last day.
state: Long leases | some states cap how long farmland can be rented, and a lease of several years should be recorded.
law: Iowa's rule on farm leases | Iowa Code § 562.6 | https://www.legis.iowa.gov/docs/code/562.6.pdf
law: Rent, crop shares and tax | IRS, Farmer's Tax Guide | https://www.irs.gov/publications/p225
law: Crop shares when the owner doesn't farm | IRS, Form 4835 | https://www.irs.gov/forms-pubs/about-form-4835
q: Cash rent or a share? | Cash is simple, and the farmer carries the risk. A share splits good years and bad ones, and needs trust and good records.
q: What does the soil need in writing? | A soil test at the start and one at the end. It's the only way to know if the land was fed or mined.
with: grazing-lease, beehive-placement, hunting-lease, commercial-lease
---
@ The people
land: Landowner | The Halvorsen Family Trust, Karin Halvorsen, trustee
farmer: Farmer | Desmond Oyelaran, Oyelaran Farms
date: Date | 2027-01-15 | date
@ The land
where: Fields, with acres that can be farmed | the north and east fields, 118 acres that can be farmed, in Section 14, Story County, Iowa | long
fsa: Farm Service Agency farm and tract numbers | farm 3307, tract 1120
from: From | 2027-03-01 | date
until: Until | 2030-02-28 | date
crop: What may be grown | corn, soybeans, oats and hay, and never the same row crop three years in a row
@ The rent
rent? Rent | *cash: Cash | share: A share of the crop
cash: For each acre, each year | 245 | money
total: Total each year | 28910 | money
split: The landowner's share of the crop, in percent | 50 | number
costs: The landowner's share of costs, in percent | 50 | number
@ The soil
till? Plowing | *less: No more than needed, and none on slopes | own: The farmer decides
cover? Cover crop in winter | *yes: Yes | no: Not required
lime: Who pays for lime and drain tile | the landowner, if both agreed first. If the farmer pays, it's paid back over five years when the lease ends sooner. | long
hunt? Who can hunt there | *land: The landowner | farmer: The farmer
---
# Farmland lease
**{land}** (the **"Landowner"**) rents **{where}** (the **"Land"**), {fsa}, to **{farmer}** (the **"Farmer"**). This is dated {date}.
## How long {#term}
a) From **{from}** until **{until}**.
b) Either side can say, in writing and by September 1 of the last year, that it wants to end or change this. If the state's law asks for an earlier or a different notice, that rule wins. If nobody says anything, it goes on for one more crop year on the same terms.
c) If a crop is still in the field on the last day through no fault of the Farmer, the Farmer has 45 days to bring it in.
## Rent {#rent}
[rent=cash] a) The rent is **{cash} for each acre, {total} a year**: half on March 1, and half on December 1.
[rent=cash] b) The Farmer carries the risk of prices and weather, and gets the crop insurance and the farm program payments.
[rent=share] a) The Landowner gets **{split} percent of the crop**, delivered to the elevator that the Landowner names, and pays {costs} percent of the seed, fertilizer and chemicals. The Farmer provides the machines and the work.
[rent=share] b) Crop insurance and farm program payments are split the same way as the crop. The Farmer shows the scale tickets within 10 days after harvest.
> {rent=cash:Prices move. Some leases add a bonus when the price and the yield together pass a number that you choose in advance.}{rent=share:A landowner who helps to decide what's planted may owe self-employment tax on the crop. Ask a tax preparer before you choose.}
## Farming well {#farming}
a) The Farmer grows {crop}, and farms the way a careful neighbor would.
b) {till=less:The Farmer plows no more than needed, and never on slopes.}{till=own:The Farmer decides how to till.} {cover=yes:Every field that's bare after harvest gets a cover crop by October 15.}
c) **We test the soil together this spring and again in the last fall**, and the Farmer puts back what the crops take out.
d) The Farmer keeps a record of everything that's spread or sprayed, follows the label, stays back from wells, streams and hives, and gives the Landowner a copy each winter.
e) The Farmer keeps grass waterways, terraces, fence rows and ditches in shape, and cuts noxious weeds.
f) Lime and tile: {lime}
> Three things show whether a tenant loves the land: the soil test, the waterways, and what the field looks like in January.
## Using the Land {#use}
a) The Farmer uses the Land only for farming, and doesn't rent it on without a written yes.
b) The Landowner can come and look at any time, and may let others put in wind, solar or cell equipment only after paying the Farmer for the crop that's lost.
c) {hunt=land:Hunting rights stay with the Landowner, who warns the Farmer about dates.}{hunt=farmer:The Farmer can hunt there, with family and friends, following the state's rules.}
d) Nobody builds, clears trees, or changes the drainage unless both agree in writing about who pays and who keeps it.
## Taxes and insurance {#insurance}
The Landowner pays the property tax. The Farmer carries at least $1,000,000 in farm liability insurance, and names the Landowner on it.
## If something goes wrong {#wrong}
a) If rent is 30 days late or a serious promise is broken, the other side says so in writing. If it isn't fixed within 30 days, this can be ended after harvest, as the state's law allows.
b) If the Land is sold, the new owner has to respect this lease until it ends.
c) If the Farmer dies, the family can finish the season, or end this after harvest.
+law Iowa | the state courts in Story County, Iowa
+general
+sign landowner | {land}
+sign farmer | {farmer}
`;
