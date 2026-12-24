export default String.raw`
slug: small-estate-affidavit
title: *Small estate* affidavit
name: Small estate affidavit
also: affidavit for collection of personal property, small estate form, collect bank account of deceased, affidavit of heirship alternative, skip probate form
use: Collects a bank account or a last paycheck when someone leaves little, without opening a court case.
kind: record
area: estate-planning
when: What was left is under your state's limit, there's no house in it, and nobody is arguing.
not: There's a house, a dispute, or debts larger than what's left. Ask the probate court, or a lawyer.
sign: The person or people who inherit, in front of a notary. **It's sworn, so check every line.**
state: California | up to $208,850 for deaths from April 1, 2025, at least 40 days after the death.
state: Minnesota | up to $75,000, at least 30 days after the death.
state: Texas | up to $75,000 without the home, and a judge has to approve it.
state: Florida | has no affidavit like this for most things, but a short court process for up to $150,000.
state: Your state | may have its own form. The bank will often ask for that one.
law: One state's law, step by step | Minn. Stat. § 524.3-1201 | https://www.revisor.mn.gov/statutes/cite/524.3-1201
law: Another state's short process | Fla. Stat. § 735.201 | https://m.flsenate.gov/Statutes/735.201
law: The last tax return is still due | IRS, Topic no. 356 | https://www.irs.gov/taxtopics/tc356
q: What counts toward the limit? | Usually only what would've gone through probate. Joint accounts, insurance and accounts with a named beneficiary normally don't count.
q: Am I responsible for the debts? | Up to what you collect, yes. Pay the funeral and the last bills before you share out the rest.
with: executor-letter, last-will, beneficiary-receipt, affidavit-of-heirship
---
@ The person who died
dead: Full name | Arthur Leopold Finch
died: Date of death | 2027-08-15 | date
lived: City, county and state where they lived | Rochester, Olmsted County, Minnesota
will? Was there a will? | *no: No | yes: Yes, and a copy is attached
@ You
me: Your full name | Rosalind Finch
address: Your address | 212 Seventh Street NW, Rochester, MN 55901 | long
rel: How you're related | daughter and only child
others: Anyone else who inherits, and their share | nobody | long
@ What was left
total: Value of everything that needs this affidavit | 18450 | money
limit: Limit in your state | 75000 | money
wait: Days that must pass after the death | 30 | number
things: What you're collecting | Checking account ending 2204 at Zumbro Valley Credit Union, $11,900\nLast paycheck from Olmsted Tool and Die, $1,350\n2016 Toyota Corolla, VIN 2T1BURHE5GC500000, worth about $5,200 | lines
holder: Who's holding it | Zumbro Valley Credit Union, Olmsted Tool and Die, and the motor vehicle office | long
debts: Debts you know of, and how they'll be paid | the funeral, $6,200, and a hospital bill of $840, both paid from this money | long
---
# Affidavit to collect a small estate
I, **{me}**, of {address}, swear that all of this is true:
1) **Who died.** {dead} died on {died}, and lived in {lived}. A certified copy of the death certificate is attached.
2) **How long ago.** At least {wait} days have passed since then.
3) **No court case.** Nobody has asked a court anywhere to appoint an executor or an administrator, and nobody has been appointed.
4) **{will=no:There's no will.}{will=yes:There's a will.}** {will=no:I've looked in the places one would be, and asked the people who'd know.}{will=yes:I believe it's the last one, and a copy is attached.}
5) **What's left.** Everything that would go through probate, wherever it is, is worth {total} after taking off loans secured by it. That's no more than the limit of {limit} set by law. It includes no land.
> Use values on the day of death. Statements for that month are the easiest proof.
6) **Who inherits.** I'm the {rel} of {dead}, and I'm entitled to {others?:my share of }what's listed below{will=yes:, under the will}{will=no:, under state law}. Others who inherit: {others}.
7) **What I'm asking for:**
- {things}
8) **Debts.** Debts that I know of: {debts}.
9) **What I promise.** I'll use what I receive to pay what's owed, in the order the law sets, and give everyone else their share. I'll give it back if someone with a better right comes forward.
### To {holder}
The law lets you give me the property listed above when you receive this affidavit. Once you do, you've done all you have to, as if you'd given it to an executor. You don't need to check whether what I've sworn is true.
> If a clerk says no, ask for the legal department, and bring the statute. Many people at the counter have never seen one of these.
I know that lying in this affidavit is a crime.
+sign affiant | {me}
+oath {me}
`;
