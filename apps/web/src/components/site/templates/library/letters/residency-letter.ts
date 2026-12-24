export default String.raw`
slug: residency-letter
title: Proof of *residency* letter
name: Proof of residency letter
also: letter of residency, proof of address letter, landlord letter proof of residence, affidavit of residence, letter stating someone lives with me, residency letter for school, proof of residency for DMV
use: Says that someone lives at an address, from the landlord or the relative they live with.
kind: letter
area: real-estate
when: A school, a motor vehicle office, a bank or a benefits office wants proof of an address, and there's no bill in that person's name.
not: You're proving that you're married, for immigration. Use the [relationship-affidavit].
sign: Whoever owns or rents the home. Some offices want it signed before a notary.
state: Schools | many have their own form, and ask for two bills from the person whose home it is.
state: Families without a home | a child can start school right away with no proof at all.
law: Children without a fixed home can enroll at once | 42 U.S.C. § 11432 | https://www.law.cornell.edu/uscode/text/42/11432
law: What works as proof of address for a REAL ID | 6 C.F.R. § 37.11 | https://www.law.cornell.edu/cfr/text/6/37.11
q: Can I say my nephew lives here so he can go to a better school? | No. In some states that's a crime, and families have been sent the bill for the school year.
q: Will this make them my tenant? | The letter won't. But someone who lives with you for weeks often gets a tenant's rights, paying or not.
with: residential-lease, sublease-agreement, authorization-letter, affidavit
---
@ You
me: Your name | Consuelo Rivas
me_at: Your phone and email | (555) 010-0107, consuelo.rivas@mail.example
who? You're the person's | *family: Relative or friend, and they live with me | landlord: Landlord
tie: How you're related, or know each other | aunt
date: Date | 2027-08-09 | date
@ The person
person: Their full name | Mateo Rivas Luna
born? Include their date of birth? | *no: No | yes: Yes
birth: Date of birth | 2011-03-30 | date
@ The home
home: Address | 5512 Alameda Avenue, Apartment 9, El Paso, TX 79905
since: They've lived there since | 2027-07-15 | date
others: Other people living there | me and my two children
@ The letter
to: Who asked for it | Registrar, Franklin Heights Middle School
proof: What you're attaching | my lease, and an electric bill dated July 28, 2027 | long
notary? Does it need a notary? | *no: No | yes: Yes
---
{me}
{home}
{me_at}
{date}
{to}
**Proof of residency for {person}**
To whom it may concern:
**{person}{born=yes:, born {birth},} lives at {home}**, and has since {since}.
[who=family] I'm {person}'s {tie}. This is my home, and {person} lives here with me and sleeps here every night. Also living here: {others}. The bills are in my name, which is why {person} has none to show you.
[who=landlord] I own or manage this home and rent it to {person}. Also living there: {others}.
> Write only what you know. If they stay with you four nights a week, say four nights a week.
I'm attaching {proof}.
I'll tell you if this changes. Please call me if you have a question.
[notary=no] I declare under penalty of perjury that this is true.
[notary=no] Sincerely,
[notary=no] +sign me | {me}
[notary=yes] I swear that this is true.
[notary=yes] +sign me | {me}
[notary=yes] +oath {me}
> Black out account numbers on the bills. They need the name, the address and the date, and nothing else.
`;
