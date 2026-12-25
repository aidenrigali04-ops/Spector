export default String.raw`
slug: personal-guaranty
title: *Personal* guaranty
name: Personal guaranty
also: personal guarantee, individual guaranty, guarantor agreement, business loan guaranty, vendor credit guaranty, guaranty of payment
use: An owner promises to pay with their own money if their company doesn't, up to a limit and with a way out.
kind: contract
area: business
when: You're giving credit to a small company that has little of its own, or you've been asked to stand behind yours.
not: It's for a home rental. Use the [lease-guaranty]. For a right to take equipment, use the [security-agreement].
sign: The guarantor, as a person, with no job title next to the signature.
state: Every state | wants a guaranty in writing, with the guarantor's signature.
state: Arizona and some other community property states | the couple's shared property isn't at risk unless both spouses sign.
state: Asking for a spouse's signature | a lender can't require it just because someone is married, if the applicant qualifies alone.
law: When a lender can't ask for a spouse's signature | 12 C.F.R. § 1002.7(d) | https://www.law.cornell.edu/cfr/text/12/1002.7
law: One state that needs both spouses | Ariz. Rev. Stat. § 25-214 | https://www.azleg.gov/ars/25/00214.htm
law: The warning that lenders and sellers must give a consumer's co-signer | 16 C.F.R. § 444.3 | https://www.law.cornell.edu/cfr/text/16/444.3
q: What should I ask for before I sign one? | A limit, an end date, and that they go after the company first. You won't always get all three. You'll rarely get any that you don't ask for.
q: Does it end if I sell my share of the company? | No, not by itself. Send the notice this page describes, and get an answer in writing.
with: promissory-note, security-agreement, commercial-lease, purchase-agreement-goods
---
@ Who's involved
who: Guarantor | Marcus Bellweather
who_at: Guarantor's home address | 340 Larch Lane, Duluth, MN 55803
company: Company that owes | Bellweather Brewing Company, LLC
creditor: Who's owed | Northland Malt and Hops, Inc.
date: Date | 2027-02-10 | date
@ What's covered
what? What it covers | one: One debt | *all: What the company buys on credit, now and later
debt: The one debt | the promissory note for $60,000 dated February 10, 2027 | long
cap? Limit | *cap: Up to an amount | full: No limit
limit: Most the guarantor will ever pay | 40000 | money
@ How it works
first? Who has to pay first | *both: The creditor can choose | company: The creditor has to sue the company first
days: Days to pay after a demand | 15 | number
end: Ends by itself on | 2029-02-10 | date
out? Way out | *good: After 12 months of paying on time | none: Only at the end date
---
# Personal guaranty
**{creditor}** (the **"Creditor"**) is giving credit to **{company}** (the **"Company"**). To make that possible, **{who}** (the **"Guarantor"**), of {who_at}, promises to pay if the Company doesn't. This is dated {date}.
> If you're the guarantor, read this as if you were borrowing the money yourself. In a bad year, you are.
## The promise {#promise}
[what=one] a) **The Guarantor promises to pay {debt} if the Company doesn't**, with the interest and the cost of collecting it.
[what=all] a) **The Guarantor promises to pay whatever the Company owes the Creditor for goods and credit, now and until this ends, if the Company doesn't**, with the interest and the cost of collecting it.
[cap=cap] b) The Guarantor will never pay more than **{limit}** in total, interest and costs included.
[cap=full] b) There's no limit on the amount.
c) This is a personal promise. The Guarantor's own money and property stand behind it.
## When the Guarantor pays {#pay}
[first=both] a) If the Company misses a payment, the Creditor can ask the Guarantor right away. **It doesn't have to sue the Company or use other security first.**
[first=company] a) The Creditor has to sue the Company first, win, and still be unpaid, before it asks the Guarantor. That isn't needed if the Company is bankrupt or has closed.
b) The Creditor asks in writing. The Guarantor pays within {days} days.
c) If the Creditor has to give a payment back, for example in the Company's bankruptcy, the Guarantor owes that amount again.
## What doesn't let the Guarantor off {#still}
a) The Creditor can give the Company more time, change the terms, take or release other security, or settle with someone else. **The promise stays the same.** But a change that raises the interest or the amount of {what=one:the debt}{what=all:the credit above what's customary between them} only binds the Guarantor who agreed to it in writing.
b) The promise stands even if the Company can't be made to pay, unless it's because the Creditor broke its own deal.
c) The Guarantor gives up the right to formal notices, except the one in the section above.
d) The Guarantor won't claim money back from the Company until the Creditor has been paid in full.
> These are the lines that lawyers for guarantors argue about. Without them, a small change to the loan could cancel the guaranty.
## What the Creditor promises {#creditor}
a) It tells the Guarantor within 10 days if the Company is more than 30 days late.
b) It answers within 10 days when the Guarantor asks how much is owed.
## When it ends {#end}
a) This ends on {end}, for anything that the Company owes after that day.
[out=good] b) It ends sooner if the Company has paid on time for 12 months in a row and the Guarantor asks in writing.
[what=all] c) The Guarantor can stop it for the future at any time with 30 days' written notice. What the Company already owes stays covered.
d) When it ends and everything covered is paid, the Creditor says so in writing.
## A spouse {#spouse}
The Creditor isn't asking the Guarantor's spouse to sign. If the law needs both signatures to reach property that a couple shares, only the Guarantor's own property is at risk.
+law Minnesota | the state courts in St. Louis County, Minnesota
+sign guarantor | {who}
+sign creditor | {creditor} | by
`;
