export default String.raw`
slug: irs-penalty-letter
title: Ask the IRS to drop a *penalty*
name: IRS penalty abatement letter
also: penalty abatement request, first time abatement letter, reasonable cause letter IRS, late filing penalty letter, late payment penalty waiver, IRS penalty forgiveness letter
use: Asks the IRS to take off a late-filing or late-payment penalty, with the reason and the proof it looks for.
kind: letter
area: tax
when: You filed or paid late, a penalty came, and you either have a clean record or a real reason.
not: You think the tax itself is wrong. Follow the steps on the notice instead, and mind its deadline.
sign: The taxpayer, or both of you on a joint return. A tax professional needs a power of attorney on file (Form 2848).
state: A clean three years | is often enough by itself. For 2025 returns and later, the IRS says it now skips the penalty on its own for people with one, and sends a letter to say so.
state: Interest | almost never comes off, except the part that was charged on a penalty that does.
state: State taxes | have penalties and forms of their own. Send that state a letter like this one.
law: Penalties for late filing and late payment | 26 U.S.C. § 6651 | https://www.law.cornell.edu/uscode/text/26/6651
law: What counts as a good reason | IRS, Penalty relief for reasonable cause | https://www.irs.gov/payments/penalty-relief-for-reasonable-cause
law: Relief for a clean record, and how it changed in 2026 | IRS, Administrative penalty relief | https://www.irs.gov/payments/administrative-penalty-relief
law: The form, if you've already paid the penalty | IRS, Form 843 | https://www.irs.gov/forms-pubs/about-form-843
q: Can I just call? | Yes, and for a clean record that's the quickest way. Use the number on the notice, and have it in front of you.
q: What isn't a good reason? | Forgetting, being busy, or trusting a preparer to file on time. The IRS expects you to keep track of the date yourself.
q: Should I pay the tax first? | Yes, if you can, or set up a plan. The late-payment penalty keeps growing until the tax itself is paid.
with: payment-plan, foia-request, demand-for-payment, debt-settlement-agreement
---
@ You
me: Your name and address, as on the return | Oliver Brandt\n77 Harbor Street\nDuluth, MN 55802 | lines
signer: Who signs | Oliver Brandt
date: Date | 2027-10-18 | date
last4: Last four digits of your Social Security or tax number | 2286
phone: Daytime phone | (555) 010-0115
@ The notice
to: The address on the notice | Internal Revenue Service\nUse the address at the top of your notice | lines
notice: Notice number, and its date | CP14, September 27, 2027
form: The tax form | Form 1040
year: Tax year | 2026
what? Which penalty? | *file: Filing late | pay: Paying late | both: Both
amount: Amount of the penalty | 412 | money
@ Why it should come off
why? What are you relying on? | *clean: A clean record | cause: A good reason | both: Both
cause: What happened, with dates | On April 2, 2027, I was taken to Saint Luke's Hospital with a ruptured appendix. I was there until April 11, and couldn't work until May 10. | long
fixed: What you did as soon as you could | I filed on May 24 and paid the tax in full on the same day. | long
proof: What you're enclosing | The notice\nThe hospital's admission and discharge papers\nProof of the payment of May 24 | lines
paid? Have you already paid the penalty? | *no: No | yes: Yes
---
{me}
{date}
**By certified mail**
{to}
**Request to remove a penalty** // {form}, tax year {year} // Notice {notice} // Taxpayer number ending in {last4}
To whom it may concern:
Please remove the {what=file:late-filing penalty}{what=pay:late-payment penalty}{what=both:late-filing and late-payment penalties} of **{amount}** on this notice.
[why=clean,both] ### I have a clean record
[why=clean,both] I filed every return that I had to and paid on time for the three years before {year}, and had no penalties in those years. Please give me the relief that you offer for that.
[why=clean,both] > Check your own account at IRS.gov first. A small penalty two years ago, even one that you've forgotten, rules this out.
[why=cause,both] ### I had a good reason
[why=cause,both] {cause}
[why=cause,both] I took ordinary care, and still couldn't {what=file:file}{what=pay:pay}{what=both:file or pay} on time.
[why=cause,both] > Match the dates. The IRS looks for a reason that covers the due date, and for a quick fix once it was over.
### What I did next
{fixed}
[paid=yes] I've already paid the penalty, so please refund it. Form 843 is enclosed.
Please tell me in writing what you decide. If you say no, please tell me how to appeal. You can call me on weekdays at {phone}.
I declare under penalty of perjury that what I've written here is true, correct and complete, to the best of my knowledge.
Sincerely,
+sign me | {signer}
### Enclosed
- {proof}
`;
