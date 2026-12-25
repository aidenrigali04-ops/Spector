export default String.raw`
slug: security-agreement
title: *Security* agreement
name: Security agreement
also: collateral agreement, UCC security agreement, secured loan agreement, lien on equipment, pledge of collateral, chattel mortgage
use: Lets a lender take equipment, inventory or a vehicle if a loan isn't paid, and puts that right on the public record.
kind: contract
area: business
when: There's a [promissory-note], or a big unpaid invoice, and something of value to stand behind it.
not: The thing is land or a house. That takes a mortgage or a deed of trust. For a promise from an owner, use the [personal-guaranty].
sign: The one who gives the collateral has to. The lender should.
state: Filing | a one-page form, called a UCC-1, goes to the state where the borrower's company was formed, or where a person lives. It lasts five years, and can be renewed.
state: Cars, trucks and most boats | need the lien noted on the title instead.
state: Household things | lenders and sellers can't take a consumer's furniture, clothes or wedding ring as security for an ordinary loan.
law: What it takes to have a security interest | UCC § 9-203 | https://www.law.cornell.edu/ucc/9/9-203
law: "All my assets" isn't a description | UCC § 9-108 | https://www.law.cornell.edu/ucc/9/9-108
law: Taking it back without a fight | UCC § 9-609 | https://www.law.cornell.edu/ucc/9/9-609
law: Selling it fairly | UCC § 9-610 | https://www.law.cornell.edu/ucc/9/9-610
law: Clearing the record afterward | UCC § 9-513 | https://www.law.cornell.edu/ucc/9/9-513
law: What lenders can't take from consumers | 16 C.F.R. § 444.2 | https://www.law.cornell.edu/cfr/text/16/444.2
q: What if I don't file anything? | The agreement still works between the two of you. But another lender who files, or a bankruptcy, can leave you with nothing.
q: Can I just go and take it? | Only without what the law calls a breach of the peace: no threats, no broken locks, no arguing on the porch. If they say stop, stop, and go to court.
with: promissory-note, personal-guaranty, equipment-rental, bill-of-sale
---
@ The two sides
lender: Lender | Ruth Vandermeer
debtor: Who gives the collateral | Ostrowski Orchard Services, LLC
where: State where that company was formed | Ohio
date: Date | 2027-03-15 | date
@ What it's for
debt: What it stands behind | the promissory note for $18,000 that Caleb Ostrowski signed today | long
@ The collateral
what? What the lender can take | *things: Certain things | all: The business's equipment, stock and receivables | title: A vehicle with a title
things: Describe each thing, with its serial number | 2023 compact tractor, serial no. 1LV3025HTNN214077\nFront loader, serial no. 1P0120RXCNM30551 | lines
keep: Where it's kept | 77 Fourth Street, Newark, Ohio
@ Looking after it
cover: Insure it for at least | 22000 | money
cure: Days to fix a problem before the lender can act | 10 | number
---
# Security agreement
**{debtor}** (the **"Owner"**), formed in {where}, gives **{lender}** (the **"Lender"**) rights in the property below. If {debt} (the **"Debt"**) isn't paid, the Lender can take it. This is dated {date}.
> Copy the company's name letter by letter from its state record. A filing under the wrong name can be worth nothing.
## The collateral {#collateral}
[what=things] a) The Owner gives the Lender a security interest in these things (the **"Collateral"**):
[what=title] a) The Owner gives the Lender a security interest in this vehicle (the **"Collateral"**):
[what!=all] - {things}
[what=all] a) The Owner gives the Lender a security interest in all of the following that it has now or gets later (the **"Collateral"**): equipment, inventory, accounts, money that customers owe it, contract rights, bank accounts, and general intangibles.
b) That includes parts, additions and replacements, and what comes in if any of it is sold, insured or damaged.
c) It stands behind the Debt, interest, late charges, and the cost of collecting.
> {what=all:The law doesn't accept "all my assets" here. That's why the kinds of property are listed.}{what=things:Take a picture of each serial number. "One tractor" isn't enough if they own three.}{what=title:Write the vehicle identification number exactly as it's on the title.}
## What the Owner promises {#promises}
a) The Owner owns the Collateral, and nobody else has a claim on it.
b) The Owner keeps it at {keep}, in good repair, and lets the Lender see it with two days' notice.
c) The Owner insures it for at least {cover}, and names the Lender on the policy.
d) **The Owner won't sell, rent out, move out of state or borrow against it without the Lender's written yes**, except for selling inventory to customers in the ordinary way.
e) The Owner tells the Lender 30 days before changing its name, address or state.
f) The Owner pays the taxes on it. If the Owner doesn't pay for taxes, insurance or repairs, the Lender can, and that's added to the Debt.
## The public record {#record}
[what!=title] The Lender may file a financing statement that describes the Collateral, anywhere it's useful, and renew it.
[what=title] The Owner will sign what it takes, within 10 days, to have the Lender listed as lienholder on the title.
> Do it today. Between two lenders, the first to file usually wins.
## If something goes wrong {#default}
a) The Owner is in default if a payment on the Debt is missed, a promise here is broken, something said here wasn't true, or the Owner files for bankruptcy or closes.
b) The Lender says so in writing. The Owner has {cure} days to fix it, unless the Collateral is in danger.
c) After that the Lender can:
- ask for the whole Debt at once
- ask the Owner to bring the Collateral to a place that's fair for both
- take it, if that can be done peacefully, or ask a court to
- sell it, in a way that's commercially reasonable, after telling the Owner at least 10 days ahead
d) What it brings in pays first for taking and selling it, and then the Debt. **Anything left goes back to the Owner. If there's a gap, the Owner still owes it.**
e) The Owner can get the Collateral back at any time before it's sold, by paying the Debt and the costs.
## When it's paid {#paid}
Once the Debt is paid, this ends. Within 20 days after the Owner asks, the Lender clears the public record or the title, at its own cost.
+law Ohio | the state courts in Licking County, Ohio
+general
+sign owner | {debtor} | by
+sign lender | {lender}
`;
