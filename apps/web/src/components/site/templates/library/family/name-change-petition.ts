export default String.raw`
slug: name-change-petition
title: Petition to change your *name*
name: Name change petition
also: adult name change petition, legal name change form, petition for change of name, name change after divorce, gender affirming name change
use: Asks a court to change an adult's legal name, with the facts most judges need to say yes.
kind: court
area: family
when: You want a new legal name and it isn't part of a marriage or a divorce happening now.
not: You're marrying or divorcing. The marriage certificate or the divorce order can usually change it for free.
not: It's for a child. The other parent has to be told, and most courts have a separate form.
sign: You sign under penalty of perjury. File it with the court in the county where you live, and pay the fee or ask to have it waived.
state: Florida, Texas, Colorado and others | ask for fingerprints and a criminal history check.
state: Some states | make you publish a notice in a newspaper. Many let you skip it if it would put you in danger.
state: Most courts | have their own form, and some take only that one. Use this to get your facts ready, or where the court has none.
law: How to change your name and who to tell afterwards | USA.gov, Name change | https://www.usa.gov/name-change
law: Signing under penalty of perjury without a notary, in federal matters | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
q: Can a judge say no? | Rarely. It happens when the change looks like a way to dodge debts or the police, or to pass for someone famous.
q: What do I do with the order? | Get several certified copies. Go to Social Security first, then the motor vehicle office, then your passport, bank, employer and doctor.
with: declaration, separation-agreement
---
@ The court
court: Court | District Court of Travis County, Texas
case_no: Case number, if you have one | ____________
matter: Name of the case | the name change of Christopher Dale Hanley, an adult
@ You
now: Your full legal name now | Christopher Dale Hanley
new: The full name you want | Christopher Dale Reyes
born: Date of birth | 1991-02-14 | date
place: Place of birth | El Paso, Texas
address: Address | 5512 Duval Street, Apartment 9, Austin, TX 78751 | long
county: County, and how long you've lived there | Travis County, for six years
@ Why
why: Why you want to change it | I was raised by my stepfather, Daniel Reyes, and have used his name since I was a child. | long
before: Other names you've used | Chris Reyes
@ What the court asks
crime? Have you been convicted of a crime? | *no: No | yes: Yes
crimes: Which, when and where | misdemeanor trespass, Williamson County, 2011
debt? Is there a bankruptcy or a lawsuit about money? | *no: No | yes: Yes
cases: Which, and where | Smith County Credit Union v. Hanley, Travis County, no. 27-1180
quiet? Do you need to keep this private for your safety? | *no: No | yes: Yes
---
+caption Petition to change the name of an adult
I, **{now}**, ask the court to change my name. I state these facts under penalty of perjury.
1) **Who I am.** I was born on {born} in {place}. I'm an adult.
2) **Where I live.** I live at {address}. I'm a resident of {county}.
> Some courts leave your address out of the public file if you ask. If you're in danger, ask before you file, not after.
3) **The change.** My name now is **{now}**. I want it to be **{new}**.
4) **Other names.** I have also used: {before}.
5) **Why.** {why}
6) **Not to mislead anyone.** I'm not asking for this to avoid debts, to hide from the police or anyone else, or to interfere with another person's rights.
7) **Criminal history.** {crime=no:I have never been convicted of a felony or a misdemeanor, and no charges are pending against me. I don't have to register as a sex offender.}{crime=yes:I have been convicted of: {crimes}. No other charges are pending against me. I don't have to register as a sex offender.}
8) **Debts and lawsuits.** {debt=no:I'm not in bankruptcy, and nobody has a lawsuit or an unpaid court judgment against me.}{debt=yes:There is a case about money involving me: {cases}. I've told the other side that I'm asking for this.}
[quiet=yes] 9) **Privacy.** Publishing a notice of this petition, or leaving it open to the public, would put my safety at risk. I ask the court to skip the notice and to seal the file. My reasons are in a separate statement.
> Tell the truth about old charges. A conviction rarely stops a name change, but leaving it out can.
### What I ask for
I ask the court to:
- set a hearing if one is needed
- order that my name be changed to **{new}**
- give me certified copies of the order
I declare under penalty of perjury that everything in this petition is true and correct.
Signed on ______________ at ____________________________.
+sign petitioner | {now}
`;
