export default String.raw`
slug: certificate-of-trust
title: *Certificate* of trust
name: Certificate of trust
also: certification of trust, trust certification, abstract of trust, memorandum of trust, trustee certificate
use: Shows a bank or a title company that your trust is real and you may act for it, without handing over the trust.
kind: record
area: estate-planning
when: A bank, a broker or a title company asks for "the trust".
not: You haven't signed the trust yet. Start with the [living-trust].
sign: Every trustee who's serving now, in front of a notary.
state: Most states | have a law that lets people rely on a certificate like this. Many list what it must say; this covers the usual list.
state: California, Texas and others | let the trustee refuse to show the pages that say who gets what.
law: What one state's certificate has to say | Fla. Stat. § 736.1017 | https://m.flsenate.gov/Statutes/736.1017
q: What if the bank still wants the whole trust? | Ask which law or policy says so. In many states, someone who insists after getting a proper certificate can owe you your costs.
q: Which tax number goes on it? | While the person who made the trust is alive and can cancel it, usually their Social Security number. Give only the last four digits here.
with: living-trust, quitclaim-deed
---
@ The trust
trust: Name of the trust | The Raymond Okonkwo Living Trust
date: Date of the trust | 2027-04-12 | date
grantor: Who created it | Raymond Okonkwo
state: State whose law applies | Arizona
@ The trustee
trustee: Trustee now serving | Raymond Okonkwo
address: Trustee's address | 2210 East Calle Sol, Tucson, AZ 85719 | long
next: Who serves next | Grace Okonkwo, then Daniel Okonkwo
@ The facts a bank asks for
live? Can the trust still be canceled? | *yes: Yes | no: No
tax: Last four digits of the tax number | 6120
how: How the trustee holds property | Raymond Okonkwo, Trustee of The Raymond Okonkwo Living Trust, dated April 12, 2027 | long
use: What this certificate is for | opening a brokerage account at Saguaro Securities | long
signed: Date of this certificate | 2027-04-20 | date
---
# Certificate of trust
I'm a trustee of the trust below, and the law of {state} applies to it. I'm giving this certificate, instead of a copy of the trust, for {use}. I state that:
1) **The trust exists.** It's called **{trust}**, and was signed on {date}.
2) **Who created it.** {grantor}.
3) **Who's trustee now.** {trustee}, of {address}. If that person stops serving, next is {next}.
4) **What the trustee can do.** The trust gives the trustee power to buy, sell, mortgage, rent, invest and give away what it holds, to borrow, to open and close accounts, and to sign what's needed for any of that. Nobody has to check how the trustee uses the money.
5) **Can it be canceled?** {live=yes:Yes. {grantor} can change or cancel the trust.}{live=no:No. Nobody can cancel it.}
6) **Who has to sign.** {trustee} can sign alone. If two trustees are serving, both sign unless they've said otherwise in writing.
7) **Tax number.** The one ending in {tax}.
8) **How title is held.** "{how}"
9) **It's still in force.** The trust hasn't been canceled or changed in any way that would make this certificate wrong.
> Write item 8 letter for letter as it is on the deed or the account. A missing date sends the paper back.
The trust's instructions about who gets what are private, and I'm not required to show them. Anyone who relies on this certificate in good faith is protected, even if something in it turns out to be wrong.
Signed on {signed}.
+sign trustee | {trustee}
+oath {trustee}
`;
