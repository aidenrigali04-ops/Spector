export default String.raw`
slug: co-marketing-agreement
title: *Co-marketing* agreement
name: Co-marketing agreement
also: co-branding agreement, cross-promotion agreement, marketing partnership agreement, sponsorship swap
use: Two brands promote each other, and agree on who does what, who pays, and who gets the names of people who sign up.
kind: contract
area: business
when: You're running a campaign, bundle, event or giveaway with another brand.
not: One side is paid for each customer it sends. Use the [referral-agreement].
not: One side is paying a person to post. Use the [influencer-agreement].
sign: Someone with authority signs for each brand.
state: Several states | want prize promotions registered, or bonded, when the prizes are worth more than a set amount. If your campaign gives something away, write [contest-rules].
law: Commercial email rules, including who counts as the sender | 16 C.F.R. § 316.2 | https://www.law.cornell.edu/cfr/text/16/316.2
law: Telling people when you're paid to recommend something | 16 C.F.R. § 255.5 | https://www.law.cornell.edu/cfr/text/16/255.5
q: Who owns the email list from a joint campaign? | Decide first, and tell people when they sign up. If the form names only one brand, only that brand should email them.
with: referral-agreement, trademark-license, contest-rules
---
@ The two brands
a: First brand | Saltgrass Surf Co.
b: Second brand | Sunny Side Sunscreen, Inc.
start: Campaign starts | 2027-05-20 | date
end: Campaign ends | 2027-07-05 | date
@ The campaign
what: The campaign | a summer bundle of a rash guard and a tube of reef-safe sunscreen, sold on both brands' websites | long
a_does: What the first brand does | Make and ship the bundles\nSend two emails to its list and post four times | lines
b_does: What the second brand does | Supply 2,000 tubes at cost\nSend one email to its list and post four times | lines
budget: Shared budget for ads | 10000 | money
@ Who gets what
split: First brand's share of costs and profits, as a percentage | 60 | number
names? People who sign up go to | *both: Both brands, and the form says so | own: Only the brand whose page they used
---
# Co-marketing agreement
{a} and {b} will run this campaign together from {start} to {end}: {what} (the **"Campaign"**).
## Who does what {#roles}
a) {a} will:
- {a_does}
b) {b} will:
- {b_does}
c) Each will show the other every ad, email and post that uses its name, and wait for a yes. No answer within three business days counts as a yes.
> Silence as a yes keeps a two-week campaign from waiting on someone's vacation. If your brand is strict, change it.
## Money {#money}
a) The two will spend up to {budget} together on ads. {a} pays {split}% of that and {b} pays the rest.
b) Profit from the Campaign is what customers pay, less tax, refunds, shipping, the cost of the goods and those ads. It's split in the same way.
c) Whoever takes the payments will send the other a statement and its share within 30 days after the Campaign ends.
## Names and logos {#marks}
a) Each lets the other use its name, logo and approved pictures for the Campaign only, as its guidelines say.
b) Neither gets any right in the other's brand. Each will stop using it when the Campaign ends, except in posts already published.
## People's information {#data}
a) {names=both:The sign-up form will say, before anyone submits it, that both brands will receive their details, and will link to both privacy policies.}{names=own:Each brand keeps the details of people who sign up on its own page, and won't pass them to the other.}
b) Each will follow the law on marketing emails and texts, honor every request to stop, and keep people's details safe.
c) Neither will hand over its existing customer list.
> A shared list is worth more than the sales. Settle it here.
## Promises to customers {#truth}
Each promises that what it says about its own products is true and can be proved, that its products are safe and lawful, and that it will handle complaints about them. Each will make clear, where it matters, that the two brands are working together.
+indemnity
## If something goes wrong {#ending}
a) Either may leave the Campaign at once if the other does something that seriously harms its reputation, or breaks this agreement and doesn't fix that within five days of being told.
b) Orders already taken will be filled, and the money settled as above.
+law Florida | the state courts in Brevard County, Florida
+general
+sign first_brand | {a} | by
+sign second_brand | {b} | by
`;
