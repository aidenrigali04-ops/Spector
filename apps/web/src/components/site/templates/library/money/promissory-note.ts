export default String.raw`
slug: promissory-note
title: Promissory *note*
name: Promissory note
also: loan note, IOU contract, loan agreement between two people, secured promissory note, demand note, unsecured promissory note, note payable, personal loan agreement, business loan agreement
use: The borrower's written promise to pay back a loan: how much, by when, at what rate, and what happens if they don't.
kind: contract
area: business
when: You're lending or borrowing real money and want one clear paper that a court will enforce.
not: The loan is within the family. Use the [family-loan-agreement]. For an investor's loan to a start-up, use the [convertible-note].
sign: Only the borrower, and a co-signer if there is one. Sign one original, and keep it safe.
state: Every state | caps interest, and some punish a lender who goes over by wiping out the interest or even the loan. It's 6 percent for most private loans of $50,000 or less in Pennsylvania, 10 for a personal loan in California and 16 in New York.
state: People who lend often | may need a license, and have to follow consumer lending rules.
state: A loan against someone's home | also needs a mortgage or a deed of trust, and brings in many more rules. Get a lawyer.
law: What makes a paper a note | UCC § 3-104 | https://www.law.cornell.edu/ucc/3/3-104
law: How long a lender has to sue on a note | UCC § 3-118 | https://www.law.cornell.edu/ucc/3/3-118
law: Tax when the interest is too low | 26 U.S.C. § 7872 | https://www.law.cornell.edu/uscode/text/26/7872
law: The lowest rates that the IRS accepts, new each month | IRS, Applicable federal rates | https://www.irs.gov/applicable-federal-rates
law: The warning that lenders and sellers must give a consumer's co-signer | 16 C.F.R. § 444.3 | https://www.law.cornell.edu/cfr/text/16/444.3
q: Does the lender sign too? | No. A note is one person's promise. If the lender is promising something as well, such as more money later, you need a loan agreement.
q: Does it need a notary? | No, a signature is enough. A notary only makes it harder to say "that isn't my signature."
q: Who keeps it? | The lender keeps the one signed original, and gives it back when the loan is paid. The borrower keeps a copy.
with: security-agreement, personal-guaranty, payment-plan, paid-in-full-letter
---
@ The two sides
lender: Lender | Ruth Vandermeer
lender_at: Lender's address | 218 Ashland Avenue, Columbus, OH 43212
borrower: Borrower | Caleb Ostrowski
borrower_at: Borrower's address | 77 Fourth Street, Newark, OH 43055
kind? The borrower is | *person: A person | company: A company
@ The loan
amount: Amount | 18000 | money
date: Date | 2027-03-15 | date
rate: Interest a year, in percent | 6 | number
@ Paying it back
how? How it's paid back | *monthly: In equal monthly payments | once: All at once, on one date | demand: Whenever the lender asks
payment: Monthly payment | 547.59 | money
first: First payment | 2027-04-15 | date
last: Day the last of it is due | 2030-03-15 | date
where: How to pay | by bank transfer to the account that the Lender names in writing
@ If it goes wrong
grace: Days late before there's a late charge | 10 | number
late: Late charge, in percent of the late payment | 5 | number
cure: Days to catch up before all of it is due | 15 | number
@ What stands behind it
secured? If it isn't paid | *none: The lender can sue | thing: The lender can take something
thing: What the lender can take | the 2023 compact tractor described in a security agreement signed today | long
cosign? Does someone else promise too? | *no: No | yes: Yes, a co-signer
co: Co-signer | Helen Ostrowski
---
# Promissory note
^ **{amount}**
^ {date}
## The promise {#promise}
**{borrower}** (the **"Borrower"**), of {borrower_at}, has borrowed **{amount}** from **{lender}** (the **"Lender"**), of {lender_at}. **The Borrower promises to pay it back, with interest, to the order of the Lender.**
> "To the order of" means that the lender can pass this note on. The borrower may one day owe the money to someone else.
## Interest {#interest}
a) Interest is {rate} percent a year, from the day the Borrower gets the money. It's counted by the day, on what's still owed.
b) If that's more than the law allows, the rate drops to the highest one that is allowed, and anything already paid above it comes off what's owed.
> No interest at all is allowed, but on more than $10,000 the IRS may tax the lender as if there had been some.
## Paying it back {#pay}
[how=monthly] a) The Borrower pays **{payment} a month**, starting on {first}. The last payment, on **{last}**, is for everything still owed.
[how=once] a) The Borrower pays all of it, with the interest, on **{last}**.
[how=demand] a) The Borrower pays all of it, with the interest, within 30 days after the Lender asks in writing.
b) The Borrower pays {where}. Each payment covers the interest first. The rest lowers what's owed.
c) The Borrower can pay early, all of it or part, at no cost.
[how=demand] > Don't forget about a demand note. In most states, if nobody asks and nobody pays for ten years, it can't be enforced anymore.
## If a payment is late {#late}
a) If a payment is more than {grace} days late, the Borrower owes a late charge of {late} percent of it.
b) If the Borrower misses a payment, files for bankruptcy, or lied to get this loan, the Lender can say so in writing. If it isn't put right within {cure} days, **everything still owed is due at once**.
c) If the Lender has to sue, and wins, the Borrower also pays the court costs and reasonable lawyers' fees, as far as the law allows.
> The second line is called acceleration. Without it, you'd have to sue for each missed payment as it came due.
## What stands behind it {#behind}
[secured=none] Nothing stands behind this note but the promise. If it isn't paid, the Lender can go to court.
[secured=thing] If this note isn't paid, the Lender can take {thing}. That agreement has the rules.
[cosign=yes] **{co}** (the **"Co-signer"**) makes the same promise as the Borrower. The Lender can ask the Co-signer for all of it without going after the Borrower first.
## A few rules {#rules}
a) The Borrower gives up the old formalities called presentment, protest and notice of dishonor. The Lender only has to send the letters that this note asks for.
b) If the Lender lets something go once, the Lender can still insist on it next time.
c) A change counts only if it's in writing and signed by both.
d) Once everything is paid, the Lender writes "Paid in full" on this note, signs it, and gives it back within 10 days.
+law Ohio | the state courts in Franklin County, Ohio
[kind=person] +sign borrower | {borrower}
[kind=company] +sign borrower | {borrower} | by
[cosign=yes] +sign cosigner | {co}
`;
