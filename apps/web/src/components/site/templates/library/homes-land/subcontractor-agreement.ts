export default String.raw`
slug: subcontractor-agreement
title: *Subcontractor* agreement for construction
name: Construction subcontractor agreement
also: subcontract agreement, construction subcontract, trade contractor agreement, sub agreement, electrical or plumbing subcontract
use: A builder hires another trade for part of a job, on the same terms as the main contract.
kind: contract
area: real-estate
when: You're a contractor hiring an electrician, a plumber, a framer or a roofer for one project.
not: You're a homeowner. Use the [home-improvement-contract].
sign: Both contractors, before anyone sets foot on the site. Get the insurance papers the same day.
state: California, New York and others | won't enforce a clause that lets a contractor never pay a subcontractor because the owner didn't.
state: Many states | cancel a promise by a subcontractor to pay for the main contractor's own carelessness.
law: Keeping a site safe is each employer's job | 29 U.S.C. § 654 | https://www.law.cornell.edu/uscode/text/29/654
law: How the IRS tells a contractor from an employee | IRS, Independent contractor (self-employed) or employee? | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
q: What's retainage? | A part of each payment, often 5 or 10 percent, held back until the job is finished. Many states limit how much and how long.
q: What happens if the owner is slow to pay? | Under this agreement the subcontractor waits a set number of days, and then gets paid anyway. A clause with no end date can leave you carrying the whole job.
with: construction-change-order, lien-waiver, independent-contractor-agreement
---
@ Who
main: Main contractor | Treasure Valley Kitchens, LLC
sub: Subcontractor | Bright Wire Electric, Inc.
sub_address: Subcontractor's address | 77 Garden Street, Nampa, ID 83651 | long
license: Subcontractor's license number | ELE-C-20931
date: Date | 2027-03-15 | date
@ The job
job: Project | the Fischer kitchen, 2905 Alder Court, Boise, ID 83702 | long
work: What the subcontractor does | Move three outlets and add four\nRun a new line for the range\nPut in six ceiling lights, supplied by the main contractor\nGet the electrical permit and pass inspection | lines
start: Work starts | 2027-04-15 | date
end: Work ends | 2027-05-07 | date
@ The money
price: Price | 6200 | money
hold: Held back from each payment, in percent | 5 | number
wait: Most days to pay, whether or not the owner has | 45 | number
rate: Hourly rate for extra work | 95 | money
cover: Liability insurance the subcontractor carries | 1000000 | money
---
# Construction subcontractor agreement
This agreement is made on {date} between **{main}** (the **"Contractor"**) and **{sub}** of {sub_address}, license number {license} (the **"Subcontractor"**), for part of the work on {job} (the **"Project"**).
## The work {#work}
a) The Subcontractor will do this work, with its own people, tools and materials unless the list says otherwise (the **"Work"**):
- {work}
b) It has seen the plans and the parts of the main contract that touch the Work, except the prices, and owes the Contractor for the Work what the Contractor owes the owner.
c) It does the Work to code and as well as a good tradesperson would.
> Ask to see the main contract. Its dates, rules and penalties come with the job, whether or not you've read them.
## Dates {#dates}
Work starts on {start} and ends on {end}. The Contractor gives three days' notice of a change in the schedule and has the site ready. If one of them holds up the other, that one pays what it reasonably costs, and the end date moves.
## Price {#price}
a) The price is {price}. The Subcontractor invoices on the 25th for Work done that month.
b) The Contractor pays within seven days after the owner pays it, and **in any case within {wait} days after the invoice, whether or not the owner has paid**, as long as the Work was done right.
c) It holds back {hold} percent of each payment and pays that within 30 days after the Work passes final inspection.
d) With each payment, the Subcontractor signs a paper giving up its lien for the amount it's been paid, and gets the same from its own suppliers.
> The words "in any case" decide whether a subcontractor can go broke waiting for someone else's customer.
## Changes {#changes}
The Subcontractor does extra work only with a signed change order. Its price is agreed first, or is {rate} an hour plus materials at cost and 10 percent.
## Safety {#safety}
a) The Subcontractor is responsible for the safety of its own people, follows the site's rules, and stops when something isn't safe.
b) It reports an injury or damage the same day. It cleans up daily and takes away its trash.
c) Nobody works on the site under the influence of alcohol or drugs.
## Insurance {#insurance}
Before starting, the Subcontractor shows proof of at least {cover} of liability insurance that names the Contractor and the owner, of workers' compensation, and of insurance for its vehicles.
## Who pays for harm {#harm}
Each party pays for injuries and damage to the extent its own people caused them, and defends the other against claims about them. Neither pays for the other's carelessness.
> Many contracts ask a subcontractor to pay for everything, even when it's the builder's fault. Several states won't enforce that. This one is fair to both.
## Guarantee {#guarantee}
The Subcontractor fixes, free of charge, anything in the Work that fails within a year after the Project is finished, or longer if the main contract says so.
## Independent {#independent}
The Subcontractor is its own business. It pays its own workers, taxes and insurance. It won't go around the Contractor to work for this owner on this Project.
## If one of them doesn't perform {#breach}
a) If the Subcontractor falls badly behind, does poor work or stops, the Contractor gives it three business days in writing to put it right. After that it may have someone else finish and charge the difference.
b) If the Contractor doesn't pay on time, the Subcontractor may stop after seven days' written notice, until it's paid.
c) If the owner stops the Project, the Contractor pays for Work done and materials that can't be returned.
+disputes Idaho | the state courts in Ada County, Idaho
+general
+sign contractor | {main} | by
+sign subcontractor | {sub} | by
`;
