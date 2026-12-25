export default String.raw`
slug: known-donor-agreement
title: *Known donor* agreement
name: Known sperm donor agreement
also: sperm donor contract, known sperm donor agreement, donor insemination agreement, co-parenting donor agreement
use: Someone you know helps you have a child, and everyone writes down who will and won't be a parent.
kind: contract
area: family
when: A friend or relative will donate sperm to you, with a clinic or at home.
not: Someone will carry the child for you. Surrogacy needs a lawyer in the right state from the start.
not: The donor will be a parent too. You need a parenting agreement and a lawyer.
sign: The donor and everyone who'll be a parent, each with their own lawyer, **before** the first try.
state: Kansas | in 2014 a judge named a donor the legal father because no doctor was involved, whatever the contract said. It took him two more years in court to be let off support.
state: California, Washington, Colorado, Connecticut, Rhode Island, Maine, Vermont and others | have newer laws that respect a clear written agreement, clinic or not.
state: Some states | give a donor no rights only if a doctor or a clinic did the procedure. Ask before you choose how.
law: States must recognize a parent's court order from another state | 28 U.S.C. § 1738A | https://www.law.cornell.edu/uscode/text/28/1738A
law: How donors are screened when a clinic is involved | 21 C.F.R. § 1271.75 | https://www.law.cornell.edu/cfr/text/21/1271.75
q: Does this agreement decide who the parents are? | Not by itself. A judge can look past it. It proves what everyone meant, and in many states that matters a lot. A court order after the birth settles it.
q: Clinic or home? | A clinic costs more, and gives you testing, a record, and in many states the protection of the law. At home, the law is much less certain.
q: Should the other parent adopt? | If you're not both the genetic parents, yes, or get a court judgment, even if you're married and both on the birth certificate. A birth certificate isn't a court order.
with: parenting-plan, last-will
---
@ The people
parent: Parent who'll carry the child | Dana Kowalski
other: The other parent, if there is one | Simone Achebe
donor: Donor | Patrick Nilsen
date: Date | 2027-03-02 | date
state: State where the child will live | Washington
@ How
how? How it's done | *clinic: At a clinic | home: At home
clinic: Clinic | Cascade Fertility Clinic, Seattle
tries: Most tries | 6 | number
until: This ends if there's no pregnancy by | 2028-03-02 | date
@ After the birth
contact? Contact between the donor and the child | none: None planned | *some: Like a family friend
when: What that looks like | a few visits a year, at the parents' invitation, and birthday cards | long
tell: What the child will be told | the truth, early, in words that fit the child's age | long
more: Can the donor donate to others? | yes, and he'll tell the parents how many children are born | long
@ Lawyers
law1: Parents' lawyer | Ingrid Solano, Seattle
law2: Donor's lawyer | Marcus Webb, Tacoma
---
# Known donor agreement
This agreement is made on {date} between **{parent}**{other?: and **{other}**} (the **"Parents"**, whether one or two) and **{donor}** (the **"Donor"**). The Donor is giving sperm so that the Parents can have a child (the **"Child"**).
## What everyone means {#intent}
**The Parents are, and will be, the Child's only parents. The Donor isn't and doesn't want to be a parent, legally or in daily life.** Everyone signs this before the first try, and nobody is pregnant from the Donor today.
> This paragraph does the most work if a judge ever reads the agreement. Keep it at the front and in bold.
## How it's done {#how}
a) {how=clinic:The Donor gives sperm to {clinic}, which tests it and does the procedure under a doctor's care. Everyone signs the clinic's forms, and checks that they say the same thing as this agreement.}{how=home:The Donor gives sperm to the Parents, who use it at home without a doctor. Everyone knows that in some states this can make the Donor a legal parent, and has asked their lawyer about it.}
b) There will never be sexual contact between the Donor and a Parent for this purpose.
c) There will be up to {tries} tries. This ends if nobody is pregnant by {until}, or if anyone writes that they want to stop, before a pregnancy begins.
## Health {#health}
a) Before the first try, the Donor is tested for infections and for the genetic conditions the Parents' doctor suggests, and shares the results and an honest family health history.
b) If the Donor later learns of a serious health problem that runs in the family, he tells the Parents. If a doctor needs to know more for the Child's sake, he'll help.
## The Parents' promises {#parents}
a) The Parents raise and support the Child and make every decision about the Child.
b) They'll never ask the Donor for money or for child support. If anyone else does, such as a state agency, they'll pay what it costs the Donor.
c) After the birth, they'll promptly ask a court for a judgment or an adoption that names them as the only parents. The Donor signs what the court needs.
> Get that court order even if both of you are on the birth certificate. It's the one paper every state has to respect.
## The Donor's promises {#donor}
a) The Donor won't ask for custody, visits as a parent, or a say in raising the Child, and agrees to give up any parental rights a law might give him.
b) He won't ask to be on the birth certificate, and won't tell others about the Child's origins without the Parents' yes.
c) He isn't paid. The Parents pay his costs for travel, tests and his lawyer.
## Contact {#contact}
{contact=none:No contact is planned between the Donor and the Child. If the Child wants to meet the Donor when they're grown, the Donor will answer kindly.}{contact=some:The Donor will be {when}. The Parents decide about contact and can change it for the Child's good. It never makes the Donor a parent.}
What the Child will be told: {tell}.
Other donations: {more}.
## If plans change {#changes}
a) If the Parents separate, both are still the Child's parents, and the Donor still isn't.
b) If a Parent dies, the other raises the Child. If both do, their will names a guardian. The Donor won't ask for custody unless it names him.
c) Any embryos or sperm left over are used only by the Parents, or destroyed if they say so in writing.
## Everyone's eyes are open {#advice}
a) The Parents were advised by {law1}, and the Donor by {law2}.
b) Everyone knows that a court may not follow this agreement, and that they're still signing it to say truthfully what they mean and to keep their word.
c) The law of {state} applies. If a judge won't enforce part of this, the rest still counts.
+sign parent | {parent}
[other?] +sign other | {other}
+sign donor | {donor}
+notary {parent}, {donor}
`;
