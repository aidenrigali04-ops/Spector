export default String.raw`
slug: hipaa-authorization
title: Permission to share *health records*
name: HIPAA authorization (health records release)
also: HIPAA release form, medical records release, authorization to disclose health information, HIPAA form for college student, health records release, HIPAA form
use: Lets a doctor or a hospital share your health information with someone you name: a parent, a lawyer, an insurer.
kind: form
area: estate-planning
when: Your child is turning 18 and leaving for college, and you'd like the clinic to be able to call you.
when: A lawyer or an insurer needs your records for a claim.
not: You want your own records. You don't need anyone's permission. Use the [medical-records-request].
not: You want someone to make decisions. Use the [health-care-proxy].
sign: The patient. No witness or notary is needed under federal law.
state: California | wants print of 14 points or larger on a form like this, unless you write it out by hand.
state: Many states | give more protection to HIV, mental health and genetic records, and want them named one by one.
law: What a valid form has to say | 45 C.F.R. § 164.508(c) | https://www.law.cornell.edu/cfr/text/45/164.508
law: Drug and alcohol treatment records | 42 U.S.C. § 290dd-2 | https://www.law.cornell.edu/uscode/text/42/290dd-2
law: Your right to your own records, usually within 30 days | 45 C.F.R. § 164.524 | https://www.law.cornell.edu/cfr/text/45/164.524
q: Does this cover therapy notes? | Not a therapist's private notes of your sessions. Those need a separate form that covers nothing else.
q: Can a clinic refuse to treat me if I don't sign? | Almost never. The exceptions are a few things like a research study, or an exam done only to report to someone else.
with: health-care-proxy, medical-records-request, power-of-attorney
---
@ The patient
me: Patient's full name | Jordan Elise Whitmore
born: Date of birth | 2008-09-12 | date
address: Address and phone | 77 College Street, Room 214, Burlington, VT 05401, (555) 010-0171 | long
@ Who
holder: Who may share it | Green Mountain University Student Health, and any hospital that treats me | long
to: Who may receive it | my parents, Laura and David Whitmore, (555) 010-0172 | long
how: How | by phone, in person, by email or through a patient website | long
@ What
what? What may be shared | *all: Everything about my health | some: Only some of it
some: Only this | records of my knee injury and surgery, from June 2027 on | long
why: Why | so that my parents can help me if I'm ill or hurt
until: Until | 2030-05-31 | date
revoke: Where to write to cancel this | Student Health, 12 Prospect Place, Burlington, VT 05401 | long
---
^ **Permission to share health information**
|| Patient |
| Name | {me}
| Date of birth | {born}
| Address and phone | {address}
### Who
**May share:** {holder}.
**May receive:** {to}. They can share it {how}.
### What
{what=all:Everything about my past, present and future health and treatment, including appointments, test results, medicines and bills.}{what=some:Only this: {some}.}
**These need my initials.** Without them, they stay private:
| ______ | HIV and other sexually transmitted infections
| ______ | Mental health
| ______ | Alcohol and drug treatment
| ______ | Genetic tests
| ______ | Pregnancy, birth control and abortion
> Decide each line on its own. For a college student's form, it's often kinder and more honest to talk it over first.
### Why, and for how long
**Why:** {why}.
**Until:** {until}, unless I cancel it sooner.
> "At my request" is a good enough reason if you'd rather not say.
### What I understand
- I can cancel this at any time by writing to {revoke}. That won't undo what's already been shared.
- I don't have to sign. My treatment, my insurance and my benefits don't depend on it.
- Once it's shared, federal privacy rules may no longer protect it, and the person who receives it could pass it on.
- I get a copy of this form.
### Signature
Date: ______________
+sign patient | {me}
If someone is signing for the patient, print your name and say what gives you the right (parent, guardian, health care agent):
____________________________________________
`;
