export default String.raw`
slug: home-improvement-contract
title: *Home improvement* contract
name: Home improvement contract
also: remodeling contract, renovation agreement, contractor agreement for homeowners, kitchen remodel contract, roofing contract, residential construction contract
use: Hires a contractor to repair or remodel a home, with a fixed scope, payments tied to progress and a right to cancel.
kind: contract
area: real-estate
when: You're having work done on your home, or you do that work for homeowners.
not: It's a small job for a day or two. Use the [handyman-agreement].
not: You're a contractor hiring another one. Use the [subcontractor-agreement].
sign: The homeowner and the licensed contractor, before any work or money.
state: California | needs a written contract for most jobs, and caps the down payment at $1,000 or 10 percent, whichever is less.
state: New York, New Jersey, Pennsylvania, Maryland, Massachusetts and others | need a written contract with set contents, and a registered or licensed contractor. A third is a common limit on the deposit.
law: Three business days to cancel a sale made at your home | 16 C.F.R. § 429.1 | https://www.law.cornell.edu/cfr/text/16/429.1
law: Work that disturbs paint in a home built before 1978 | 40 C.F.R. § 745.85 | https://www.law.cornell.edu/cfr/text/40/745.85
law: The pamphlet a contractor must hand over first | 40 C.F.R. § 745.84 | https://www.law.cornell.edu/cfr/text/40/745.84
q: How much should I pay up front? | As little as covers the special materials, and never more than your state allows. Then pay as each stage is finished. Keep back at least a tenth until everything on the list is done.
q: I paid the contractor. Why is a supplier asking me for money? | In most states a supplier or worker who wasn't paid can put a claim, called a lien, on your home. That's why this contract asks for a [lien-waiver] with every payment.
q: How do I check a contractor? | Look up the license on your state's website, call the insurance company to confirm the policy, and see one finished job. It takes an hour.
with: construction-change-order, lien-waiver, contractor-demand
---
@ Who
owner: Homeowner | Lena Fischer
owner_address: Address of the home | 2905 Alder Court, Boise, ID 83702 | long
builder: Contractor | Treasure Valley Kitchens, LLC
builder_address: Contractor's address and phone | 640 Franklin Road, Boise, ID 83705, (555) 010-0149 | long
license: License or registration number | RCE-48213
date: Date | 2027-03-08 | date
@ The work
work: What will be done | Take out the old kitchen, floor included\nMove the sink to the window, with new pipes and an outlet\nPut in 14 cabinets, a quartz counter and an oak floor\nPaint the walls and ceiling | lines
brands: Materials, with brands and models | Cabinets: Millbrook Shaker, white\nCounter: quartz, 3 centimeters, color "Fog"\nFaucet: model K-596, chosen by the owner | lines
not: What isn't included | appliances, and moving any wall | long
start: Work starts | 2027-04-12 | date
end: Work ends | 2027-05-28 | date
old? The home was built | *old: Before 1978 | new: In 1978 or later
@ The money
price: Price | 38400 | money
p1: Paid now | 1000 | money
s2: When the second payment is due | the old kitchen is out and the pipes and wires have passed inspection | long
p2: Second payment | 14000 | money
s3: When the third payment is due | the cabinets and counter are in | long
p3: Third payment | 15000 | money
p4: Last payment, when everything's finished | 8400 | money
late: Taken off for each day it's late | 75 | money
@ Afterwards
years: Years the work is guaranteed | 2 | number
cancel: Last day to cancel | 2027-03-11 | date
---
# Home improvement contract
This contract is made on {date} between **{owner}** (the **"Owner"**), for work at {owner_address} (the **"Home"**), and **{builder}** (the **"Contractor"**), of {builder_address}, license or registration number {license}.
**You, the buyer, may cancel this transaction at any time prior to midnight of the third business day after the date of this transaction. See the attached notice of cancellation form for an explanation of this right.**
> This sentence comes from a federal rule for sales made at someone's home. Keep it in bold, and hand over two copies of the last page.
## The work {#work}
a) The Contractor will:
- {work}
b) With these materials:
- {brands}
c) Not included: {not}.
d) The Contractor may use something else only if the Owner agrees in writing that it's just as good.
> Brand, model, color, number. If it isn't on this list, you'll be arguing about what "standard" means.
## Dates {#dates}
Work starts on {start} and ends on {end}. Weather, a hidden problem, or the Owner's changes can move the end, and the Contractor says so in writing within two days. Otherwise, {late} comes off the price for each day it's late.
## Price and payments {#price}
|| When | Amount
| Now | {p1}
| When {s2} | {p2}
| When {s3} | {p3}
| When everything's finished, inspected and cleaned up | {p4}
| **Total** | **{price}**
a) The Owner pays within five days after each stage is really finished.
b) With each payment, the Contractor gives the Owner signed papers from itself and from everyone it hired or bought from, saying they've been paid and give up any claim on the Home.
> Never pay ahead of the work. The money you hold is the only thing that brings a contractor back for the last cabinet door.
## Changes {#changes}
A change counts only when both sign a paper that says what changes, what it costs and how many days it adds. If the Contractor finds something nobody could see, such as rot in a wall, it stops that part, shows the Owner, and gives a price first.
## Permits and rules {#permits}
The Contractor gets the permits and inspections, does the work to code, and gives the Owner copies. A contractor who asks you to get the permit yourself, or to skip it, is a reason to stop.
[old=old] ## Lead paint {#lead}
[old=old] The Home was built before 1978. The Contractor is certified under federal lead rules, gave the Owner the pamphlet "Renovate Right" before starting, and will seal off the area, keep dust down and clean up as those rules say.
## People and insurance {#people}
a) The Contractor answers for everyone it brings, pays them, and treats the Home and the neighbors with care. It works from 8 a.m. to 5 p.m. on weekdays unless the Owner agrees.
b) It has liability insurance and workers' compensation, and has shown the Owner proof.
c) It keeps the Home safe and closed up at night, protects floors and furniture, and takes away its trash every week and at the end.
## When it's finished {#finish}
The Owner and the Contractor walk through together and make one list of what's left. The last payment is due when everything on that list is done.
## Guarantee {#guarantee}
For {years} years after the last payment, the Contractor fixes, free of charge, anything that fails because of its work or the materials it chose. It hands over every manufacturer's warranty. This doesn't take away any longer right the law gives.
## Stopping {#stopping}
a) If the Contractor doesn't work for seven days in a row without a good reason, or keeps doing the work badly after a written warning, the Owner may end this contract after seven days' written notice. The Owner then owes for good work done, less what it costs to have someone else finish.
b) If the Owner doesn't pay within 10 days after it's due, the Contractor may stop until it's paid.
+law Idaho | the state courts in Ada County, Idaho
+general
+sign owner | {owner}
+sign contractor | {builder} | by
=== Notice of cancellation {#cancel}
**Date of the transaction:** {date}
**You may CANCEL this transaction, without any Penalty or Obligation, within THREE BUSINESS DAYS from the above date.**
**If you cancel, any property traded in, any payments made by you under the contract or sale, and any negotiable instrument executed by you will be returned within TEN BUSINESS DAYS following receipt by the seller of your cancellation notice, and any security interest arising out of the transaction will be cancelled.**
**If you cancel, you must make available to the seller at your residence, in substantially as good condition as when received, any goods delivered to you under this contract or sale, or you may, if you wish, comply with the instructions of the seller regarding the return shipment of the goods at the seller's expense and risk.**
**If you do make the goods available to the seller and the seller does not pick them up within 20 days of the date of your Notice of Cancellation, you may retain or dispose of the goods without any further obligation. If you fail to make the goods available to the seller, or if you agree to return the goods to the seller and fail to do so, then you remain liable for performance of all obligations under the contract.**
**To cancel this transaction, mail or deliver a signed and dated copy of this Cancellation Notice or any other written notice, or send a telegram, to {builder}, at {builder_address}, NOT LATER THAN MIDNIGHT OF {cancel}.**
**I HEREBY CANCEL THIS TRANSACTION.**
Date: ______________ Buyer's signature: ____________________________
> These are the rule's own words, bold type and telegram included. Give the owner two copies, with the dates filled in.
`;
