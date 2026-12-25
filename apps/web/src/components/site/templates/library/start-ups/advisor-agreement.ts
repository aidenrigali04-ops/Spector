export default String.raw`
slug: advisor-agreement
title: *Advisor* agreement
name: Advisor agreement
also: startup advisor agreement, advisory board agreement, board of advisors agreement, mentor agreement
use: Someone with experience helps a young company for a few hours a month, usually for a small amount of stock.
kind: contract
area: business
when: A mentor, scientist or industry expert has offered to help, and you want to know what they'll do and get.
not: They'll do real project work. Use the [consulting-agreement].
not: They're joining the board of directors. Directors are elected; see the [board-consent].
sign: An officer signs for the company and the advisor signs. If stock is promised, the board has to approve the grant separately.
state: Every state | has its own rule for exempting stock given to advisors. Most follow the federal rule, which covers real services but not help with raising money.
law: Stock given to advisors under a written agreement | 17 C.F.R. § 230.701 | https://www.law.cornell.edu/cfr/text/17/230.701
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
q: How much stock does an advisor get? | Often between 0.1% and 1% of a young company, earned monthly over one or two years. Less if the company is further along, more if the advisor opens doors every week.
q: Can we pay an advisor for introducing investors? | Be careful. Taking a fee tied to money raised can make someone an unregistered broker, which can let your investors undo their purchase.
q: Shares or options? | Shares suit a company that's worth almost nothing yet. Later on, options are usually better for the advisor, who then owes no tax when they're granted.
with: stock-option-grant, mutual-nda, board-consent
---
@ Who
company: Company's full name | Tidewater Robotics, Inc.
company_address: Company's address | 212 Eastport Way, Annapolis, MD 21403 | long
advisor: Advisor | Dr. Helen Park
advisor_address: Advisor's address | 9 Quarry Lane, Bath, ME 04530 | long
date: Start date | 2027-05-01 | date
@ The help
help: What the advisor will do | Meet with the chief executive for an hour every two weeks\nReview the sensor design before each new version\nIntroduce the Company to shipyards that could test it | lines
hours: Hours a month, at most | 6 | number
@ What they get
get? The advisor gets | *options: Options to buy shares | shares: Shares, bought at today's low price | cash: A monthly fee | nothing: Nothing but thanks
number: Number of shares | 40000 | number
months: Months to earn them all | 24 | number
fee: Monthly fee | 500 | money
---
# Advisor agreement
This agreement starts on {date}. It is between **{company}** of {company_address} (the **"Company"**) and **{advisor}** of {advisor_address} (the **"Advisor"**).
## What the Advisor will do {#help}
a) The Advisor will help the Company by doing these things:
- {help}
b) The Advisor will spend up to {hours} hours a month on it, at times that suit both.
c) The Advisor gives advice and opinions. The Company makes its own decisions and is responsible for them.
> Name specific things. "Strategic advice" is how advisors end up with stock for one coffee.
## What the Advisor gets {#pay}
[get=options] a) The Company will ask its board to grant the Advisor an option to buy {number} shares of its common stock, at a price equal to what a share is worth on the day the board approves it.
[get=shares] a) The Company will ask its board to let the Advisor buy {number} shares of its common stock, at a price equal to what a share is worth on the day the board approves it. The Company may buy back shares not yet earned, for what the Advisor paid.
[get=options,shares] b) These are earned in {months} equal monthly parts from {date}, as long as this agreement is in force. If the Company is sold while it's in force, all of them are earned just before the sale.
[get=options,shares] c) The terms will be in the Company's standard stock documents, which apply if they differ from this agreement. Until the board approves the grant, it's a plan and not a promise.
[get=cash] a) The Company will pay the Advisor {fee} a month, within 15 days after the month ends.
[get=nothing] a) The Advisor isn't paid, and has been told not to expect pay or stock later.
d) The Company will repay expenses it approves in writing beforehand, within 30 days of a receipt.
> {get=options,shares:Two years, monthly, is common. The full vesting on a sale is generous but small, and advisors ask for it.}{get=cash:Pay by the month and not by result. A fee tied to money raised can break securities law.}{get=nothing:Even an unpaid advisor needs the next three sections.}
## Not an employee {#status}
The Advisor is an independent contractor, pays their own taxes, gets no benefits, and can't sign or make promises for the Company.
## Confidential information {#confidential}
a) The Advisor will learn things about the Company that aren't public, such as its plans, designs, code, customers and finances. The Advisor will use them only to help the Company, and won't share them with anyone without its consent.
b) This doesn't cover what's public without the Advisor's fault, what they already knew, or what they learn properly from someone else.
c) The Advisor will return or delete the Company's information when this agreement ends or when asked. These duties go on for three years after that, and for a trade secret as long as it stays one.
+whistleblower-notice
## Ideas and work {#ideas}
a) The Advisor assigns to the Company everything they make or suggest for it under this agreement: inventions, designs, writing and code, and all rights in them.
b) The Advisor keeps what they made before, or make on their own time without the Company's information. If they put any of it into the Company's work, the Company may use it forever, free of charge.
## Other commitments {#conflicts}
a) The Advisor confirms that helping the Company doesn't break a duty to an employer, a university or anyone else, and won't bring anyone else's secrets into it.
b) The Advisor will tell the Company before helping a direct competitor. The Company may then end this agreement at once.
c) The Company may name the Advisor, with a short biography they've approved, on its website and in its plans while this agreement is in force.
> Professors often need their university's written permission first. Ask now, because the university may otherwise own what they invent for you.
## Ending it {#ending}
Either party may end this agreement at any time, for any reason, with five days' written notice. {get=options,shares:The Advisor keeps what was earned by the last day. }{#confidential}, {#reporting} and {#ideas} go on after it ends.
+law
+general
+sign company | {company} | by
+sign advisor | {advisor}
`;
