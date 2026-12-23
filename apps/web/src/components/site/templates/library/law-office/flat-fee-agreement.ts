export default String.raw`
slug: flat-fee-agreement
title: *Flat fee* agreement
name: Flat fee agreement
also: fixed fee agreement, flat fee engagement letter, fixed price legal services, milestone fee agreement
use: One price for one piece of legal work: what's in it, what isn't, and when you've earned each part.
kind: contract
area: business
when: You know the work well enough to price it: a will, a closing, an uncontested divorce, a trademark filing.
not: Nobody can say how long it'll take. Use the [engagement-letter-hourly].
sign: You and the client, before you start.
state: Most states | make you keep an advance fee in trust until you've earned it, flat fees included, unless a rule lets you agree otherwise in writing.
state: Minnesota, Colorado, Washington, Arizona and others | have wording of their own for a flat fee that skips the trust account. Look yours up before you do that.
state: California | needs a written agreement if the total could be over $1,000.
law: One state's rule on flat fees, with the notice it asks for | Minn. R. Prof. Conduct 1.5(b) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.5/
law: Refunding what isn't earned | Minn. R. Prof. Conduct 1.16(d) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
law: California's written agreement | Cal. Bus. & Prof. Code § 6148 | https://california.public.law/codes/business_and_professions_code_section_6148
q: Why split the fee into stages? | It settles what you've earned if the client leaves halfway. Without stages, you're arguing about hours that you never wrote down.
q: What if it turns out to be twice the work? | That's your risk, unless something happens that the agreement lists as extra. Write that list with care.
with: engagement-letter-hourly, client-intake-form, limited-scope-agreement, closing-letter
---
@ The firm and the client
firm: Firm | Lindqvist Law Office
lawyer: Lawyer in charge | Astrid Lindqvist
client: Client | Rosa and Emmett Tolliver
date: Date | 2027-03-22 | date
@ The work
work: What the client gets | A will for each of you\nA trust for your children, inside the wills\nA durable power of attorney for each of you\nA health care directive for each of you\nOne signing meeting, with witnesses and a notary | lines
extra: What costs extra | A living trust, or deeds\nMore than two rounds of changes\nBusiness succession or estate tax planning | lines
@ The price
fee: Flat fee | 1800 | money
s1: First stage, and its part of the fee | first meeting and written plan: $600
s2: Second stage, and its part of the fee | drafts sent to you: $800
s3: Last stage, and its part of the fee | signing meeting: $400
when? When it's paid | *all: All of it at the start | stage: At the end of each stage
rate: Hourly rate for extra work | 290 | money
costs? Costs, such as filing fees | *in: Included | plus: Extra, at cost
@ Time
done: Expected finish | within six weeks of your first meeting
keep: Years you keep the file after it closes | 7 | number
law_state: State whose law applies | Wisconsin
courts: Courts that would hear a case | the state courts in Dane County, Wisconsin
---
# Flat fee agreement
**{client}** (the **"Client"**, or **"you"**) hires **{firm}** (the **"Firm"**, or **"we"**) for one piece of work, at one price, on {date}. {lawyer} is in charge of it.
## What you get {#work}
a) For the fee, we will do this:
- {work}
b) Calls, emails and meetings about it are included. **You'll never pay us for asking a question about this work.**
c) We expect to finish {done}, if you send us what we need.
> This is the sentence that sells flat fees. Clients stop calling when a clock is running, and then things go wrong.
## What costs extra {#extra}
These aren't included. We'll do them only after you've said yes in writing, at a new flat fee or at {rate} an hour:
- {extra}
## The price {#fee}
a) The fee is **{fee}**, however long it takes us. {costs=in:It includes costs such as filing fees and postage.}{costs=plus:You also pay costs such as filing fees, at what they cost us.}
b) We earn it in stages:
|| Stage | We've earned it when that's done
| 1 | {s1}
| 2 | {s2}
| 3 | {s3}
[when=all] c) You pay it all at the start. **We keep it in our client trust account, and move each part to ourselves only when we've finished that stage.**
[when=stage] c) You pay for each stage when it's done.
> Some states let you put a flat fee straight into your own account if the client signs a specific notice. If yours does, copy that notice word for word. This version is safe everywhere.
## If it ends early {#end}
a) You can end this at any time. We can, if you don't pay, don't cooperate, or if the rules of our profession allow or require it, with fair notice.
b) You owe us for each stage we've finished, and a fair part of the one we're in. **We return the rest within 14 days.**
c) You'll get your file, and we'll help you move to another lawyer.
## What we need from you {#you}
Tell us the truth, send us what we ask for within a week, and read each draft before you say yes to it. If we don't hear from you for 60 days, we may close the file and return what we haven't earned.
## The rest {#rest}
a) We've checked for conflicts of interest and found none. If one comes up, we'll tell you at once.
b) We can't promise a result. We do promise careful work.
c) Your file is yours. We keep our copy for {keep} years, and then destroy it.
+law
+sign client | {client}
+sign firm | {firm} | by
`;
