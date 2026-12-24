export default String.raw`
slug: rent-receipt
title: *Rent* receipt
name: Rent receipt
also: receipt for rent payment, cash rent receipt, proof of rent payment, deposit receipt, landlord receipt
use: Proves that rent or a deposit was paid, when, how, and for which month.
kind: record
area: real-estate
when: Someone pays in cash, or asks for proof.
not: You want to show what was kept from a deposit. Use the [security-deposit-statement].
sign: Whoever took the money.
state: New York | makes a landlord give a receipt for rent paid in cash, and for any other payment if the tenant asks.
state: Washington and Maryland | want a receipt for cash too, and for any other payment if the tenant asks.
law: New York's rule | N.Y. Real Prop. Law § 235-e | https://newyork.public.law/laws/n.y._real_property_law_section_235-e
law: Maryland's rule | Md. Code, Real Prop. § 8-205 | https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=grp&section=8-205&enactments=false
law: Washington's rule | Wash. Rev. Code § 59.18.063 | https://app.leg.wa.gov/rcw/default.aspx?cite=59.18.063
q: Is a bank app enough proof? | Usually. A screenshot that shows the date, the amount and the name does the same job. A receipt matters most for cash.
q: What if they pay only part? | Say so on the receipt, with what's still owed. Before you take part of the rent after sending a notice, check your state's rule: it can cancel the notice.
with: late-rent-notice, residential-lease, security-deposit-statement
---
@ The payment
number: Receipt number | 27-04
date: Date paid | 2027-04-01 | date
tenant: Who paid | Colin Farrow
home: The home | 77 Beacon Street, Apartment 2, Somerville, MA 02143
sum: Amount paid | 2350 | money
how? How it was paid | *cash: Cash | check: Check | app: Bank transfer or app | order: Money order
ref: Check or reference number, if there is one | 1042
for? What it's for | *rent: Rent | deposit: The security deposit | other: Something else
month: Which month, or what it's for | April 2027
owed: Still owed after this | $0
@ Who took it
landlord: Who took the money | Miriam Adeyemi
contact: Their phone or email | rent@adeyemi.example
---
# Rent receipt
>> Receipt number {number}
On {date}, **{landlord}** ({contact}) received **{sum}** from **{tenant}**.
|| What | Details |
| For | {for=rent:Rent, }{for=deposit:The security deposit, }{for=other:}{month} |
| Home | {home} |
| Paid by | {how=cash:Cash}{how=check:Check}{how=app:Bank transfer or app}{how=order:Money order}{ref?:, number {ref}} |
| Still owed after this | {owed} |
[for=deposit] The Landlord holds this deposit for the Tenant and will return it when the Tenant leaves, less what the law and the lease allow.
> Make two. A photo of the signed one, sent by text, gives both sides a date and a copy.
+sign landlord | {landlord}
`;
