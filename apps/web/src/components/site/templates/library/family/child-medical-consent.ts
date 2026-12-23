export default String.raw`
slug: child-medical-consent
title: Consent to a child's *medical care*
name: Child medical consent
also: medical consent form for minor, authorization to treat a minor, medical release for child, grandparent medical consent form, caregiver authorization
use: Lets a grandparent, sitter, coach or friend get medical care for your child when you can't be reached.
kind: form
area: family
when: Your child is staying with someone, going to camp, or joining a team trip.
not: Someone will raise your child for months. Use the [temporary-guardianship].
sign: A parent or guardian, in front of a notary or two witnesses if you can. Give the caregiver the original.
state: California, Hawaii, Washington and others | let a relative who's raising a child sign some medical and school papers with a form of their own.
state: Most states | let doctors treat a child in an emergency without waiting for anyone's signature.
law: Who can see a child's health information | 45 C.F.R. § 164.502(g) | https://www.law.cornell.edu/cfr/text/45/164.502
q: Will a hospital accept this? | Usually. It's more likely to if it's notarized, recent and has your phone number on it. Give a copy to the child's own doctor beforehand.
q: How long should it last? | As long as the stay, and no longer than a year. An old form makes people nervous.
with: temporary-guardianship, babysitting-agreement, child-travel-consent
---
@ The child
child: Child's full name | Benjamin Drummond
born: Date of birth | 2017-11-19 | date
@ You
parent: Parent or guardian | Alicia Drummond
reach: Your address and phone numbers | 3308 Birchwood Lane, Roanoke, VA 24018, (555) 010-0140, or (555) 010-0139 at work | long
@ The caregiver
care: Caregiver | Ruth Kessler
rel: How they know the child | Benjamin's grandmother
care_reach: Caregiver's address and phone | 18 Fern Hill Road, Lexington, VA 24450, (555) 010-0152 | long
from: From | 2027-07-03 | date
until: Until | 2027-07-19 | date
@ What they can agree to
what? The caregiver can agree to | first: Emergency care only | *most: Emergency and ordinary care | all: Any care a doctor recommends
not: What they can't agree to | surgery that isn't an emergency, or any change in his regular medicine | long
@ Good to know
allergy: Allergies | Penicillin, and tree nuts
meds: Medicine and conditions | Asthma. Albuterol inhaler, two puffs when he wheezes. | long
doctor: Child's doctor | Dr. Lila Brandt, Roanoke Pediatrics, (555) 010-0177
insure: Health insurance and member number | Blue Ridge Health Plan, member 88-4471-02, group 5530
---
^ **Consent to medical care for a child**
**Child:** {child}, born {born}
**Parent or guardian:** {parent} // {reach}
**Caregiver:** {care}, {rel} // {care_reach}
### What I allow
From {from} until {until}, I authorize the caregiver to {what=first:agree to emergency medical and dental care for my child}{what=most:agree to emergency care and to ordinary medical and dental care for my child, such as an exam, a test, stitches, an X-ray or medicine for an infection}{what=all:agree to any medical, dental or mental health care for my child that a licensed professional recommends}. That includes signing hospital forms and talking to doctors, nurses and the insurance company.
The caregiver can't agree to: {not}.
Please try to reach me first, but **don't wait for me if waiting could hurt my child**.
> Say what they can't agree to as clearly as what they can. It protects the caregiver as well.
### Sharing information
Doctors and hospitals can tell the caregiver everything they'd tell me about my child's health, and give them copies of records, during those dates.
### About my child
|| What to know | 
| Allergies | {allergy}
| Medicine and conditions | {meds}
| Doctor | {doctor}
| Insurance | {insure}
I pay for the care my child gets under this form. Attach a copy of the insurance card, both sides.
> Put the allergies on a card in the child's bag as well. The person who needs them may never see this page.
### Signature
I'm this child's parent or legal guardian and have the right to sign this. I can end it at any time by telling the caregiver in writing. A copy is as good as the original.
+sign parent | {parent}
+witness 2
+notary {parent}
`;
