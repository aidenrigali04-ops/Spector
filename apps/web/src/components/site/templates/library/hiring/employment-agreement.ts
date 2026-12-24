export default String.raw`
slug: employment-agreement
title: *Employment* agreement
name: Employment agreement
also: employment contract, executive employment agreement, job contract, fixed-term employment contract, key employee agreement
use: A full contract for a senior hire: duties, pay, bonus, and what's owed if the job ends.
kind: contract
area: employment
when: You're hiring someone who'll leave a good job to come, and who wants to know what happens if it ends.
not: It's an ordinary job. An [offer-letter] is enough, and easier to live with.
sign: The company signs, by someone other than the person being hired, and the employee signs.
state: California, Minnesota, North Dakota, Oklahoma | don't enforce a promise not to compete after an employee leaves. This form has none; it only asks people not to recruit your staff or use your secrets.
state: Montana | needs good cause to end a job after a trial period.
law: Severance and deferred pay have to be timed right | 26 U.S.C. § 409A | https://www.law.cornell.edu/uscode/text/26/409A
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
law: Claims of sexual harassment can't be forced into arbitration | 9 U.S.C. § 402 | https://www.law.cornell.edu/uscode/text/9/402
q: What does "cause" mean and why does it matter? | It's the list of reasons that lets the company let someone go without severance. The shorter and clearer the list, the fairer it is.
q: What is "good reason"? | The mirror image: things the company might do, like cutting pay, that let the employee leave and still be paid severance.
with: offer-letter, employee-confidentiality-agreement, severance-agreement
---
@ Who
company: Company | Pinnacle Grain Cooperative
employee: Employee | Renata Silva
date: Date | 2027-09-01 | date
start: First day | 2027-10-01 | date
@ The job
title: Job title | Chief operating officer
duties: What they're in charge of | all four elevator sites, transport, safety and about 60 people | long
boss: Who they report to | the general manager
where: Where they'll work | Salina, Kansas
term? How long | *open: Until either side ends it | fixed: For a fixed time
until: End date, if there is one | 2030-09-30 | date
@ The pay
salary: Yearly salary | 185000 | money
bonus: Yearly bonus they can earn, as a percentage of salary | 25 | number
vacation: Days of paid vacation a year | 20 | number
@ If it ends
months: Months of salary if let go without cause | 6 | number
notice: Days' notice they give before leaving | 45 | number
cover: Months they won't recruit your staff | 12 | number
---
# Employment agreement
This agreement, dated {date}, is between {company} (the **"Company"**) and {employee} (the **"Employee"**).
## The job {#job}
a) The Employee starts on {start} as {title}, in charge of {duties}. They report to {boss} and work mainly in {where}.
b) They'll work full time for the Company, do the job as well as they can, and follow its lawful policies.
c) They may teach, serve on a nonprofit board or manage their own investments if it doesn't get in the way. Any other paid work needs the Company's written consent.
## How long {#term}
[term=open] The Employee works at will. Either side can end the job at any time, but then {#ending} says what's owed.
[term=fixed] The job lasts until {until}, unless it ends sooner under {#ending}. If both want to go on after that, they'll sign something new. If they simply carry on, the Employee works at will on the same pay.
## Pay {#pay}
a) **Salary.** {salary} a year, less taxes and other deductions the law requires, paid on the Company's usual paydays. The Company will review it each year and may raise it.
b) **Bonus.** Up to {bonus}% of salary each year, for goals the Company and the Employee set in writing by the end of the first quarter. It's paid by March 15 of the next year, to someone who worked for the whole year or is owed it under {#ending}.
c) **Benefits.** The same as other senior employees get, and {vacation} days of paid vacation a year.
d) **Expenses.** The Company repays reasonable business expenses under its policy.
> Agree on the bonus goals in writing every year. A bonus with no goals becomes either an argument or a second salary.
## How the job can end {#ending}
a) **By the Employee.** With {notice} days' written notice. The Company may let them go sooner and pay them for that time.
b) **By death or disability.** If the Employee can't do the job, even with reasonable help, for 120 days in any year, as the law allows.
c) **For cause.** At once, with written reasons, for: theft, fraud or serious dishonesty; a felony, or a crime that hurts the Company; a serious breach of this agreement or an important policy; or refusing to do the job. If it can be fixed, the Employee gets 15 days to fix it first.
d) **Without cause.** For any other reason, with 30 days' written notice or pay in its place.
e) **For good reason.** By the Employee, if the Company cuts their salary by more than 5%, takes away much of their responsibility, or moves their work more than 50 miles, and doesn't put that right within 30 days of being told. They have to say so within 60 days of it happening.
## What's owed when it ends {#owed}
a) **Always:** salary up to the last day, unused vacation where the law or policy says so, and expenses.
b) **If it ends without cause or for good reason:** as well as that, {months} months of salary, paid on the usual paydays, last year's bonus if it hasn't been paid, and the Company's part of health insurance for the same {months} months if the Employee keeps it up.
c) To get what's in (b), the Employee must sign a fair release of claims within the time the Company gives, which will be at least 21 days, and not take it back. The first payment is made on the first payday after 60 days, and catches up what was missed.
> The 60 days in (c) aren't fussiness. Tax law can add a 20% penalty, on the employee, when they can choose which year they're paid in.
## Secrets and inventions {#secrets}
The Employee is signing the Company's confidentiality and invention assignment agreement with this one. It goes on after the job ends.
+whistleblower-notice
## Not recruiting {#people}
For {cover} months after the job ends, the Employee won't ask the Company's employees to leave it, except through advertising open to everyone, or use its confidential information to win its customers away. Nothing here stops them from working for whomever they like.
## Protection {#protection}
The Company will cover the Employee for claims about their work for it, and pay to defend them, as far as it does for its other officers and the law allows.
## Taxes {#taxes}
Payments under this agreement are meant to follow section 409A of the Internal Revenue Code or fall outside it, and will be read that way. The Company doesn't promise a tax result.
+disputes Kansas | the state courts in Saline County, Kansas
+general
+sign company | {company} | by
+sign employee | {employee}
`;
