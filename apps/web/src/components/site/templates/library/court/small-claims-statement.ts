export default String.raw`
slug: small-claims-statement
title: *Small claims* statement
name: Small claims statement
also: small claims court form, statement of claim, small claims complaint, sue without a lawyer, small claims letter to judge
use: Tells a small claims judge, on one page, what happened, what you're owed, and how you can prove it.
kind: court
area: litigation
when: Someone owes you money and it's under your state's limit.
not: You haven't asked them to pay yet. Send a [demand-for-payment] first. Many courts want to see it.
not: You want an order to do something, such as move a fence. Most small claims courts only award money.
sign: You. File it where the person lives or does business, or where it happened.
state: The limit | runs from a few thousand dollars to more than $20,000, depending on the state.
state: California | $12,500 for a person, less for a business. Lawyers can't speak for you there.
state: Your court | will have its own form. Put these words on it, and bring this page with you.
law: Which federal papers a person in the military must get first | 50 U.S.C. § 3931 | https://www.law.cornell.edu/uscode/text/50/3931
law: One state's guide, step by step | California Courts, Small claims | https://selfhelp.courts.ca.gov/small-claims-california
q: What wins these cases? | Paper. A judge has about ten minutes for you. A contract, a photo with a date and a text message do more than any speech.
q: What if I win and they don't pay? | The court doesn't collect for you. You can usually take part of their wages or bank account with one more form, so note where they work and bank.
with: demand-for-payment, deposit-demand, declaration
---
@ The case
court: Court | Small Claims Court, Multnomah County, Oregon
case_no: Case number | ____________ | text | The clerk fills this in
plaintiff: You | Tomas Lindgren
defendant: Who owes you | Bright Path Movers, LLC
@ How to reach everyone
me_at: Your address, phone and email | 3311 SE Taylor Street, Portland, OR 97214, (555) 010-0154, tomas@mail.example | long
them_at: Their address, and who can accept papers for them | 980 NE Lombard Street, Portland, OR 97211. Registered agent: Gail Nunez. | long
@ What happened
story: What happened, in order | On May 8, 2027, I hired Bright Path to move my piano. We agreed on $400 in writing.\nTheir crew dropped it on the front steps. My neighbor filmed it.\nA repair shop says it will cost $3,150 to fix.\nI wrote to them twice. They offered me $100. | lines
@ The money
items: What you're owed, with amounts | Repair of the piano: $3,150\nThe moving fee, paid in full: $400\nFiling fee and service: $98 | lines
total: Total | 3648 | money
asked: When and how you asked them to pay | by email on May 20 and by certified letter on June 3, 2027 | long
@ Your proof
proof: What you're bringing | The signed estimate\nMy neighbor's video\nThe repair shop's written quote\nBoth letters, and the mail receipt | lines
who: Witnesses | my neighbor, Anne Okafor, who saw it and will be there
---
+caption Statement of claim
**I'm asking for {total}.**
### Who
|| | Name and address
| Me | {plaintiff}, {me_at}
| Them | {defendant}, {them_at}
> Sue the right name. Look a business up on the state's website: a judgment against "Bright Path" may be worthless if the company is Bright Path Movers, LLC.
### What happened
- {story}
### What I'm owed
- {items}
**Total: {total}**
> Judges like arithmetic they can check. Bring a paper for each line.
### What I did to settle it
I asked them to pay {asked}. They haven't.
### My proof
- {proof}
{who?:**Witnesses:** {who}.}
> Bring three copies of everything: one for the judge, one for the other side, one for you. Print the text messages with their dates.
### My signature
Everything on this page is true. As far as I know, the person I'm suing isn't on active military duty.
Date: ______________
+sign plaintiff | {plaintiff}
`;
