export default String.raw`
slug: stock-option-plan
title: Stock *option* plan
name: Stock option plan
also: equity incentive plan, employee stock option plan, ESOP, stock incentive plan, 2027 stock plan
use: Sets aside shares for the team and gives the board the rules for granting them as options or restricted stock.
kind: record
area: business
when: You're about to promise stock to your first employee, contractor or advisor.
when: An investor wants a pool in place before the round closes.
not: You're granting options under a plan you already have. Use the [stock-option-grant].
sign: The board adopts it, and the stockholders approve it within 12 months. The secretary signs the certificate at the end.
state: California | has extra rules for private companies that grant options to people there, including a notice to file and minimum times to exercise after leaving. This plan meets the usual exercise periods.
law: What makes an option an "incentive stock option" | 26 U.S.C. § 422 | https://www.law.cornell.edu/uscode/text/26/422
law: The federal exemption for employee stock | 17 C.F.R. § 230.701 | https://www.law.cornell.edu/cfr/text/17/230.701
law: The penalty for options priced below fair value | 26 U.S.C. § 409A | https://www.law.cornell.edu/uscode/text/26/409A
q: How big should the pool be? | Work it out from the people you'll hire in the next 12 to 18 months. Many young companies land between 10% and 15%, but a list of planned hires is better than a habit.
q: What's the difference between the two kinds of option? | Incentive stock options are only for employees and can be taxed more gently. Nonqualified options can go to anyone, and the gain when they're exercised is taxed as pay.
q: How do we set the price? | With an independent valuation, usually called a 409A valuation, no more than 12 months old. Guessing low can cost your employees a 20% extra tax.
with: stock-option-grant, stockholder-consent, board-consent
---
@ The plan
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
year: Year in the plan's name | 2027
adopted: Date the board adopts it | 2027-06-01 | date
approved: Date the stockholders approve it | 2027-06-01 | date
pool: Shares set aside | 1500000 | number
@ When people leave
window? Time to exercise after leaving | *three: Three months | year: One year | long: Five years
@ When the company is sold
secretary: Secretary | Marcus Bell
sale? Options nobody takes over in a sale | *accel: Are earned in full first, then end | end: End, if not yet earned
---
# {company} // {year} stock plan
## Purpose {#purpose}
{company}, a {state} corporation (the **"Company"**), adopts this plan (the **"Plan"**) to attract and keep good people by letting them share in what they build.
## Who runs it {#admin}
a) The Company's board of directors (the **"Board"**), or a committee it names, runs the Plan. It decides who gets an award, how many shares, the price, and how they're earned, and it interprets the Plan. Its decisions made in good faith are final.
b) Only the Board can grant an award. An offer letter or a promise from an officer isn't a grant.
> Point (b) prevents the most common claim against young companies: "I was told I'd get 1%."
## The shares {#pool}
a) Up to {pool} shares of common stock may be issued under the Plan. That is also the most that may be issued through incentive stock options.
b) Shares under an award that ends, is bought back at cost, or is given up to pay its price or taxes go back into the pool.
## Who can get an award {#eligible}
Employees, directors, and people who provide real services to the Company or a company it controls. Only employees can receive incentive stock options. No award may be granted for help raising money or for promoting the Company's shares.
## Options {#options}
a) Each option is set out in a written agreement that says whether it's meant to be an incentive stock option (an **"ISO"**) or a nonqualified one. An option that can't be an ISO under tax law is nonqualified.
b) **Price.** The price per share is at least what a share is worth on the day the option is granted, as the Board decides in good faith using a method the tax rules accept. For an ISO granted to someone who owns more than 10% of the voting power, it's at least 110% of that.
c) **How long.** An option lasts no more than 10 years, or 5 years for an ISO granted to someone who owns more than 10%.
d) **Earning it.** The agreement says when the option can be exercised. Unless it says otherwise, a quarter is earned after one year of service and the rest in equal parts each month for the next three years.
e) **The yearly limit on ISOs.** If ISOs for more than $100,000 of stock, valued when granted, first become exercisable by one person in a calendar year, the extra is treated as nonqualified.
f) **Paying for shares.** By check or transfer, or in another way the Board allows, such as giving up some of the shares.
## Restricted stock {#restricted}
The Board may also sell or grant shares that the Company can buy back until they're earned. The agreement sets the price and the timing. The holder can vote the shares and receives any dividends from the start.
## When someone leaves {#leaving}
a) Service ends when a person stops being an employee, director or consultant. What hasn't been earned by then ends.
b) What has been earned can be exercised for {window=three:three months}{window=year:one year}{window=long:five years} after service ends; for one year if it ends because of disability; and for 18 months if it ends because of death. It can never be exercised after the option's own end date.
c) If service ends for cause, the whole option ends at once.
> {window=three:Three months keeps an incentive option's tax treatment, but it forces people who leave to find cash fast.}{window=year:After three months, an incentive option is taxed as a nonqualified one. People should be told.}{window=long:Generous to people who leave. After three months, an incentive option is taxed as a nonqualified one.}
## No transfer {#transfer}
An award can't be sold, pledged or given away, except by will or inheritance, or, for a nonqualified option, as a gift to family that the Board allows. Shares bought under the Plan are subject to the limits in the Company's bylaws and in the award agreement.
## Changes in the Company {#adjust}
a) **Splits and similar changes.** If the Company splits or combines its shares, pays a stock dividend or reorganizes, the Board will adjust the pool, and the number and price of shares under each award, so nobody gains or loses by it.
b) **A sale of the Company.** The buyer may take over awards, replace them, or cash them out. {sale=accel:An award that isn't taken over, replaced or cashed out is earned in full just before the sale, can be exercised until then, and ends when the sale closes.}{sale=end:An award that isn't taken over, replaced or cashed out can be exercised, as far as it's been earned, until the sale closes, and then ends.}
## Law and taxes {#law}
a) The Company won't issue shares unless it can do so lawfully. It may put a notice of the limits on them.
b) A holder must pay any tax the Company has to withhold before receiving shares.
c) The Plan is meant to keep options outside section 409A of the Internal Revenue Code, and will be read that way. The Company doesn't promise any tax result.
d) The Company will give each holder a copy of the Plan.
## No promise of a job {#job}
Nothing in the Plan gives anyone the right to keep working for the Company, or to receive an award.
## How long the Plan lasts {#term}
a) The Plan starts when the Board adopts it. If the stockholders don't approve it within 12 months, its ISOs become nonqualified options.
b) No award may be granted more than 10 years after the Board adopted the Plan.
c) The Board may change or end the Plan. A change that hurts an award already granted needs its holder's consent. The stockholders must approve a bigger pool or a change in who's eligible.
{state} law governs the Plan.
## Secretary's certificate {#certificate}
I'm the secretary of the Company. The Board adopted this Plan on {adopted}, and the stockholders approved it on {approved}.
+sign secretary | {secretary}, secretary
`;
