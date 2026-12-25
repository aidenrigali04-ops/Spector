export default String.raw`
slug: family-loan-agreement
title: Loan agreement for *family*
name: Family loan agreement
also: loan to family member, intra family loan, loan to son or daughter, family promissory note, parent child loan agreement, friends and family loan
use: Lends money to someone you'll see at Thanksgiving, and settles the awkward questions while everyone still likes each other.
kind: contract
area: estate-planning
when: Money is going to a child, a sibling, a parent or a close friend, and you both mean it to come back.
not: You don't expect it back. Then it's a gift, so say so. For a business loan, use the [promissory-note].
sign: Everyone who's lending and everyone who's borrowing. If the borrower is married, decide together whether both sign.
state: Every state | caps interest, for families too.
state: To deduct the interest on a home loan | the borrower needs a recorded mortgage. This paper alone won't do it.
law: Tax on loans with little or no interest | 26 U.S.C. § 7872 | https://www.law.cornell.edu/uscode/text/26/7872
law: The lowest rates that the IRS accepts, new each month | IRS, Applicable federal rates | https://www.irs.gov/applicable-federal-rates
law: Gifts, and when you have to report one | IRS, Questions on gift taxes | https://www.irs.gov/businesses/small-businesses-self-employed/frequently-asked-questions-on-gift-taxes
q: Do we have to charge interest? | For $10,000 or less, usually not. Above that, use at least the IRS rate for the month you lend. If you don't, the IRS may tax the lender on interest that was never paid.
q: Can I just let them off a payment? | Yes. What you forgive is a gift. In 2027 each person can give any other person $20,000 without having to report it.
q: Isn't a contract cold? | It's kinder than a silence at dinner. Most of this page is about what happens when life goes wrong, and it lets people off the hook.
with: promissory-note, paid-in-full-letter, last-will, security-agreement
---
@ The two sides
lender: Who's lending | Walter and June Okafor
borrower: Who's borrowing | Naomi Okafor
date: Date | 2027-05-01 | date
@ The loan
amount: Amount | 24000 | money
for: What it's for | the deposit on her first home
interest? Interest | *yes: Yes | no: No
rate: Interest a year, in percent | 4.25 | number | Use at least the IRS rate for this month
@ Paying it back
payment: Each month | 350 | money
first: First payment | 2027-07-01 | date
skip: Months a year that can be skipped | 2 | number
@ When life happens
pause: Months of pause after losing a job or falling ill | 6 | number
lender_dies? If the lender dies first | *share: What's left comes off the borrower's inheritance | gone: What's left is forgiven | owed: It's owed to the estate
gift? Forgiving a payment | *write: Only if it's in writing | never: We won't
knows? Who knows about it | *all: The whole family | few: Only us, and whoever settles the estate
helper: Someone you both trust to help you talk | Aunt Delphine
---
# Family loan agreement
**{lender}** (**"we"**, whether that's one person or two) are lending money to **{borrower}** (**"you"**) for {for}. This is dated {date}.
## It's a loan, not a gift {#loan}
We're lending you **{amount}**, and **you promise to pay all of it back**. We wrote this down because we love each other, and don't want to remember it differently in five years.
> Say it out loud, too. "I thought it was a gift" is what most family loan fights are about.
## Interest {#interest}
[interest=yes] You pay {rate} percent a year on what you still owe.
[interest=no] You pay no interest.
> {interest=yes:The lender reports this interest as income. The IRS publishes its lowest rate each month: short loans up to 3 years, middle ones up to 9, and long ones after that.}{interest=no:Over $10,000, a loan without interest can cost the lender tax. If your loans to each other stay under $100,000, and the borrower has little investment income, it usually comes to nothing.}
## Paying it back {#pay}
a) You pay {payment} a month, starting on {first}, until it's all paid.
b) You can skip up to {skip} months in any year. Tell us before the month starts. The loan just takes that much longer.
c) You can always pay more, or all of it.
d) We'll both keep the same list of payments, and look at it together every January.
> Pay by bank transfer, never in cash. If the IRS, a divorce court or a brother ever asks, the bank record answers.
## When life happens {#life}
a) **If you lose your job or get seriously ill**, payments stop for up to {pause} months, with no interest for that time.
b) If you miss payments and haven't said why, we'll ask. If we can't sort it out, {helper} will sit down with us. **Nobody goes to court before that.**
c) If you're still behind six months after that talk, we can ask for everything that's left.
[lender_dies=share] d) If we die before it's paid, what's left counts as part of what you inherit from us. If you inherit less than that, you owe the rest to the estate.
[lender_dies=gone] d) If we die before it's paid, you owe nothing more.
[lender_dies=owed] d) If we die before it's paid, you owe what's left to our estate, on the same terms.
e) If you die first, we won't ask your spouse or your children for it. We can ask your estate, if there's enough.
f) If you divorce, this is still a debt that you owe us, and we'd like the court to see it that way.
> Make your will say the same thing about this loan. If the two disagree, the will usually wins the argument and the family loses it.
## Forgiving some of it {#forgive}
[gift=write] We may decide to forgive a payment, or all of it. It counts only if we write it down, with the date and the amount. That's a gift, and we'll look after any tax form.
[gift=never] We don't plan to forgive any of it, so please don't count on that.
## Who knows {#who}
{knows=all:We've told the rest of the family, so nobody finds out by surprise.}{knows=few:We'd like to keep this between us. We've put a copy with our wills, so that whoever settles our estate will know.}
## Changing it {#change}
We can change anything here, if all of us sign the change.
+sign lender | {lender}
+sign borrower | {borrower}
=== Payments {#list}
|| Date | Paid | Still owed | Initials
| ________ | ________ | ________ | ________
| ________ | ________ | ________ | ________
| ________ | ________ | ________ | ________
| ________ | ________ | ________ | ________
`;
