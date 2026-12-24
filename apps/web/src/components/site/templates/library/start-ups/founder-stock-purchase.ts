export default String.raw`
slug: founder-stock-purchase
title: Founder *stock* purchase agreement
also: restricted stock purchase agreement, RSPA, founder shares agreement, vesting agreement
use: The company sells a founder their shares, and can buy back the part they haven't earned if they leave.
kind: contract
area: business
when: The company has been incorporated and its board has approved the sale of founder shares.
when: You want each founder's shares to be earned over time, which most investors will ask for.
not: You haven't incorporated. Start with the [founders-agreement].
not: You're giving shares to an employee or adviser. They usually get options, or the [advisor-agreement].
sign: An officer signs for the company (not the founder buying, if there's another) and the founder signs. In a community property state, the founder's spouse signs the consent at the end.
state: Every state | has its own securities law. Sales to founders usually fit an exemption, but some states want a short notice filed. California's is due within 15 days of the sale.
law: What an 83(b) election has to say, and the 30-day deadline | 26 C.F.R. § 1.83-2 | https://www.law.cornell.edu/cfr/text/26/1.83-2
law: The federal exemption most founder sales use | 15 U.S.C. § 77d(a)(2) | https://www.law.cornell.edu/uscode/text/15/77d
q: What price should founders pay? | Usually a tiny one, like $0.0001 a share, because a company with no product or money isn't worth more yet. The price should be what the shares are really worth on the day.
q: What if I miss the 83(b) deadline? | You can be taxed as the shares vest, on what they're worth then, which can be a great deal more. The 30 days can't be extended, so file the same week you sign.
q: Can a founder pay with an idea? | Yes. Many founders pay with a small check plus an assignment of what they've already built.
with: 83b-election, initial-board-consent, technology-assignment
---
@ The sale
company: Company's full name | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
founder: Founder | Priya Raman
address: Founder's address | 88 Harbor Road, Annapolis, MD 21401 | long
date: Date of the sale | 2027-02-15 | date
shares: Number of shares | 4000000 | number
price: Price for each share | $0.0001
total: Total price | 400 | money
pay? Paid with | *cash: Money | work: What the founder built, under a technology assignment | both: Money and what the founder built
@ Earning the shares
start: Day the clock starts | 2027-02-01 | date
vest? Shares are earned over | *48: Four years, with nothing for the first year | 36: Three years, with nothing for the first year | none: Nothing to earn; they're owned outright
accel? If the company is sold | *double: All are earned if the founder is then let go | single: All are earned on the sale | no: Nothing speeds up
---
# Founder stock purchase agreement
This agreement is made on {date} between **{company}**, a {state} corporation (the **"Company"**), and **{founder}** of {address} (the **"Founder"**).
## The sale {#sale}
a) The Company sells the Founder {shares} shares of its common stock (the **"Shares"**) at {price} a share, for a total of {total}.
b) {pay=cash:The Founder pays by check or transfer today.}{pay=work:The Founder pays by assigning to the Company, today, the work described in a separate technology assignment.}{pay=both:The Founder pays partly by check or transfer today, and partly by assigning to the Company the work described in a separate technology assignment.}
c) The Company's board of directors has approved this sale and the price, which it believes is what the Shares are worth today.
> Keep proof of payment, even for $40. "Did the founders ever pay for their shares?" is a real question in every investment.
[vest=48,36] ## Earning the Shares {#vesting}
a) On {start} none of the Shares is earned. If the Founder is still working for the Company one year later, {vest=48:a quarter}{vest=36:a third} of the Shares is earned on that day. After that, {vest=48:1/48}{vest=36:1/36} of the Shares is earned at the end of each month the Founder keeps working for the Company, until all are.
b) "Working for the Company" includes being an employee, a director or a consultant, and approved leave.
c) {accel=double:If the Company is sold and, within 12 months after, the Founder is let go without cause or leaves because their pay, duties or place of work got materially worse, all of the Shares are earned on that day.}{accel=single:If the Company is sold while the Founder works for it, all of the Shares are earned just before the sale.}{accel=no:A sale of the Company doesn't make any Shares earned sooner.}
d) **"Cause"** means dishonesty that harms the Company, a felony, a serious breach of a written agreement with the Company that isn't fixed within 15 days of notice, or a refusal to do the job after a written warning.
> {accel=double:Called a "double trigger": a sale and a lost job. Most investors accept it.}{accel=single:Called a "single trigger". Buyers dislike it, because nothing then keeps the founder around.}{accel=no:Simple, but a founder let go the week after a sale loses what wasn't earned.}
[vest=48,36] ## The Company's right to buy back {#repurchase}
a) When the Founder stops working for the Company for any reason, including death or disability, the Company may buy the Shares that aren't earned. It pays what the Founder paid for them or what they're then worth, whichever is less.
b) The Company has 90 days to say it's buying, and it may let someone else buy instead. If it says nothing in that time, it is treated as having bought them all on the 90th day, and it will pay for them then.
c) Until they're earned, the Company's secretary holds the Shares for safekeeping with the signed transfer in Attachment A. The Founder can still vote them and receive dividends.
> The Company doesn't have to act for the buyback to happen. That protects the other founders if someone forgets.
## Selling or giving away the Shares {#transfer}
a) Shares that aren't earned can't be sold, given away or pledged.
b) Before selling earned Shares, the Founder must tell the Company the buyer's name, the price and the terms. The Company, or someone it names, then has 30 days to buy on the same terms.
c) This doesn't apply to a transfer by will or inheritance, or to a trust for the Founder's family, if whoever receives the Shares agrees in writing to this agreement.
d) If the Company sells shares to the public, the Founder won't sell any for up to 180 days after, if the underwriters ask the same of all officers and directors.
e) Point (b) ends when the Company's shares are first sold to the public.
## What the Founder confirms {#confirms}
The Founder:
a) is buying the Shares as an investment for themselves, and not to resell them;
b) knows the Shares aren't registered under the Securities Act of 1933 or any state's law, so they can't be resold unless they are registered or an exemption applies;
c) knows the Company well, has asked what they wanted to, and can afford to lose what they paid; and
d) knows the Company may mark the Shares, on paper or in its records, with these limits.
## Taxes {#taxes}
a) The Founder is responsible for the taxes on the Shares and isn't relying on the Company for tax advice.
b) If any Shares have still to be earned, the Founder can choose to be taxed on them now by filing an election under section 83(b) of the Internal Revenue Code within 30 days after the date of this agreement. **Filing it on time is the Founder's job alone, even if the Company or its lawyers offer to help.** The Founder will give the Company a copy.
> Put the date in your calendar today: 30 days from signing, counting weekends. No one can extend it.
## No promise of a job {#job}
This agreement doesn't promise the Founder a job, or any length of service. The Company or the Founder can end their work at any time, subject to any other agreement between them.
+law
+general
+sign company | {company} | by
+sign founder | {founder}
=== Transfer to be held by the Company {#transfer-form}
For value received, {founder} transfers to {company} ______ shares of its common stock, standing in the undersigned's name on its books, and appoints its secretary to make the transfer on those books.
This transfer may be used only under the Founder stock purchase agreement dated {date}. **Sign it, but leave the date and the number of shares blank.**
+sign founder | {founder}
=== Consent of the Founder's spouse {#spouse}
I'm the spouse of {founder}. I've read the Founder stock purchase agreement dated {date} between my spouse and {company}. I agree to it, including the Company's right to buy back Shares, and I agree that any interest I may have in the Shares is bound by it. I've had the chance to talk to my own lawyer.
> Only for a married founder in a community property state. If that isn't you, leave this page out.
+sign spouse | Spouse's name:
`;
