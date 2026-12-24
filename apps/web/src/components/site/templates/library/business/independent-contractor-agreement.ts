export default String.raw`
slug: independent-contractor-agreement
title: Independent *contractor* agreement
name: Independent contractor agreement
also: freelance contract, freelancer agreement, 1099 contract, contractor agreement, subcontractor agreement for services
use: One person or small business does a defined job for another, and stays their own boss.
kind: contract
area: business
when: You're hiring a freelancer for one job: a website, a set of drawings, a translation, a season's bookkeeping.
not: You'll set their hours, train them and give them the tools. That's an employee; start with an [offer-letter].
not: You'll have many projects together. Use the [master-services-agreement].
sign: The contractor signs, and someone with authority signs for the client. Sign before work starts.
state: California, New York, Illinois | and a growing list of cities ask for a written contract with freelancers, with the price, the work and the payment date, and give penalties for late payment.
state: California, New Jersey, Massachusetts | use a strict three-part test. If the work is part of your usual business, the person is probably an employee there.
law: How the IRS tells a contractor from an employee | IRS, Independent contractor (self-employed) or employee? | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
law: Work made for hire, and what falls outside it | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
q: Does this contract make someone a contractor? | No. What matters is how you work together: who sets the hours, who owns the tools, whether they can lose money, whether they work for others. A contract helps only if it's true.
q: Do I need a W-9? | If you're the client and the contractor is a U.S. person, yes. Get Form W-9 before the first payment, because you'll need the number on it to report what you paid.
q: Who owns the work if we don't say? | Usually the freelancer, even after you've paid. That surprises most clients, and it's why this agreement says it in so many words.
with: statement-of-work, mutual-nda, change-order
---
@ Who
client: Client | Juniper & Vale Ceramics, LLC
client_address: Client's address | 318 Alder Street, Hood River, OR 97031 | long
contractor: Contractor | Isaac Moreno
contractor_address: Contractor's address | 77 State Street, Hood River, OR 97031 | long
date: Date | 2027-02-10 | date
@ The job
job: What will be made or done | Photograph 40 pieces of tableware on a plain background\nEdit the photographs and deliver them in two sizes, for web and print | lines
due: Finished by | 2027-03-05 | date
rounds: Rounds of changes included | 1 | number
@ The pay
price? Price | *fixed: One price for the job | hourly: By the hour
total: Price for the job | 1800 | money
rate: Hourly rate | 85 | money
limit: Most it can cost without approval | 2500 | money
deposit: Paid before work starts, as a percentage | 30 | number
days: Days to pay an invoice | 15 | number
@ If plans change
kill: Paid if the client cancels partway, as a percentage | 50 | number | A share of the part of the price not yet earned.
---
# Independent contractor agreement
This agreement, dated {date}, is between **{client}** of {client_address} (the **"Client"**) and **{contractor}** of {contractor_address} (the **"Contractor"**).
## The job {#job}
a) The Contractor will do this work (the **"Work"**):
- {job}
b) It will be finished by {due}. If the Client is late with anything the Contractor needs, that date moves by as much.
c) Rounds of changes included in the price: {rounds}. More changes, or anything not listed above, cost extra, and the two will agree on the price in writing first.
> Count things. "Some photographs" is an argument, and "40 photographs in two sizes" is a job.
## The pay {#pay}
[price=fixed] a) The Client pays {total} for the Work: {deposit}% before it starts, and the rest when it's finished.
[price=hourly] a) The Client pays {rate} for each hour worked. The Contractor won't go past {limit} without written approval, and will show the hours on each invoice.
b) The Client pays within {days} days after an invoice arrives. After that, the unpaid part earns 1% a month, or the most the law allows if that's less.
c) The Client repays only the expenses it approved in writing first.
> A deposit tells you more about a client than a conversation does.
## If it isn't right {#fix}
The Client has 10 days after delivery to say what doesn't match the job described above. The Contractor will fix that at no charge. If the Client says nothing, or uses the Work, it's accepted.
## Who owns the Work {#ownership}
a) When the Client has paid in full, the Contractor assigns to the Client all rights in the Work, including copyright, everywhere and for good. Until then, the Contractor owns it.
b) The Contractor keeps their own tools, methods and earlier work. If any of it is part of the Work, the Client may use it there for good.
c) The Contractor promises that the Work is their own and doesn't copy anyone else's, or that they've listed what isn't theirs and have permission for it.
d) The Contractor may show the finished Work in a portfolio once the Client has made it public.
> The transfer happens on payment. It protects both: the client gets everything, and the freelancer isn't left with neither the money nor the rights.
+independent
+confidential
+whistleblower-notice
## If plans change {#ending}
a) Either party may end this agreement with seven days' written notice, or at once if the other breaks it and doesn't fix that within five days of being told.
b) If the Client ends it without a breach by the Contractor, it pays for the work done so far, plus {kill}% of the part of the price not yet earned.
c) If the Contractor ends it without a breach by the Client, they return any payment for work not done, and hand over what's finished and paid for.
> The "kill fee" pays for the work turned down to make room for this one.
## If something goes wrong {#liability}
Neither party owes the other more than the price of the Work, except for harm caused on purpose, a breach of the promises about ownership or confidentiality, or where the law doesn't allow a limit.
+disputes Oregon | the state courts in Hood River County, Oregon
+general
+sign client | {client} | by
+sign contractor | {contractor}
`;
