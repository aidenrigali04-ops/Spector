export default String.raw`
slug: offer-letter
title: *Offer* letter
name: Offer letter
also: job offer letter, employment offer, employment letter, at-will offer letter, letter of employment
use: Tells someone they have the job: the title, the pay, the start date and the few conditions that matter.
kind: contract
area: employment
when: You've chosen someone and want them to say yes this week.
not: It's an executive, or a job for a fixed term. Use the [employment-agreement].
not: The person works for themselves. Use the [independent-contractor-agreement].
sign: You sign and send it. The new employee signs to accept.
state: Montana | is the one state where, after a trial period, you usually need good cause to let someone go. Take the at-will line out there.
state: Many states | ask for a written notice of pay at hiring. New York and California have forms of their own for it.
law: Overtime, and who has to be paid it | 29 U.S.C. § 207 | https://www.law.cornell.edu/uscode/text/29/207
law: The lowest salary for a job without overtime | 29 C.F.R. § 541.600 | https://www.law.cornell.edu/cfr/text/29/541.600
law: Checking that a new hire can work here, on Form I-9 | USCIS, I-9 | https://www.uscis.gov/i-9
q: Is an offer letter a contract? | Partly. It binds you to pay what it says for work that's done. This one also says that either side can end the job at any time, which is the rule in nearly every state.
q: Can I take back an offer? | Usually, if a condition in the letter isn't met. If someone quit a job because of your offer, taking it back for no good reason can cost you.
q: Should I write the yearly salary or the pay for each pay period? | Both. A yearly figure alone has sometimes been read as a promise of a year's work.
with: employee-confidentiality-agreement, background-check-disclosure, stock-option-grant, employee-handbook
---
@ The company
company: Company | Tidewater Robotics, Inc.
company_address: Company's address | 212 Eastport Way, Annapolis, MD 21403 | long
signer: Who signs, with their title | Priya Raman, chief executive officer
@ The person and the job
name: New employee | Daniel Osei
date: Date of the letter | 2027-05-10 | date
title: Job title | Controls engineer
boss: Who they report to | Marcus Bell, chief technology officer
start: Start date | 2027-06-01 | date
where: Where they'll work | our Annapolis office, with up to two days a week from home
time? Hours | *full: Full time | part: Part time
hours: Hours a week, if part time | 24 | number
@ The pay
pay? Paid | *salary: A salary, without overtime | hourly: By the hour, with overtime
salary: Yearly salary | 104000 | money
each: Which comes to, each pay period | $4,000 every two weeks
rate: Hourly rate | $31.50
bonus? A signing bonus | *no: No | yes: Yes
bonus_amount: Amount of the bonus | 5000 | money
options? Stock options | *yes: Yes, if the board approves | no: No
shares: Number of shares | 60000 | number
@ Benefits and conditions
benefits: Benefits | Health, dental and vision insurance from the first of the month after you start\nFifteen days of paid vacation a year, plus public holidays\nA 401(k) plan after three months | lines
check? A background check | *yes: Yes | no: No
by: Answer by | 2027-05-17 | date
---
# Offer of employment
{company} // {company_address}
{date}
Dear {name},
We'd like you to join {company} (the **"Company"**) as {title}. We were impressed by you, and we think you'll do great work here. These are the terms.
> Keep the warm sentence. Someone will reread this letter tonight with their family.
## The job {#job}
You'll report to {boss} and start on {start}. You'll work at {where}. {time=full:This is a full-time job.}{time=part:This is a part-time job of about {hours} hours a week.}
## Pay {#pay}
[pay=salary] a) Your salary is {salary} a year, paid as {each}, less taxes and other deductions the law requires. The job is exempt from overtime.
[pay=hourly] a) You'll be paid {rate} an hour, less taxes and other deductions the law requires. You'll be paid one and a half times that for hours over 40 in a week, or more where state law says so. Please record all the time you work.
[bonus=yes] b) You'll also get a signing bonus of {bonus_amount} with your first paycheck. If you leave by choice within a year, you agree to pay back the part of it for the months you didn't work, as far as the law allows.
[options=yes] c) We'll ask our board to grant you an option to buy {shares} shares of the Company's common stock, at what a share is worth on the day the board approves it. It will be earned over four years, with nothing for the first year. The option agreement and the stock plan set its terms.
> {pay=salary:A salary alone doesn't make a job exempt from overtime. The duties have to fit too, and some states set a higher minimum salary than the federal one.}{pay=hourly:If you're not sure whether a job is exempt from overtime, pay by the hour. It's the safe answer.}
## Benefits {#benefits}
You'll be able to join the benefits we offer, on the terms of each plan, which can change:
- {benefits}
## What this offer depends on {#conditions}
a) You'll need to show us, within three business days after you start, documents that prove who you are and that you can work in the United States. The government's Form I-9 lists them.
b) You'll sign our confidentiality and invention assignment agreement, which comes with this letter, before you start.
[check=yes] c) We'll run a background check, after you've had the separate notice and given your permission.
d) You confirm that no agreement with a past employer stops you from doing this job, and that you won't bring anyone else's confidential information with you.
> A new hire who arrives with an old employer's files is the quickest way to be sued by a competitor.
## Leaving {#at-will}
We hope you'll be here a long time. Still, your employment is **at will**: you or the Company can end it at any time, with or without a reason or notice. Only a written agreement signed by the Company's chief executive can change that.
## Saying yes {#accept}
This letter, with the documents it mentions, is our whole offer and replaces anything we've said before. To accept, please sign below and return it by {by}. We can't wait to have you with us.
+sign company | {company}, {signer}
+sign employee | I accept: {name}
`;
