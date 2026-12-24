export default String.raw`
slug: equipment-rental
title: *Equipment* rental agreement
name: Equipment rental agreement
also: equipment lease, tool rental agreement, machinery rental contract, camera rental agreement, tractor rental agreement
use: You rent out a machine, tools or gear for a while, and get it back in the shape it left.
kind: contract
area: business
when: You're lending or borrowing equipment worth real money: a skid steer, a camera kit, a tent, a sound system.
not: The renter will own it at the end. That's a sale on installments; talk to a lawyer about a [security-agreement].
not: You're renting out a car. Use the [car-rental-private].
sign: Both sides sign before the equipment leaves. Take photographs together at pickup and return.
state: Some states | limit what a rental business can keep from a deposit, or ask for exact words about damage waivers. Check if you rent to the public.
law: Leases of goods, in the states' commercial code | U.C.C. § 2A-103 | https://www.law.cornell.edu/ucc/2A/2A-103
q: What if the renter gets hurt using it? | This agreement has the renter accept the ordinary risks and carry insurance. It can't protect you if you knew the machine was dangerous and said nothing.
q: How big a deposit should I take? | Enough to cover the insurance deductible or the likeliest repair. For something easily resold, take more.
with: purchase-agreement-goods, bill-of-sale, security-agreement
---
@ Who
owner: Owner | Tallgrass Equipment, LLC
renter: Renter | Two Rivers Landscaping
renter_address: Renter's address and phone | 19 Canal Street, Easton, PA 18042, (555) 010-0142 | long
@ The equipment
item: Equipment, with make, model and serial number | 2024 Kestrel K70 skid steer, serial KS70-11482, with bucket and auger | long
condition: Condition now, with hours or marks | 612 hours on the meter; scrape on the left door; everything works | long
value: What it would cost to replace | 38000 | money
@ The rental
start: Pickup | 2027-04-12 | date
end: Return by | 2027-04-16 | date
rate: Rent | $310 a day
total: Total rent | 1550 | money
deposit: Deposit | 1000 | money
late: Charge for each day late | 400 | money
deliver? Delivery | *pickup: The renter picks it up and brings it back | owner: The owner delivers and collects it
---
# Equipment rental agreement
**{owner}** (the **"Owner"**) rents this equipment (the **"Equipment"**) to **{renter}** of {renter_address} (the **"Renter"**):
{item}
## The rental {#rental}
a) The rental starts on {start} and the Equipment is due back by 5:00 p.m. on {end}.
b) The rent is {rate}, {total} in all, paid before the Equipment leaves. A deposit of {deposit} is paid at the same time.
c) {deliver=pickup:The Renter picks up the Equipment and brings it back, with a vehicle and straps fit for it.}{deliver=owner:The Owner delivers the Equipment and collects it. The Renter will have the way clear and someone there.}
d) Each day late costs {late}. The Renter can ask for more time, and has it once the Owner says yes in writing.
## Its condition {#condition}
a) Both have looked at the Equipment. Its condition now is: {condition}.
b) The Renter has been shown how it works, or already knows, and has the manual and the safety gear that goes with it.
c) If something's wrong when the Renter first uses it, they'll stop and call the Owner that day. The Owner will fix it, replace it or refund the rent for the time lost.
> Photograph all four sides, the meter and every existing scratch, with both of you there. It takes two minutes and settles nearly every deposit argument.
## Using it {#use}
The Renter will:
a) use it only for what it's made for, within its limits, and as the manual says;
b) let only trained adults use it, sober and with the right safety gear;
c) check fuel, oil and tires each day, and keep it locked when no one's using it;
d) call 811 before digging, where that applies; and
e) keep it in the area where the Renter works, and not lend it, change it or take it apart.
## Damage and loss {#damage}
a) The Renter is responsible for the Equipment from pickup until it's back. Ordinary wear is the Owner's.
b) If it's damaged, the Renter pays for the repair and for the rent lost while it's being repaired, up to 14 days. If it's lost, stolen or can't be repaired, the Renter pays {value}, less what the Owner's insurance pays.
c) The Renter will report damage at once and a theft to the police the same day, and won't try to repair it.
d) The Renter's insurance covers the Equipment for its full value and carries at least $1,000,000 for injury and damage to others. The Renter will show proof before pickup.
> Ask to see the certificate. "I'm covered" often turns out to mean the renter's truck and not your machine.
## Injury {#injury}
Machines like this can seriously hurt people. The Renter accepts the ordinary risks of using it, and will cover the Owner for claims by others that come from how the Renter used it. This doesn't cover harm caused by a defect the Owner knew about and didn't mention, or by the Owner's own carelessness.
## Getting the deposit back {#deposit}
The Renter returns the Equipment clean and with a full tank. The Owner checks it with the Renter there and returns the deposit within seven days, less any amount owed under this agreement, with a list of what was taken and why.
## If something goes wrong {#default}
If the Renter doesn't pay, breaks this agreement or goes bankrupt, the Owner may end the rental and take the Equipment back, peacefully and without breaking in. The Equipment is always the Owner's, and the Renter can't sell or pledge it.
+law Pennsylvania | the state courts in Northampton County, Pennsylvania
+general
+sign owner | {owner} | by
+sign renter | {renter} | by
`;
