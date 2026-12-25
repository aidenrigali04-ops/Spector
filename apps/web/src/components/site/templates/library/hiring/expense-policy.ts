export default String.raw`
slug: expense-policy
title: *Expense* and travel policy
name: Expense and travel policy
also: expense reimbursement policy, travel policy, business expense policy, accountable plan, mileage reimbursement policy
use: What the company pays back, how to ask, and how soon, in a way that keeps the money tax-free.
kind: record
area: employment
when: Employees, or you as the owner of a corporation, spend their own money on the business.
sign: The owner or board adopts it. Employees sign for a copy.
state: California, Illinois, Massachusetts and several others | make you repay what employees have to spend for work, whatever your policy says.
law: What makes a repayment tax-free: an "accountable plan" | 26 C.F.R. § 1.62-2 | https://www.law.cornell.edu/cfr/text/26/1.62-2
law: The mileage rate the IRS sets each year | IRS, Standard mileage rates | https://www.irs.gov/tax-professionals/standard-mileage-rates
q: What is an accountable plan? | A policy that meets three tests: the cost was for business, the employee proves it in good time, and gives back any extra. If yours does, the money isn't taxed as pay. If it doesn't, it is.
q: I own the company. Do I need this? | If it's a corporation, yes. It's how the company can repay you for a home office or mileage without that being wages or a dividend.
with: remote-work-agreement, equipment-agreement, board-consent
---
@ The company
company: Company | Tidewater Robotics, Inc.
date: Date it starts | 2027-03-01 | date
approver: Who approves expenses | Leah Okafor
@ The limits
limit: Needs a yes first, from | 250 | money
hotel: Hotel, most for a night | 220 | money
food: Meals while traveling, most for a day | 75 | money
@ The timing
claim: Days to send in a claim | 30 | number
pay: Days until it's paid | 14 | number
---
# Expenses at {company}
This policy starts on {date}. If you spend your own money on the company's business, reasonably and honestly, we pay it back.
## The three rules {#rules}
a) **It was for work.** Say what it was for, and who was there if it was a meal.
b) **You can show it.** Send a receipt for anything over $25, and for every hotel. A photograph is fine.
c) **You send it in time.** Send your claim within {claim} days. If we gave you money in advance, bring back what's left within 60 days of spending it.
> These three make it an "accountable plan" in tax law. Skip one, and the money becomes taxable pay.
## What we pay {#what}
|| What | How much
| Your own car | The IRS mileage rate for the year, plus tolls and parking; not the drive to your usual place of work
| Flights and trains | The lowest sensible fare, in economy, with one checked bag
| Hotel | Up to {hotel} a night, or more in an expensive city with a yes first
| Meals while traveling | What you spent, up to {food} a day
| Client meals | What's reasonable, with the client's name and the reason
| Phone and internet | A fair part, if your job needs you to use your own
| Training and books | With a yes first
## What we don't pay {#not}
Fines, upgrades, minibars, movies, a guest's costs, gifts over $25 to one person in a year without a yes first, and anything we'd be embarrassed to explain to a customer.
## Asking first {#first}
Ask {approver} before spending {limit} or more. {approver} doesn't approve their own expenses; another officer does.
## Getting paid {#paid}
Send your receipts with a short note. We'll pay within {pay} days, or tell you what's missing. Making up an expense is stealing, and it ends the job.
> Pay quickly. Someone carrying $900 of the company's costs on their own card is lending it money.
## If state law gives you more {#law}
If the law where you work gives you a right to be repaid that's better than this policy, the law wins.
### I've read it
+sign employee | Employee's name:
`;
