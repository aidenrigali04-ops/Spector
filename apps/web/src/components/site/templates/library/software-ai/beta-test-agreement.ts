export default String.raw`
slug: beta-test-agreement
title: *Beta test* agreement
name: Beta test agreement
also: beta tester agreement, pilot agreement, early access terms, preview agreement, product trial agreement
use: Lets people try a product before it's finished, tell you what's wrong, and keep it to themselves.
kind: contract
area: business
when: You're giving an unfinished app, device or feature to testers outside your company.
when: A business wants a trial period before it buys.
not: The product is finished and they're paying for it. Use the [saas-agreement].
sign: Each tester signs, or ticks a box, before they get access. Testers should be adults.
law: A trade secret must be kept reasonably secret to stay one | 18 U.S.C. § 1839(3) | https://www.law.cornell.edu/uscode/text/18/1839
q: Do we have to pay testers? | Not if they're volunteers trying a product for a short time. If you set their hours and tell them what to do, they start to look like workers who have to be paid.
q: Can we use a tester's kind words in our ads? | Ask first. This agreement gives you their ideas about the product. Their name and their words in an ad need separate permission.
with: one-way-nda, privacy-policy
---
@ Who
company: Company | Fathom Trail Instruments, Inc.
tester: Tester | Priyanka Rao
date: Start date | 2027-05-03 | date
@ The test
product: What's being tested | the Fathom Trail depth gauge and its phone app | long
end: Last day of the test | 2027-07-30 | date
ask: What the tester will do | Use it on at least four outings\nFill in a five-minute form after each one\nReport anything that looks unsafe the same day | lines
thanks? What the tester gets | nothing: Nothing but early access | *keep: The product, to keep | gift: A payment
amount: Payment | 100 | money
secret? Is the test a secret? | *yes: Yes | no: No, testers can talk about it
contact: Where to send reports | beta@example.com
---
# Beta test agreement
This agreement starts on {date} and ends on {end}. It is between **{company}** (the **"Company"**) and **{tester}** (the **"Tester"**).
## The test {#test}
a) The Company will let the Tester use {product} (the **"Product"**) for free until the test ends.
b) In return, the Tester will:
- {ask}
c) Reports go to {contact}. The Tester can stop at any time by saying so.
> A short, specific list gets better answers than "send us your thoughts".
## It isn't finished {#unfinished}
a) **The Product is a test version. It may stop working, lose information or give wrong results.** The Tester won't rely on it where that could hurt someone or cost real money, and will keep their own copy of anything that matters.
b) The Company may change the Product or end the test whenever it likes.
c) The Product comes as it is, without promises about how it works. The Company isn't responsible for losses caused by using it, except harm it causes through its own serious carelessness or on purpose, or where the law doesn't allow it to say so.
## What the Tester gets {#thanks}
[thanks=nothing] The Tester gets early access and the Company's thanks, and isn't owed anything else.
[thanks=keep] The Tester keeps the Product when the test ends.
[thanks=gift] The Company pays the Tester {amount} within 30 days after the test ends, if they did what's listed in {#test}.
The Tester is a volunteer, not an employee.
[secret=yes] ## Keep it quiet {#secret}
[secret=yes] a) The Tester won't show the Product to anyone, post pictures of it, or say how well or badly it works until the Company announces it or a year has passed since the test ended, whichever comes first.
[secret=yes] b) This doesn't cover what's already public, and it doesn't stop anyone from reporting a danger or a crime to a government agency.
[secret=no] ## Talking about it {#secret}
[secret=no] The Tester may talk and post about the Product, and will say it's a test version and that they got it for free.
> Under federal advertising rules, people who post about something they got for free should say so.
## Ideas and reports {#ideas}
The Company may use the Tester's reports and suggestions in any way, for free and for good. It won't use the Tester's name, picture or words in an advertisement without asking first.
## Information about the Tester {#privacy}
The Product may send the Company information about how it's used and what went wrong. The Company uses it only to improve the Product and to stay in touch about the test, doesn't sell it, and deletes what identifies the Tester within a year after the test ends.
## At the end {#end}
When the test ends, the Tester removes the test software{thanks=nothing,gift: and returns anything the Company lent them, at the Company's cost}.
+law Oregon | the state courts in Deschutes County, Oregon
+sign company | {company} | by
+sign tester | {tester}
`;
