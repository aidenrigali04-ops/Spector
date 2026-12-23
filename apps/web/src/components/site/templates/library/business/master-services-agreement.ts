export default String.raw`
slug: master-services-agreement
title: *Master* services agreement
name: Master services agreement
also: MSA, services agreement, professional services agreement, framework agreement, agency agreement
use: The standing terms between a business and its client, so each new job needs only a short page of its own.
kind: contract
area: business
when: You expect to do more than one job for the same client and don't want to argue about terms each time.
when: You're a studio, agency, consultancy or IT firm that works in projects.
not: It's one job for one price, done by one person. Use the [independent-contractor-agreement].
not: You sell software people log in to. Use the [saas-agreement].
sign: Someone with authority signs for each side. Each project then needs a signed [statement-of-work].
state: California, New York, Illinois | and some cities have freelance laws that ask for a written contract and payment within 30 days when the provider is one person.
law: Work made for hire, and what falls outside it | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
law: Copyright moves only in a signed writing | 17 U.S.C. § 204(a) | https://www.law.cornell.edu/uscode/text/17/204
q: What's the difference between an MSA and a statement of work? | The MSA holds what stays the same: payment terms, ownership, liability. The statement of work holds what changes: the job, the price, the dates.
q: Who owns the work? | Under this agreement the client does, once it has paid. The provider keeps its own tools and know-how and lets the client use them.
with: statement-of-work, change-order, mutual-nda
---
@ The two sides
provider: Provider | Copperline Studio, LLC
provider_address: Provider's address | 27 Foundry Street, Providence, RI 02903 | long
client: Client | Marsh & Wren Outfitters, Inc.
client_address: Client's address | 900 Congress Street, Portland, ME 04102 | long
date: Start date | 2027-02-01 | date
@ Money
days: Days to pay an invoice | 30 | number
late: Interest on late payments, percent a month | 1 | number
@ The work
fix: Days to fix work that isn't right | 30 | number
owns? Who owns what's made | *client: The client, once it has paid | provider: The provider; the client gets a license
@ Limits
cap: The most either side can owe | what the Client paid the Provider in the 12 months before the claim arose | long
notice: Days' notice to end the agreement | 30 | number
insured: Liability insurance the provider carries | 1000000 | money
---
# Master services agreement
This agreement starts on {date}. It is between **{provider}** of {provider_address} (the **"Provider"**) and **{client}** of {client_address} (the **"Client"**).
## How this works {#how}
a) The Provider will do the work described in each statement of work the parties sign (an **"SOW"**). Each SOW says what will be made or done, by when, and for how much.
b) This agreement applies to every SOW. If the two differ, this agreement wins, unless the SOW names the section it's changing.
c) Neither party has to sign any particular SOW.
> A good master agreement is boring. The interesting parts belong in the SOW, where the people doing the work will read them.
## The Provider's work {#work}
a) The Provider will do the work with the skill and care of good professionals in its field, and will follow the law.
b) It may use subcontractors, and answers for what they do.
c) The Client will give the Provider what it needs on time: information, access, feedback and decisions. If it's late, the dates move by as much.
## Changes {#changes}
A change to what's in an SOW counts only when both parties have agreed in writing on what changes, the price and the new dates. Until then, the Provider goes on with the original.
> The clause that saves the most money. Every "quick extra" goes through it.
## Paying {#paying}
a) The Client will pay each correct invoice within {days} days after it arrives.
b) If it disputes part of an invoice, it will say why within 10 days and pay the rest on time.
c) Late payments earn interest at {late}% a month, or the most the law allows if that's less. If a payment is more than 15 days late, the Provider may stop work after 5 days' notice.
d) The Client will repay travel and other expenses it approved in writing beforehand, at cost.
e) Prices don't include sales tax, which the Client pays where it applies.
## Checking the work {#acceptance}
The Client has 10 business days to check what's delivered. If something doesn't match the SOW, it will say what, and the Provider will put it right promptly at no charge. Work the Client uses, or says nothing about in that time, is accepted.
## Who owns the work {#ownership}
[owns=client] a) When the Client has paid for a piece of work, the Provider assigns to the Client all rights in what it made for that SOW, everywhere and for good. Until then, the Client may use it only to review it.
[owns=provider] a) The Provider keeps the rights in what it makes. When the Client has paid, it may use, copy and adapt the work for its own business, everywhere and for good, but may not resell it.
b) The Provider keeps what it had before or makes for general use, such as tools, templates, code libraries and know-how. If any of it is in the work, the Client may use it, as part of the work, for good and free of charge.
c) The Provider will list any fonts, images, software or other things owned by someone else, and their license terms, before using them.
d) What the Client provides stays the Client's.
e) The Provider may show the finished, public work in its portfolio, unless the Client asks it not to.
> {owns=client:Tying ownership to payment is the freelancer's best protection. The work isn't theirs until it's paid for.}{owns=provider:Clients often expect to own what they pay for. If they only need to use it, a license costs them less.}
+confidential
## Promises about the work {#warranty}
a) Each party promises that it can sign this agreement and do what it says.
b) The Provider promises that its work won't copy anyone else's or infringe their rights, and that it will match its SOW for {fix} days after delivery. If it doesn't, the Provider will fix it at no charge or, if it can't, refund what was paid for that part.
c) Apart from that, the Provider doesn't promise any particular result, such as sales or rankings.
+indemnity
+liability
## Insurance {#insurance}
The Provider will carry general liability insurance of at least {insured} for each claim, and workers' compensation insurance where the law asks for it, and will show proof if asked.
## Independent contractor {#independent}
The Provider is an independent contractor. It decides how and where its people work, pays them, and pays its own taxes. Neither party can sign or make promises for the other.
## Ending it {#ending}
a) Either party may end this agreement, or any SOW, with {notice} days' written notice.
b) Either may end it at once if the other breaks it badly and doesn't fix that within 15 days of written notice, or can't pay its debts.
c) When it ends, the Client pays for work done and expenses approved up to that day, and the Provider hands over what's been paid for.
d) Sections that by their nature go on, such as {#ownership}, {#confidential}, {#indemnity} and {#liability}, do.
+force
+disputes Rhode Island | the state and federal courts in Providence County, Rhode Island
+general
+sign provider | {provider} | by
+sign client | {client} | by
`;
