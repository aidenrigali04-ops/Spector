export default String.raw`
slug: affiliate-agreement
title: *Affiliate* program agreement
name: Affiliate program agreement
also: affiliate marketing agreement, affiliate contract, affiliate terms, influencer affiliate agreement, commission link agreement
use: Pays people a commission for the sales their links and codes bring you.
kind: contract
area: business
when: Bloggers, creators or customers will share links to what you sell.
not: You're paying for posts, whether or not they sell anything. Use the [influencer-agreement].
not: You're paying for introductions to bigger clients. Use the [referral-agreement].
sign: You and the affiliate, or let affiliates accept it online when they join.
state: Many states | may count affiliates who live there when they decide whether you owe their sales tax. Ask your accountant once the program grows.
law: Saying that a link pays you | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
law: Rules for marketing emails | 15 U.S.C. § 7704 | https://www.law.cornell.edu/uscode/text/15/7704
q: What has to be said next to a link? | That you're paid for it, in plain words, close to the link and easy to notice. "I earn a commission if you buy through this link" does it. "Affiliate link" alone may not.
q: Am I responsible for what affiliates say? | You can be. The rules expect a company to tell its affiliates what's allowed, and to check.
q: What stops people using their own link? | The words below do: no commission on your own orders, and none on orders that come from coupon sites or ads on your brand name.
with: influencer-agreement, referral-agreement, website-terms, co-marketing-agreement
---
@ Who
company: Company | Saltgrass Skincare, LLC
company_address: Company's address and email | 402 Marine Street, Wilmington, NC 28401, partners@saltgrass.example | long
affiliate: Affiliate | Dahlia Whitcomb
affiliate_address: Affiliate's address and email | 9 Orchard Lane, Asheville, NC 28801, hello@dahliawhitcomb.example | long
start: Start date | 2027-03-01 | date
@ The money
rate: Commission | 12% of what the customer pays, before tax and shipping
window: Days a click counts for | 30 | number
hold: Days before a sale is final, for returns | 45 | number
least: Smallest payment sent | 50 | money
when: When commissions are paid | the 15th of each month, by bank transfer
@ The rules
where: Where the affiliate may share links | their own website, newsletter and social media accounts | long
ads? Ads that use the company's name | *no: Not allowed | ask: Only with written permission
---
# Affiliate program agreement
This agreement starts on {start} between **{company}** (the **"Company"**), of {company_address}, and **{affiliate}** (the **"Affiliate"**), of {affiliate_address}.
## How it works {#works}
a) The Company gives the Affiliate links and codes of their own. A sale counts when a new order comes through one within {window} days of the click.
b) If a customer used more than one affiliate's link, the last one counts. The Company's tracking decides, unless it's shown to be wrong.
c) The Company sets its own prices and may refuse any order.
## Commission {#commission}
a) The Company pays {rate}, on {when}, once a sale is {hold} days old. Smaller sums than {least} wait for the next payment.
b) Nothing is paid on orders that are returned, refunded, cancelled or fake, or on the Affiliate's own orders. The Company may take back a commission it already paid on one.
c) The Affiliate can see clicks, sales and commissions online, and has 60 days to question a payment.
> {hold} days covers the time a customer has to send something back. It's the most common cause of arguments, so it's better said at the start.
## Saying it's paid {#disclosure}
**The Affiliate will tell people, right beside every link or code, that they earn money from it.** It has to be in plain words, in the same language as the post, and seen before the link is clicked. In a video it's said out loud and shown.
> Federal rules make this the law, not a courtesy. The Company can be fined for what its affiliates leave out.
## Rules for sharing {#rules}
a) The Affiliate may share links on {where}.
b) The Affiliate will say only what's true, and only about things they've tried or that the Company has told them in writing. No promises about health or income.
c) No spam. The Affiliate sends emails only to people who asked for them, and only with a working way to stop them.
d) The Affiliate won't use fake reviews, fake accounts, coupon sites, or anything that puts a cookie on someone's device without a click.
e) {ads=no:The Affiliate won't buy ads on the Company's name, or on anything close to it.}{ads=ask:The Affiliate may buy ads on the Company's name only with written permission.}
## Names and pictures {#names}
The Affiliate may use the Company's name, logo and pictures from the affiliate page, unchanged, to share links while this agreement lasts. The Affiliate may not register a website, account or trademark that looks like the Company's. The Company may repost the Affiliate's posts about it, with credit.
## Independent {#independent}
The Affiliate isn't an employee, partner or agent of the Company, can't make promises for it, and pays their own taxes and costs.
## Ending it {#ending}
Either side may end this at any time by email. The Affiliate then takes the links down within 10 days, and is paid for sales made before the end. If the Affiliate broke the rules above, the Company may end it at once and keep back the commissions that came from it.
+general
+law North Carolina | the state courts in New Hanover County, North Carolina
+sign company | {company} | by
+sign affiliate | {affiliate}
`;
