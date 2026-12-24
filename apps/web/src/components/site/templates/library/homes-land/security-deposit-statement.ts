export default String.raw`
slug: security-deposit-statement
title: *Security deposit* statement
name: Security deposit statement
also: security deposit return letter, itemized deduction letter, deposit refund letter, security deposit disposition form
use: Returns a tenant's deposit, or lists exactly what you kept, why, and what it cost.
kind: letter
area: real-estate
when: A tenant has moved out and given back the keys.
not: You're the tenant and the deposit hasn't come. Use the [deposit-demand].
sign: The landlord or manager signs. Send it with the check, before your state's deadline.
state: New York | 14 days after the tenant leaves. California: 21 days. Minnesota: three weeks, with interest.
state: Florida | 15 days if you're keeping nothing. If you're keeping any of it, 30 days to send a notice by certified mail, and the tenant has 15 days to object.
state: Most states | make a landlord who misses the deadline give it all back, and some add two or three times the amount.
law: One state's rule | Minn. Stat. § 504B.178 | https://www.revisor.mn.gov/statutes/cite/504B.178
law: Another state's rule | Fla. Stat. § 83.49 | https://m.flsenate.gov/Statutes/83.49
q: What can I take out of it? | Unpaid rent, cleaning that brings it back to how it was, and damage. Not ordinary wear: faded paint, worn carpet, a loose handle.
q: Can I charge for a whole new carpet? | Usually only for what was left of its life. If a carpet lasts about ten years and was seven years old, three tenths of the price is fair.
with: move-in-checklist, notice-to-vacate, deposit-demand
---
@ You
landlord: Your name or company | Oak & Ember Rentals, LLC
address: Your address | 210 Main Street, Suite 2, Ithaca, NY 14850 | long
date: Date | 2028-03-09 | date
@ The tenant
tenant: Tenants | Priya Raman and Joel Whitaker
new: Where they live now | 6 Birch Court, Rochester, NY 14607 | long
home: Home they rented | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
out: Day they moved out | 2028-02-29 | date
@ The money
deposit: Deposit they paid | 1650 | money
interest: Interest, if any | 12.40 | money
kept? Are you keeping any of it? | none: No, it all goes back | *some: Yes, some of it
i1: First thing you're charging for | Replace a bedroom door with a hole in it, 24 by 80 inches | long
c1: Cost of the first thing | 185 | money
i2: Second thing you're charging for | Clean the oven and refrigerator, two hours | long
c2: Cost of the second thing | 70 | money
total: Total you're keeping | 255 | money
back: Amount going back to them | 1407.40 | money
phone: Phone number or email for questions | (555) 010-0127
sender: Who signs | Marcus Dell, property manager
---
{landlord}
{address}
{date}
{tenant}
{new}
**Your security deposit for {home}**
Dear {tenant},
Thank you for renting from us. You moved out on {out}. Here's what happened to your deposit.
|| What | Amount
| Deposit you paid | {deposit}
| Interest | {interest}
[kept=some] | {i1} | minus {c1}
[kept=some] | {i2} | minus {c2}
| **What we're returning to you** | **{back}**
[kept=some] The {total} we're keeping pays for damage or cleaning beyond ordinary wear. Copies of the receipts, or our own estimate where the work isn't finished, are with this letter. So are pictures from the day you moved in and the day you moved out.
[kept=none] We aren't keeping any of it. Thank you for leaving the place in good shape.
> For each item, say what, where and how much. "Cleaning and repairs, $400" is what courts throw out.
A check for {back} is enclosed.
[kept=some] If you think something here is wrong, please write to us or call {phone} within 15 days and tell us why. We'll look at it again. You can also ask a court to decide.
[kept=none] If you have a question, call us at {phone}.
> Send it to the tenant's last known address even if they never gave you a new one, and keep the envelope if it comes back.
Sincerely,
+sign sender | {sender}
`;
