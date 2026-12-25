export default String.raw`
slug: timeshare-cancellation
title: *Cancel* a timeshare
name: Timeshare cancellation letter
also: timeshare rescission letter, cancel timeshare within days, timeshare cooling off letter, how to get out of a timeshare, vacation club cancellation letter, timeshare exit letter
use: Gets you out of a timeshare or vacation club in the few days the law gives you after signing.
kind: letter
area: real-estate
when: You signed in the last few days. Send it now, even if you're still at the resort.
not: The days have run out. Ask the company about its own way out, and see a lawyer before you pay anyone who promises an exit.
sign: **Everyone who signed the contract.** Mail it the way the contract says, on or before the last day.
state: Florida | 10 days from signing, or from getting the last of the papers, if that's later.
state: California | 7 days. Nevada: 5 days. The last one ends at midnight.
state: Mexico | five working days, for a contract signed there.
state: Anywhere else | look in the contract for "rescission" or "right to cancel". The place where it was sold usually counts, not where you live.
law: Florida: 10 days | Fla. Stat. § 721.10 | https://m.flsenate.gov/Statutes/721.10
law: California: 7 days | Cal. Bus. & Prof. Code § 11238 | https://california.public.law/codes/business_and_professions_code_section_11238
law: Nevada: 5 days | Nev. Rev. Stat. § 119A.410 | https://www.leg.state.nv.us/nrs/nrs-119a.html
q: Do I need a reason? | No. Don't give one. A reason starts a conversation, and you want a refund.
q: They told me to call. Is that enough? | No. Calls run out the clock. Only a letter sent the way the contract says is safe.
q: They said I signed away the right to cancel. Did I? | You can't, in the states above. That promise means nothing.
q: A company will get me out for $5,000. Is that real? | Many of those take the money and vanish. Never pay one before the work is done.
with: refund-demand, cancel-membership, billing-error-letter, stop-payments-letter
---
@ You
me: Names and address of everyone who signed | Patrick and Noreen Gallo\n66 Hawthorne Street\nScranton, PA 18504 | lines
signer: First buyer | Patrick Gallo
second? Did someone sign with you? | *yes: Yes | no: No
signer2: Second buyer | Noreen Gallo
date: Date | 2027-02-16 | date
@ The company
to: Company and the address for cancellations | Coral Cay Vacation Ownership, Inc.\nRescission Department\n900 Ocean Drive\nKissimmee, FL 34741 | lines | It's in the contract, near the word cancel
@ The contract
signed: Date you signed | 2027-02-12 | date
number: Contract number | CC-2027-55810
what: What you bought | one week a year, unit 304, Coral Cay Resort
paid: What you've paid | 3900 | money
card: How you paid | by credit card ending in 2047
---
{me}
{date}
**By certified mail, return receipt requested, and by email**
{to}
**We cancel contract {number}**
To whom it may concern:
**We're canceling this contract.** We signed it on {signed}, for {what}. We're within the time that the law gives us to cancel.
> Mail it from a post office, and get a receipt stamped today. In most places the day you send it is what counts.
Please:
a) return the {paid} that we paid {card}, in full, within the time that the law sets
b) cancel any loan or credit card that was opened for this
c) stop every payment and fee, and remove us from the owner list
d) confirm in writing that it's done
This covers everything we signed that day, including any loan, club membership or upgrade. We've used nothing under the contract.
We aren't interested in another offer. Please don't call.
> They'll ring with a better deal. Every day on the phone is a day off the clock. Don't pick up until you have the receipt.
Sincerely,
+sign buyer_one | {signer}
[second=yes] +sign buyer_two | {signer2}
`;
