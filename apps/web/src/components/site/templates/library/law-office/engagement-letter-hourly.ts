export default String.raw`
slug: engagement-letter-hourly
title: Engagement agreement, *by the hour*
name: Hourly engagement agreement
also: engagement letter, retainer agreement, attorney client agreement, hourly fee agreement, legal services agreement, fee agreement
use: Says who the client is, what you will and won't do, what it costs, and how the work ends.
kind: contract
area: business
when: You're taking on a client and billing for your time.
not: You'll handle only part of the matter. Use the [limited-scope-agreement].
not: The fee is a set price, or a share of what's won. Use the [flat-fee-agreement] or the [contingency-fee-agreement].
sign: You and the client, before you start. Give the client a signed copy.
state: California | needs a written, signed agreement if the total could be over $1,000, and the client gets a copy the same day.
state: New York | needs a letter of engagement for fees of $3,000 or more, and has a longer list of its own for divorce.
state: Every state | says that money paid in advance is the client's until you earn it, so it goes into your trust account.
law: What to tell a client about fees | Minn. R. Prof. Conduct 1.5 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.5/
law: Money paid in advance | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
law: California's written agreement | Cal. Bus. & Prof. Code § 6148 | https://california.public.law/codes/business_and_professions_code_section_6148
law: New York's letter of engagement | 22 N.Y.C.R.R. § 1215.1 | https://www.law.cornell.edu/regulations/new-york/22-NYCRR-1215.1
q: Which paragraph prevents the most trouble? | The one that says what you won't do. Most complaints start with a client who thought that something was included: the appeal, the tax advice, the lease.
q: Should I give an estimate? | Yes, for the first stage. Clients forgive a high number they heard early. They don't forgive a surprise.
q: Can I call the advance "nonrefundable"? | Hardly ever. Most states treat the word as misleading at best.
with: client-intake-form, ai-use-consent, retainer-replenishment-letter, conflict-waiver, disengagement-letter
---
@ The firm
firm: Firm | Alder and Wren Law, PLLC
firm_address: Firm's address, phone and email | 415 Second Avenue North, Suite 310, Minneapolis, MN 55401, (555) 010-0114, office@alderwren.example | long
lawyer: Lawyer in charge | Miriam Alder
@ The client
client: Client | Prairie Clay Studio, LLC
client_address: Client's address, phone and email | 2920 Garfield Avenue, Minneapolis, MN 55408, (555) 010-0115, hello@prairieclay.example | long
speaks: Who can give you instructions | Ingrid Halvorsen
notclient: Who isn't a client | Ingrid Halvorsen personally, and the studio's other owners | long
date: Date | 2027-02-01 | date
@ The work
work: What you'll do | negotiate the lease for the new studio at 88 Harrison Street, and advise on opening there | long
wont: What you won't do | Tax advice\nA lawsuit, or an appeal\nThe studio's website and trademarks | lines
@ What it costs
rates: Hourly rates | Miriam Alder, partner: $385\nJonah Reyes, associate: $260\nParalegals: $140 | lines
guess: Estimate for the first stage | between $4,500 and $7,000 for the lease
advance: Advance payment | 3000 | money
floor? If the advance runs low | *top: The client tops it up | no: It isn't topped up
min: Lowest balance before topping up | 1000 | money
costs: Costs over this amount need a yes first | 250 | money
due: Days to pay a bill | 30 | number
late? Interest on late bills | *no: None | yes: 1 percent a month, if the law allows it
@ How you'll work
ai? AI tools | *form: Yes, with a separate consent form | none: Not with client information
keep: Years you keep the file after it closes | 7 | number
law_state: State whose law applies | Minnesota
courts: Courts that would hear a case | the state courts in Hennepin County, Minnesota
---
# Engagement agreement
On {date}, **{client}** (the **"Client"**, or **"you"**), of {client_address}, hires **{firm}** (the **"Firm"**, or **"we"**), of {firm_address}, on the terms below. {lawyer} is in charge of your work.
## Who the client is {#client}
a) Our only client is {client}. We take instructions from {speaks}.
b) We don't represent {notclient}. Someone with an interest of their own in this should have their own lawyer.
> When the client is a company, name the people who aren't clients. The owner you talk to every day will think that they are one.
## What we'll do {#work}
a) We will {work}.
b) This doesn't include:
- {wont}
c) If you ask us for something else, we'll confirm it in writing first, with what it costs.
d) We'll do good, careful work and tell you honestly what we think. **We can't promise a result**, and nothing we say is a guarantee.
## What we need from you {#you}
a) Tell us the truth, quickly, including the bad parts. What you tell us is confidential.
b) Send us what we ask for, answer our messages, and tell us if your address or your plans change.
c) Keep every document and message about this. Don't delete anything.
d) Don't discuss our advice with others, or paste it into a public AI tool. That can cost you the protection it has.
## What it costs {#fees}
a) We charge for our time, in tenths of an hour, at these rates:
- {rates}
b) Our time includes calls, email, meetings, research, drafting, travel, and working things out among ourselves when that's needed.
c) We may raise our rates once a year, with 30 days' written notice.
d) **Estimate:** {guess}. An estimate isn't a cap. We'll tell you as soon as we think that we'll go past it.
e) You also pay costs at what they cost us, such as filing fees, experts, court reporters and couriers. We'll ask first about any cost over {costs}. We don't charge for ordinary copies, calls or research subscriptions.
## The advance {#advance}
a) You'll pay {advance} before we start. **It's still your money.** We keep it in our client trust account, and take fees from it only when we've earned them and sent you a bill.
[floor=top] b) When it falls below {min}, you'll bring it back to {advance} within 10 days of being asked.
[floor=no] b) When it's used up, you'll pay each bill as it comes.
c) What's left at the end comes back to you within 30 days.
> Say plainly that it's the client's money. It's true, it's the rule, and it calms people down.
## Bills {#bills}
a) We'll send a bill every month that shows who did what, on which day, for how long.
b) Bills are due in {due} days. {late=no:We don't charge interest.}{late=yes:After that, we charge interest at 1 percent a month, or less if the law sets a lower limit.}
c) If something on a bill looks wrong, tell us within 30 days. We'll talk about it, and we won't charge you for that talk.
d) If we can't agree about a fee, you may be able to use the bar's fee arbitration program. We'll tell you how.
## How we'll work together {#together}
a) We'll keep you informed, send you copies of what matters, and answer within one business day. The decisions about your goals, and about settling, are yours.
b) Email is convenient, and not perfectly private. Tell us if you'd rather use our client portal, and don't write to us from a work account that someone else can read.
c) {ai=form:We use AI tools for some of our work, with a lawyer checking what comes out. We won't put your confidential information into one unless you've signed our separate AI consent.}{ai=none:We don't put your confidential information into AI tools.}
> A line about AI buried in an engagement agreement isn't enough by itself. The American Bar Association's Formal Opinion 512 says that kind of consent has to be specific.
## Conflicts {#conflicts}
We've checked the names you gave us against our records. If you learn of someone else who's involved, tell us. If a conflict comes up, we'll tell you at once and explain your choices.
## Ending it {#end}
a) **You can end this at any time**, for any reason, in writing.
b) We can end it if you don't pay, don't cooperate or don't tell us the truth, if the rules of our profession require it, or for another good reason that those rules allow. We'll give you fair notice, and in court we may need the judge's permission.
c) Either way, you owe us for the work done until then, and we'll help you move to another lawyer.
d) Our work ends when we send you a closing letter. After that we don't watch your deadlines, or changes in the law, for you.
## Your file {#file}
Your file is yours. You can have it when you ask. We keep our copy for {keep} years after the work ends, and then destroy it without writing to you again. Get anything you want before then.
+disputes
## Before you sign {#sign}
Take your time, and ask us about anything that isn't clear. You're free to show this to another lawyer. This agreement starts when both of us have signed it and the advance has arrived.
+sign client | {client} | by
+sign firm | {firm} | by
`;
