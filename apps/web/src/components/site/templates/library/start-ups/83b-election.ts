export default String.raw`
slug: 83b-election
title: Section *83(b)* election
also: 83b, 83(b), 83b letter, restricted stock tax election, form 15620
use: Tells the IRS you choose to be taxed on your shares now, while they're worth little, and not as they vest.
kind: letter
area: tax
when: You just received shares you'll earn over time, and you'd rather pay tax on today's value.
when: It has been fewer than 30 days since the shares were transferred to you.
not: You received stock options you haven't exercised. There's nothing to elect until you hold shares.
not: More than 30 days have passed. The deadline can't be extended; talk to a tax lawyer.
sign: You sign it. Mail it to the IRS office where you file your return, by certified mail with a return receipt, and give your company a copy.
state: Most states | follow the federal election without a separate filing. Check yours if you live in one state and work in another.
law: What the election has to say, and when it's due | 26 C.F.R. § 1.83-2 | https://www.law.cornell.edu/cfr/text/26/1.83-2
law: The tax rule it changes | 26 U.S.C. § 83 | https://www.law.cornell.edu/uscode/text/26/83
law: The IRS's own form for the same election, Form 15620 | Form 15620 (PDF) | https://www.irs.gov/pub/irs-pdf/f15620.pdf
q: Is the deadline really 30 days? | Yes, counted from the day the shares were transferred, weekends and holidays included. If day 30 is a weekend or a legal holiday, the next business day counts. No one at the IRS can give you more time.
q: Should I use this letter or the IRS form? | Either works. The IRS published Form 15620 for the same election, and using it is optional. This letter says everything the regulation asks for.
q: What if the shares end up worthless? | You don't get back the tax you paid on them when you filed. For founder shares bought at their full value, that tax is usually zero, which is why nearly every founder files.
with: founder-stock-purchase, founders-agreement, initial-board-consent
---
@ You
name: Your full name | Priya Raman
address: Your address | 88 Harbor Road, Annapolis, MD 21401 | long
tin: Your Social Security number | | text | Safer to write it in by hand after you print it.
@ The shares
shares: Number of shares | 4000000 | number
company: Company's full name | Tidewater Robotics, Inc.
company_kind: What it is | a Delaware corporation
transferred: Date the shares were transferred | 2027-02-15 | date
year: Tax year | 2027
@ What they're worth
fmv_each: Fair market value of each share that day | $0.0001
fmv: Fair market value of all of them | 400 | money
paid: What you paid for them | 400 | money
income: The difference, which you include in income | 0 | money
@ The limits on them
months: Months to earn them all | 48
irs: IRS address for your state | Department of the Treasury, Internal Revenue Service, Kansas City, MO 64999-0002 | long | Use the address for sending Form 1040 without a payment, for the state you live in.
---
**Sent by certified mail, return receipt requested**
{irs}
**Election under section 83(b) of the Internal Revenue Code**
I choose, under section 83(b) of the Internal Revenue Code and section 1.83-2 of the Treasury Regulations, to include in my gross income for {year} the amount by which the fair market value of the property described below is more than what I paid for it.
> The first line is the election itself. Everything after it is what the regulation says the letter must contain.
1) **Taxpayer.** My name is {name}. My address is {address}. My taxpayer identification number is {tin}. My tax year is the calendar year {year}.
2) **Property.** {shares} shares of the common stock of {company}, {company_kind}.
3) **Date of transfer.** The shares were transferred to me on {transferred}.
4) **Restrictions.** The shares are subject to a right of {company} to buy back the part I haven't earned if I stop working for it, at the lower of what I paid or what they're then worth. That right ends in steps over {months} months.
5) **Fair market value.** On the date of transfer, without regard to any restriction except one that by its terms will never lapse, the fair market value of the shares was {fmv_each} a share, {fmv} in total.
6) **Amount paid.** I paid {paid} for the shares.
7) **Amount included in income.** I include {income} in my gross income.
8) **Copies.** I have given a copy of this statement to {company}, for which I perform the services in connection with which the shares were transferred. I am the person who received the shares.
> If a trust or someone else received the shares, they get a copy too, and point 8 should say so.
Signed under the date below.
+sign taxpayer | {name}
> Keep three things together: this letter, the post office receipt with its date, and the green card when it comes back.
`;
