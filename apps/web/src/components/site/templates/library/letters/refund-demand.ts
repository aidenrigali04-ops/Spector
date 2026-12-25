export default String.raw`
slug: refund-demand
title: Ask for your *money back*
name: Refund demand letter
also: refund request letter, demand letter for refund, defective product letter, item never arrived letter, letter to company for refund, complaint letter to company, consumer complaint letter, airline refund letter, flight cancellation refund letter, hotel refund letter
use: Asks a seller for a refund, with what went wrong, the rule behind it, a date, and what you'll do next.
kind: letter
area: litigation
when: Something never came, broke, or wasn't what they promised, and customer service has stopped answering.
not: You paid by credit card in the last two months. Send the [billing-error-letter] first, because the bank can take the money back for you. For a contractor, use the [contractor-demand].
sign: Whoever paid. Send it to the company's head office, not only to the store.
state: Most states | have a consumer law that can give you two or three times your loss, and your lawyer's fees, if the seller misled you.
state: Some states | such as Massachusetts want a letter like this, and 30 days for an answer, before you can sue under that law.
law: Ordered online, by phone or by mail: it has to ship on time | 16 C.F.R. § 435.2 | https://www.law.cornell.edu/cfr/text/16/435.2
law: How fast an airline has to refund you | 14 C.F.R. § 260.2 | https://www.law.cornell.edu/cfr/text/14/260.2
law: Goods that don't match the deal can be rejected | UCC § 2-601 | https://www.law.cornell.edu/ucc/2/2-601
law: Written warranties | 15 U.S.C. § 2304 | https://www.law.cornell.edu/uscode/text/15/2304
law: Your state's consumer office, which can lean on them for free | USA.gov | https://www.usa.gov/state-consumer
law: Where to report a fraud | Federal Trade Commission | https://reportfraud.ftc.gov/
q: The sign says "no refunds." Does that settle it? | No. That covers a change of mind. It doesn't cover something broken, or something that isn't what they sold you.
q: They'll only give store credit. Do I have to take it? | Not if the goods were faulty or never came. If you just changed your mind, their policy usually decides.
q: The company is in another country. What can I do? | Go through your card or payment service. A letter alone rarely reaches a shop that doesn't want to be found.
q: An airline canceled my flight. Does this work? | Yes, and you have a strong case. If they cancel or badly delay a flight and you don't take another one, federal rules give you your money back: within seven business days if you paid by credit card, and 20 days if not.
with: billing-error-letter, small-claims-statement, cancel-membership, contractor-demand
---
@ You
me: Your name and address | Ingrid Solberg\n1330 Pine Street\nBoulder, CO 80302 | lines
signer: Who signs | Ingrid Solberg
date: Date | 2027-10-11 | date
@ The seller
to: Name and address | Alder and Finch Furniture Company\nCustomer Relations\n2 Commerce Way\nHigh Point, NC 27260 | lines
@ What you bought
what: What it was | a solid walnut dining table
order: Order number, and the date you paid | order 88213, August 9, 2027
paid: What you paid | 1899 | money
how: How you paid | by debit card
@ What went wrong
why? Which is closest? | *late: It never came | broke: It broke or doesn't work | wrong: It isn't what they promised | service: A service that wasn't done
late_said: When they said that it would arrive | by September 10, 2027
broke: What happened to it | The top split along its whole length on the second day. | long
wrong: How it's different | The page says "solid walnut." It's particle board with a printed film, as the photos show. | long
service: What was promised, and what was done | You promised to assemble it on September 14. Nobody came, and nobody has called since. | long
tried: How you've already asked | I called on September 13 and 20, and emailed on September 27. The last answer was "please be patient." | long
have? Do you have the goods? | *no: No | yes: Yes
@ What you want
want: Amount to return | 1899 | money
by: Pay by | 2027-10-25 | date
---
{me}
{date}
**By certified mail and email**
{to}
**Please refund {want}: {order}**
To whom it may concern:
I bought {what} from you and paid **{paid}** {how}.
### What went wrong
[why=late] It hasn't come. You told me to expect it {late_said}. Under the federal Mail, Internet, or Telephone Order Rule, a seller who can't ship on time has to offer the buyer a choice between waiting and a prompt refund (16 C.F.R. § 435.2). **I choose the refund.**
[why=broke] {broke} Goods have to be fit for ordinary use, whatever the small print says about your own warranty.
[why=wrong] {wrong} I bought it because of that promise. I'm rejecting it, because it doesn't match what you sold me.
[why=service] {service} I paid for something that you haven't done.
{tried}
> Quote their page or their email word for word, and enclose it. A promise on paper is worth ten on the phone.
### What I'm asking
Please return **{want}** the way that I paid, by **{by}**.
[have=yes] The goods are here and ready. Please send a prepaid label, or tell me when you'll pick them up. I'm keeping them safe until then.
If I haven't had the money by then, I'll go to small claims court. I'll also report this to the state attorney general and the Federal Trade Commission. I'd ask the court for whatever our consumer law adds, not only the price.
I'd be glad not to need any of that.
Sincerely,
+sign me | {signer}
Enclosed: copies of the receipt, the photos and our messages
`;
