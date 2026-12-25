export default String.raw`
slug: commission-plan
title: Sales *commission* plan
name: Sales commission plan
also: commission agreement, sales compensation plan, commission structure, sales incentive plan, commission policy
use: Says exactly when an employee earns a commission, how much, and what happens to it when they leave.
kind: contract
area: employment
when: You pay an employee partly on what they sell.
not: They're an independent rep. Use the [sales-representative-agreement].
sign: The company and the employee both sign, and the employee keeps a copy.
state: California, New York | ask for commission terms in a signed writing, with a copy to the employee. Several other states do too.
state: Every state | treats an earned commission as wages. Once it's earned under the plan, you can't take it back.
law: Overtime, which commissions can raise | 29 U.S.C. § 207 | https://www.law.cornell.edu/uscode/text/29/207
q: Can I change the plan mid-year? | For future sales, with written notice first. Never for sales already made.
q: Do I owe commissions after someone quits? | On anything they'd already earned under the plan, yes. That's why the plan has to say what "earned" means.
with: offer-letter, sales-representative-agreement, employment-agreement
---
@ Who
company: Company | Verdant Solar Installers, Inc.
employee: Employee | Joanna Pike
from: Plan starts | 2027-01-01 | date
to: Plan ends | 2027-12-31 | date
@ The rate
what: What counts as a sale | a signed contract for a rooftop solar system
base: Commission, as a percentage | 4 | number
quota: Sales for the year that raise the rate | 1500000 | money
above: Commission on sales past that, as a percentage | 6 | number
@ Earning it
earned? A commission is earned when | *paid: The customer has paid in full | signed: The customer has signed and paid a deposit | done: The job is finished
draw? An advance against commissions | *no: No | yes: Yes, each month
draw_amount: Monthly advance | 2000 | money
payday: Paid on | the last payday of the month after it's earned
---
# Sales commission plan
This plan applies to {employee} (the **"Employee"**) at {company} (the **"Company"**) from {from} to {to}. Commissions are in addition to salary or hourly pay.
## The rate {#rate}
a) The Employee gets {base}% of the price of each sale they close, not counting tax, permit fees and discounts.
b) Once their sales for the year pass {quota}, they get {above}% on the part above that.
c) A sale is {what}.
> Work an example with real numbers below the rule. If two people get different answers, the rule isn't clear yet.
|| Example | Sum | Commission
| A sale of $30,000, below the yearly mark | $30,000 × {base}% |
| A sale of $30,000, above the yearly mark | $30,000 × {above}% |
## When it's earned {#earned}
a) A commission is earned when {earned=paid:the customer has paid in full}{earned=signed:the customer has signed the contract and paid the deposit}{earned=done:the job is finished and the customer has accepted it}. Until then, it's only possible.
b) If two people worked on a sale, the sales manager divides the commission between them, in writing, before the sale closes.
c) If a customer cancels or doesn't pay before a commission is earned, there's no commission. {earned=signed:If that happens afterward, the Company may take the amount off later commissions, as far as the law allows.}
## When it's paid {#paid}
a) Earned commissions are paid on {payday}, less taxes, with a statement of each sale.
b) The Employee has 60 days after a statement to question it.
[draw=yes] ## The advance {#draw}
The Company pays {draw_amount} each month as an advance. It's taken off commissions earned that month and the next two. What's still not covered after that is forgiven, and isn't owed if the Employee leaves.
> An advance the employee has to repay when they leave causes trouble under wage laws. This one never has to be.
## Leaving {#leaving}
When the job ends, for any reason, the Company pays:
a) every commission already earned, with the last paycheck or as soon as it can be worked out; and
b) the full commission on sales the Employee had closed that are earned within 90 days after the last day.
## Changes {#changes}
The Company may change this plan for future sales with 30 days' written notice. Changes never apply to sales closed before the notice. This plan doesn't promise a job for any length of time.
## The Company's decisions {#decisions}
The sales manager applies this plan in good faith. If the Employee disagrees with a decision, they can ask for a written answer from {company}'s owner or chief executive, who will give one within 15 days.
+sign company | {company} | by
+sign employee | {employee}
`;
