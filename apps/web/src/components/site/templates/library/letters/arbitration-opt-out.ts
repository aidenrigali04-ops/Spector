export default String.raw`
slug: arbitration-opt-out
title: Opt out of *arbitration*
name: Arbitration opt-out letter
also: reject arbitration agreement letter, opt out of arbitration clause, credit card arbitration opt out, app terms opt out, class action waiver opt out
use: Keeps your right to go to court when a company's small print sends every dispute to a private judge.
kind: letter
area: litigation
when: You've just opened an account, bought a phone or accepted new terms, and the small print has an opt-out.
not: The deadline has passed. Then you may still be able to use small claims court, which most of these clauses allow.
sign: The account holder. If two people are on the account, both.
state: The deadline | is in the contract: often 30 days from the day you signed up, sometimes 60. It runs again if they change the terms.
state: The way to send it | is in the contract too. If it says mail, an email may not count.
law: Why these clauses hold up in court | 9 U.S.C. § 2 | https://www.law.cornell.edu/uscode/text/9/2
law: Claims of sexual harassment or assault can go to court anyway | 9 U.S.C. § 402 | https://www.law.cornell.edu/uscode/text/9/402
q: What do I lose if I do nothing? | A judge, a jury, most appeals, and usually the right to join a class action.
q: Can they close my account for opting out? | Most of these clauses say that opting out won't change anything else. Read that line, and keep a copy of the page.
q: Where do I find it? | Search the terms for "arbitration" and then for "opt out" or "reject." It's usually near the end of that section.
with: cancel-membership, billing-error-letter, refund-demand, lemon-law-letter
---
@ You
me: Your name and address, as on the account | Kwame Asante\n70 Linden Street, Apartment 12\nBrooklyn, NY 11221 | lines
signer: Who signs | Kwame Asante
date: Date | 2027-04-12 | date
@ The company
to: The address in the opt-out section | Meridian Card Services\nArbitration Opt-Out\nP.O. Box 30088\nSalt Lake City, UT 84130 | lines
what: What the account is | my credit card account ending in 5512
opened: Day you opened it, or accepted the terms | 2027-03-29 | date
mail: Email on the account | kwame.asante@mail.example
@ The clause
clause: Where the opt-out is, in their words | the section called "Your right to reject arbitration," on page 9 of the cardholder agreement | long
limit: Days they give you | 45 | number
two? Is someone else on the account? | *no: No | yes: Yes
other: Their name | Ama Asante
---
{me}
{date}
**By certified mail**
{to}
**I'm opting out of arbitration**
To whom it may concern:
**I don't agree to arbitration, and I don't agree to give up my right to a jury or to join a class action.** This is my notice under {clause}.
It's for {what}. I opened it on {opened}, and you allow {limit} days. The email on the account is {mail}.
[two=yes] {other} is also on the account, and signs this letter to opt out as well.
This letter covers every arbitration clause in our agreement and in anything that goes with it. It doesn't change any other part of the agreement.
> Some companies want an account number, some a date of birth. Send exactly what the clause lists. A missing item can cost you the opt-out.
Please confirm in writing that you've received this, and note it on the account. If you change the terms later, I don't agree to arbitration then either, and I'll tell you again if you say that I have to.
Sincerely,
+sign me | {signer}
[two=yes] +sign other | {other}
> Photograph the letter and the envelope with its stamp. Years from now, the only question will be whether you sent it in time.
`;
