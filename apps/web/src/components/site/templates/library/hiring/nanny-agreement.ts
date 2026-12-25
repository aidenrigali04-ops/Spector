export default String.raw`
slug: nanny-agreement
title: *Nanny* agreement
name: Nanny agreement
also: nanny contract, childcare employment agreement, live-in nanny contract, nanny share agreement, household employee contract
use: A family hires a nanny as an employee, with hours, pay, days off and house rules both can point to.
kind: contract
area: employment
when: Someone will look after your children in your home regularly, for pay.
not: It's an evening now and then. Use the [babysitting-agreement].
not: You're caring for an older or disabled adult. Use the [caregiver-agreement].
sign: A parent and the nanny both sign, and each keeps a copy.
state: California, Hawaii, Illinois, Massachusetts, New York, Oregon and others | have a bill of rights for people who work in homes. It can add overtime, rest days, paid leave or a written contract.
law: Household employees and tax, with this year's amounts | IRS Publication 926 | https://www.irs.gov/publications/p926
law: Live-in employees: minimum wage applies, federal overtime doesn't | 29 C.F.R. § 552.102 | https://www.law.cornell.edu/cfr/text/29/552.102
q: Is a nanny an employee or a contractor? | An employee, nearly always, because you decide the hours and how the work is done. Paying with a 1099 form is the most common mistake families make.
q: Do I have to pay taxes for a nanny? | Yes, once you pay more than a set amount in a year: $3,100 in 2027. You pay half of Social Security and Medicare and withhold the other half. A payroll service for households can do it.
q: What are guaranteed hours? | The nanny is paid for the agreed hours even in a week you don't need them all, say when you're away. Good nannies expect it.
with: babysitting-agreement, child-medical-consent, caregiver-agreement
---
@ The family and the nanny
parent: Parent or parents | Elena and Mark Castellan
address: Home address | 73 Birch Hill Road, Montclair, NJ 07042
nanny: Nanny | Sofia Reyes
kids: Children and ages | Nico, 4, and Lucy, 18 months
start: First day | 2027-02-01 | date
@ The hours
days: Days and hours | Monday to Friday, 8:00 a.m. to 5:30 p.m.
weekly: Hours a week | 45 | number
lives? The nanny | *out: Lives elsewhere | in: Lives in the home
@ The pay
rate: Hourly pay | $26.00
over: Hourly pay past 40 hours in a week | $39.00
payday: Payday | every Friday
drive: Paid for each mile driven for the family | $0.76
@ Time off
vacation: Paid vacation days a year | 10 | number
sick: Paid sick days a year | 6 | number
holidays: Paid holidays | New Year's Day, Memorial Day, July 4, Labor Day, Thanksgiving and December 25 | long
@ The work
duties: What the job includes | Looking after the children, meals and naps\nPreschool drop-off and pickup for Nico\nThe children's laundry and tidying their rooms\nA daily note on food, sleep and mood | lines
rules: House rules | Screens for 30 minutes a day at most\nNo pictures of the children online\nNo visitors without asking first | lines
@ If it ends
notice: Weeks' notice | 2 | number
---
# Nanny agreement
{parent} (the **"Family"**) are hiring {nanny} (the **"Nanny"**) to look after {kids} at {address}, starting {start}.
## The job {#job}
a) The Nanny will take care of:
- {duties}
b) Other housework, other children or pets are extra, and only if the Nanny agrees.
c) The Family's house rules:
- {rules}
> Write down what's not included too. "Could you just" is the reason most nannies leave.
## Hours {#hours}
a) The Nanny works {days}, about {weekly} hours a week, and **is paid for those hours every week, even if the Family doesn't need them all**.
b) The Family will ask at least two days ahead for extra hours, and the Nanny may say no.
[lives=in] c) The Nanny has a private room with a lock, free of charge, and at least one full day and a half off each week. Hours when they're free to leave or sleep aren't work. If the children wake them, that time is.
## Pay {#pay}
a) {rate} an hour, and {over} an hour past 40 hours in a week, paid {payday}. {lives=in:Federal law doesn't ask for overtime for a live-in employee, but the Family agrees to pay it.}
b) The Nanny is the Family's employee. The Family will withhold and pay taxes as the law requires, give a pay statement with each paycheck and a Form W-2 each January, and carry workers' compensation insurance where the state asks for it.
c) The Family repays {drive} for each mile the Nanny drives their own car for the job, and anything bought for the children with a yes first.
> Pay on the books. It protects the nanny's Social Security and unemployment, and it protects you from a tax bill years from now.
## Time off {#off}
a) {vacation} paid vacation days a year: half chosen by the Nanny with a month's notice, and half when the Family is away.
b) {sick} paid sick days, and more if state law gives more.
c) Paid holidays: {holidays}. Work on one of these is paid at one and a half times the usual rate.
## Keeping the children safe {#safety}
a) The Nanny will keep a current certificate in first aid and CPR for children. The Family pays for the course.
b) The Family will leave a signed medical consent, the doctor's number, a list of allergies, and names of people allowed to pick the children up.
c) In an emergency the Nanny calls 911 first and the Family next.
d) The Nanny won't smoke, drink or use drugs at work, use a phone while driving, or ever use physical punishment.
e) If the home has cameras, the Family has told the Nanny where they are. There are none in a bathroom or in the Nanny's room.
## Privacy {#privacy}
Each will keep the other's private life private. The Nanny won't post pictures or details of the children. This doesn't stop either from reporting a danger to a child, or the Nanny from talking about pay and working conditions.
## Checking in {#review}
They'll sit down after one month, and then every six months, to talk about how it's going and look at pay once a year.
## Ending it {#ending}
a) Either may end the job with {notice} weeks' written notice. The Family may pay for that time in place of notice.
b) The Family may end it at once if a child was put in danger, or for theft or a serious lie. The Nanny may leave at once if they're unsafe or not paid.
c) The last paycheck, with unused vacation, is paid on the last day or when state law says. {lives=in:If the Nanny lives in, they have at least two weeks to move out, unless someone's safety is at risk.}
This is the whole agreement. Changes count when both have signed them. The law of the state where the home is applies.
+sign parent | {parent}
+sign nanny | {nanny}
`;
