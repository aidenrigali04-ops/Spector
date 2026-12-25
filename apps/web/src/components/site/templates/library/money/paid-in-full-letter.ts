export default String.raw`
slug: paid-in-full-letter
title: *Paid in full* letter
name: Paid in full letter
also: debt paid letter, loan payoff letter, release of debt letter, satisfaction letter, zero balance letter, loan satisfaction letter
use: Says in writing that a debt is gone, hands back the note, and clears the record.
kind: letter
area: business
when: The last payment has cleared.
not: They paid less than all of it. Use the [debt-settlement-agreement].
sign: Whoever was owed.
state: A mortgage | you must record a release within a set time, often 30 to 90 days, or pay a penalty.
state: A judgment | also needs a "satisfaction of judgment" filed with the court. Ask the clerk for the form.
law: Clearing a filed lien: within 20 days after they ask | UCC § 9-513 | https://www.law.cornell.edu/ucc/9/9-513
q: Why does the borrower want this so much? | Because a landlord, a bank or a buyer will ask about that debt in three years, and by then nobody will remember.
with: promissory-note, payment-plan, security-agreement
---
@ You
me: Your name and address | Ruth Vandermeer\n218 Ashland Avenue\nColumbus, OH 43212 | lines
signer: Who signs | Ruth Vandermeer
date: Date | 2030-03-19 | date
@ Who paid
to: Name and address | Caleb Ostrowski\n77 Fourth Street\nNewark, OH 43055 | lines
dear: Name in the greeting | Caleb
@ What was paid
what: The debt | the promissory note for $18,000 that you signed on March 15, 2027
amount: Total paid, with interest | 19713.24 | money
last: Last payment received | 2030-03-15 | date
@ Clearing the record
note? The signed note | *back: You're sending it back | lost: You can't find it | none: There wasn't one
lien? Did you have a lien on anything? | *yes: Yes | no: No
thing: On what | the 2023 compact tractor, serial no. 1LV3025HTNN214077
credit? Did you report it to a credit bureau? | *no: No | yes: Yes
---
{me}
{date}
{to}
**Paid in full: {what}**
Dear {dear}:
**You've paid everything you owed on {what}. Your balance is $0.00.** I received your last payment on {last}. In all, you paid {amount}, interest included.
> Wait until the last payment has really cleared, about ten days for a check. You can't easily take this letter back.
{note=back:The note is enclosed. I've written "Paid in full" on it, and signed and dated it.}{note=lost:I can't find the signed note. If it ever turns up, it's worth nothing, and I won't give it to anyone. If somebody tries to collect on it, tell me, and I'll put it right at my own cost.}
[lien=yes] I also give up my lien on {thing}. I'll clear it from the public record, or from the title, within 20 days, and send you proof.
[credit=yes] I'll tell every credit bureau that I report to, within 30 days, that this is paid and closed.
I have no other claim against you about this debt. Please keep this letter with your important papers. You may need it one day.
Thank you for keeping your word.
Sincerely,
+sign me | {signer}
`;
