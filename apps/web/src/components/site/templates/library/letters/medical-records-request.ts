export default String.raw`
slug: medical-records-request
title: Get your *medical records*
name: Medical records request (HIPAA)
also: HIPAA records request letter, request for medical records, patient access request, get copy of chart, medical records release to self, request records for deceased parent
use: Asks a doctor or hospital for your own records, in the form you want, under the rule that gives them 30 days.
kind: letter
area: personal-injury
when: You're changing doctors, getting a second opinion, making a claim, or you just want your own copy.
not: You want them sent to someone else to use, such as a lawyer or an insurer. Use the [hipaa-authorization].
sign: The patient, a parent, or the person who stands in for them by law.
state: 30 days | is the federal limit, with one extension of up to 30 more if they tell you why in writing. Some states are faster.
state: The price | can only cover the work of copying, supplies and postage. They can't charge you for searching.
state: Not included | a therapist's private notes, and papers written for a lawsuit.
law: Your right to your records | 45 C.F.R. § 164.524 | https://www.law.cornell.edu/cfr/text/45/164.524
q: Can they refuse because I owe them money? | No. They can ask for the copying cost first, but an unpaid bill isn't a reason to hold back your records.
q: Do I have to say why I want them? | No, and they shouldn't ask you to.
q: Can I get a parent's records after they've died? | Yes, if you're the executor or administrator of the estate. Enclose the court paper that says so.
with: hipaa-authorization, insurance-appeal, itemized-bill-request, health-care-proxy
---
@ You
me: Your name and address | Yusuf Demir\n36 Prospect Street\nHartford, CT 06106 | lines
signer: Who signs | Yusuf Demir
phone: Phone | (555) 010-0149
date: Date | 2027-04-19 | date
@ The patient
who? Whose records are they? | *me: Mine | child: My child's | other: Someone I stand in for by law
patient: Patient's full name | Yusuf Demir
born: Patient's date of birth | 1979-12-03 | date
power: What gives you the right to ask | I'm the executor of the estate. The court's letters are enclosed. | long
@ The records
to: Doctor or hospital, and its address | Charter Oak Orthopedics\nMedical Records\n300 Retreat Avenue\nHartford, CT 06106 | lines
what? What do you want? | *part: Only some of it | all: All of it
list: Which records | Office notes from January 2026 to today\nThe MRI of March 2, 2027: the report and the images\nThe operation report of March 18, 2027 | lines
@ How to send them
how? In what form? | *email: By email | portal: On the patient portal | disc: On a disc or a drive | paper: On paper
mail: Email address | yusuf.demir@mail.example
limit: Ask before you spend more than | 25 | money
---
{me}
{date}
{to}
**Request for medical records** // Patient: {patient}, born {born}
To whom it may concern:
[who=me] Please send me my own medical records. I'm asking under the HIPAA Privacy Rule, 45 C.F.R. § 164.524.
[who=child] I'm {patient}'s parent. Please send me my child's medical records. I'm asking under the HIPAA Privacy Rule, 45 C.F.R. § 164.524.
[who=other] Please send me {patient}'s medical records. I'm asking as the patient's personal representative under the HIPAA Privacy Rule, 45 C.F.R. § 164.524. {power}
### What I'd like
[what=part] - {list}
[what=all] Everything you keep: notes, test results, images, letters, medicine lists and bills, from the first visit to today.
Please include records from other offices, if you used them to make decisions.
> Images are often kept by a different department. Ask for "the report and the images" by name, or you'll get only the report.
### How to send it
[how=email] By email to **{mail}**. I know that ordinary email isn't fully secure, and I accept that.
[how=portal] On the patient portal, as a file that I can download.
[how=disc] On a disc or a drive, by mail to the address above.
[how=paper] On paper, by mail to the address above.
If it will cost more than {limit}, please call me at {phone} first. The rule lets you charge only for copying, supplies and postage.
### When
Please send them within **30 days** of getting this letter. If you need longer, or if you're holding something back, tell me in writing what and why.
This is a request for my own access, so no separate authorization form is needed. {who=me:A copy of my ID is enclosed.}{who=child,other:A copy of my ID, and proof of my right to ask, are enclosed.}
> Many offices will hand you their "release" form anyway. You can fill it in to save time, but they can't make you wait for it.
Thank you,
+sign me | {signer}
`;
