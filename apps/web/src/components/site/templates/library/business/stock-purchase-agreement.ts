export default String.raw`
slug: stock-purchase-agreement
title: *Stock* purchase agreement
name: Stock purchase agreement
also: SPA, share purchase agreement, membership interest purchase agreement, buy a company, sale of company shares
use: You buy a whole company by buying its shares, so everything it owns and owes comes with it.
kind: contract
area: business
when: You're buying all of a small company, and want its contracts, licenses and history to carry on.
not: You'd rather not take its old debts. Use the [asset-purchase-agreement].
not: One owner is selling some shares to another. Use the [stock-transfer].
sign: Every owner who's selling signs, and so does the buyer. In a community property state, sellers' spouses sign too.
state: Every state | has a rule against misleading someone who sells or buys shares, and it applies to a corner shop's shares as well as a public company's.
law: The federal rule against misleading a buyer or seller of shares | 17 C.F.R. § 240.10b-5 | https://www.law.cornell.edu/cfr/text/17/240.10b-5
law: Treating a share purchase as an asset purchase for tax | 26 U.S.C. § 338 | https://www.law.cornell.edu/uscode/text/26/338
q: What should I check before I sign? | Three years of tax returns, the ten largest customers, every contract that ends or changes if the owner does, employees and what they're owed, lawsuits, insurance, and who really owns the shares.
q: What are representations and warranties? | Promises about facts: these are all the shares, these are all the debts, nobody's suing us. If one turns out to be false, the seller pays. They're also how a buyer finds out, because sellers list the exceptions.
with: letter-of-intent, asset-purchase-agreement, non-compete-sale-of-business
---
@ Buyer and sellers
buyer: Buyer | Meridian Subsea Holdings, Inc.
company: Company being bought | Tidewater Robotics, Inc.
state: State it's incorporated in | Delaware
s1: First seller | Priya Raman
s1_shares: The first seller's shares | 4000000 | number
s2: Second seller | Marcus Bell
s2_shares: The second seller's shares | 4000000 | number
date: Date | 2029-03-01 | date
@ The price
price: Price for all of the shares | 6500000 | money
cash: Working capital the company should have at closing | 400000 | money
held: Kept in escrow for claims | 650000 | money
held_months: Months it's kept there | 15 | number
@ Closing
closing: Closing date | 2029-04-16 | date
floor: Losses before the buyer can claim | 40000 | money
noncompete: Years the sellers won't compete | 3 | number
where: Where they won't compete | the United States
---
# Stock purchase agreement
This agreement, dated {date}, is between {buyer} (the **"Buyer"**) and {s1} and {s2} (the **"Sellers"**), who own all the shares of {company}, a {state} corporation (the **"Company"**).
## The sale {#sale}
a) At closing the Sellers sell to the Buyer all of the Company's shares (the **"Shares"**), free of any debt or claim:
|| Seller | Shares
| {s1} | {s1_shares}
| {s2} | {s2_shares}
b) The price is {price}, divided between the Sellers in proportion to their Shares.
c) At closing the Buyer pays {held} of it to an escrow agent, pays off the Company's bank loans out of the rest, and pays the Sellers what remains.
> The buyer gets the company with everything in it, good and bad. Most of what follows is about finding the bad before closing.
## Adjusting the price {#adjust}
a) The price assumes the Company has {cash} of working capital at closing: its cash, stock and unpaid invoices less its unpaid bills.
b) Within 60 days after closing, the Buyer will send the Sellers its count. If it's more than $10,000 away from that figure, the price goes up or down by the whole difference. If the two sides can't agree within 30 days, an independent accountant decides.
## What the Sellers promise about the Shares {#shares}
Each Seller promises that they own the Shares beside their name, that nobody else has a claim to them, and that they're free to sell them. The Shares are all the shares there are, and nobody has an option or a promise of more.
## What the Sellers promise about the Company {#company}
Except for what they've listed in Attachment A, the Sellers promise that, today and at closing:
a) **Accounts.** Its financial statements for the last three years are complete and fair, and nothing bad and important has happened since.
b) **Debts.** It has no debts except those in the accounts or run up in ordinary business since.
c) **Taxes.** It has filed every return and paid every tax on time, including payroll taxes.
d) **Contracts.** Its important contracts are in force, nobody has broken them, and none ends or changes because of this sale.
e) **Property and technology.** It owns or may use everything it needs, including its technology, and everyone who made that technology has assigned it to the Company.
f) **People.** It has paid its employees all they've earned, followed employment law, and told the Buyer about every bonus, pension and promise.
g) **Law and disputes.** It follows the law, has its permits, and isn't in a lawsuit or investigation or, as far as the Sellers know, about to be.
h) **Personal information.** It has kept its privacy promises and hasn't had a data breach it didn't report.
i) **Nothing hidden.** Nothing the Sellers told the Buyer in writing is false or leaves out something that makes it misleading.
> Sellers: the list in Attachment A protects you. What you disclose, the buyer can't claim for later.
## What the Buyer promises {#buyer}
The Buyer promises that it can sign this agreement, has the money, is buying the Shares for itself and not to resell, and has had the chance to look into the Company.
## Until closing {#before}
a) The Sellers will have the Company carry on as usual, and won't pay themselves anything beyond their ordinary salaries, or do anything important without the Buyer's consent.
b) They'll give the Buyer access to its records, sites and people, and won't talk to any other buyer.
c) The Buyer doesn't have to close unless the promises above are still true, nothing seriously bad has happened to the Company, and the consents marked in Attachment A have come through.
d) If closing hasn't happened within 60 days after the closing date, whoever isn't at fault may end this agreement.
## Closing {#closing}
Closing is on {closing}, by exchange of signed copies. The Sellers hand over transfers of the Shares, the Company's records, and signed resignations of its directors and officers. They release the Company from any claim they have against it, except for unpaid salary. The Buyer pays as {#sale} says.
## Afterward {#after}
a) For {noncompete} years after closing, the Sellers won't own, run or work for a business in {where} that competes with what the Company does today, and won't recruit its employees or turn away its customers.
b) They'll keep the Company's private information private.
c) The Sellers prepare and pay for its income tax returns for the time before closing, and the Buyer for the time after.
## If a promise is broken {#indemnity}
a) The Sellers will pay the Buyer for losses that come from a broken promise in this agreement, or from the Company's taxes for the time before closing. The Buyer will do the same for its promises.
b) The Buyer can claim only once its losses pass {floor}, and then for all of them.
c) The claim comes out of the escrow first. What's left of the escrow goes to the Sellers after {held_months} months, less open claims.
d) Beyond the escrow, a Seller owes only for taxes, for who owns the Shares, and for fraud. For taxes and ownership that's never more than what that Seller was paid.
> Escrow means the buyer doesn't have to chase the sellers, and the sellers know the most they can lose.
+disputes
+general
+sign buyer | {buyer} | by
+sign first_seller | {s1}
+sign second_seller | {s2}
=== What the Sellers have told the Buyer {#disclosures}
|| Subject | What the Buyer should know
| Contracts that need someone's consent |
| Debts and guaranties |
| Lawsuits, claims and complaints |
| Taxes not yet settled |
| Open-source software and shared technology |
| Bonuses and promises to employees |
| Anything else |
`;
