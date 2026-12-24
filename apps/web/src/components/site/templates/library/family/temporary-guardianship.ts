export default String.raw`
slug: temporary-guardianship
title: *Temporary guardianship* of a child
name: Temporary guardianship agreement
also: power of attorney for a child, delegation of parental authority, temporary custody agreement, caregiver power of attorney, military family care plan
use: Hands a trusted adult the everyday powers of a parent for some months, without giving up your rights.
kind: record
area: family
when: You're being deployed, having treatment, working away, or facing detention, and someone will look after your child.
not: It's a visit or a camp. The [child-medical-consent] is enough.
not: The arrangement is for good, or the other parent objects. Only a court can settle that.
sign: Every parent with custody, in front of a notary. The caregiver signs to accept.
state: Massachusetts | up to 60 days.
state: Virginia | up to 180 days before you need a new one. Idaho, from January 2027: six months, or 12 for parents serving abroad.
state: New Jersey, Wisconsin, Minnesota and others | up to a year.
state: Some states | have their own form, or want the other parent told within days. Look yours up.
law: One state's rule | Minn. Stat. § 524.5-211 | https://www.revisor.mn.gov/statutes/cite/524.5-211
law: Military parents: a deployment alone can't be used to change custody for good | 50 U.S.C. § 3938 | https://www.law.cornell.edu/uscode/text/50/3938
q: Do I lose custody? | No. You're lending powers, not giving up rights. You can take them back at any time by writing to the caregiver.
q: Will a school accept it? | Many do, if it's notarized and says "school". Some want a court order to enroll a child who's moved. Call the school before you sign.
with: child-medical-consent, grandparent-caregiver-agreement, child-travel-consent
---
@ You
parent: Parent | Sgt. Elena Marquez
parent_address: Parent's address and phone | 77 Garrison Avenue, Watertown, NY 13601, (555) 010-0165 | long
other: The other parent, and what they've said | Luis Ortega, who lives in Arizona and agrees; his letter is attached | long
@ The children
kids: Children, with birth dates | Sofia Marquez, August 9, 2016, and Leo Marquez, January 30, 2019
@ The caregiver
care: Caregiver | Teresa Marquez
rel: How they know the children | the children's aunt
care_address: Caregiver's address and phone | 402 Ash Lane, Binghamton, NY 13901, (555) 010-0166 | long
back: If that person can't, then | Hector Marquez, the children's grandfather
@ The time
from: From | 2027-02-01 | date
until: Until | 2027-07-31 | date
why: Why | my deployment with the Army | long
@ The details
money: Money for the children | $900 a month, sent on the 1st | long
wish: What matters to you | They stay at their own school if they can\nThey go to church with their aunt if they want to\nA video call with me every Sunday at noon | lines
---
# Temporary guardianship of a child
**{parent}** (the **"Parent"**), of {parent_address}, is a parent of {kids} (the **"Children"**). Because of {why}, the Parent asks **{care}** (the **"Caregiver"**), {rel}, of {care_address}, to look after the Children for a while.
## How long {#time}
This starts on {from} and ends on {until}, or on the last day state law allows if that's sooner. The Parent can end it earlier at any time by writing to the Caregiver, and can sign a new one.
## What the Caregiver can do {#powers}
The Children live with the Caregiver, who has the everyday powers of a parent. The Caregiver may:
- enroll the Children in school, see their records and meet their teachers
- agree to medical, dental and mental health care, and see health records
- agree to activities, trips in the United States and a passport renewal
- apply for benefits and insurance for the Children
- take care of their food, clothes, discipline and safety, without hitting them
> Schools and clinics look for their own word. That's why this list names school, medical and dental care, one by one.
## What the Caregiver can't do {#limits}
The Caregiver can't agree to a marriage or an adoption, take the Children out of the country without the Parent's written yes, hand them to anyone else for more than a week, or move them to another state.
## Staying in touch {#contact}
The Caregiver tells the Parent the same day about an injury, an illness, trouble at school or a visit by any authority, and helps the Children keep in touch with both parents. What matters most to the Parent:
- {wish}
## Money {#money}
The Parent still supports the Children: {money}. The Caregiver isn't paid for looking after them, and keeps receipts for anything unusual.
## The other parent {#other}
About the other parent: {other}.
> If the other parent has rights and doesn't agree, this paper won't hold. A judge will have to decide.
## If the Caregiver can't go on {#backup}
The Caregiver tells the Parent right away. If the Parent can't be reached, **{back}** steps in with the same powers.
## What stays the same {#rights}
The Parent keeps all parental rights. This isn't a change of custody, an adoption or a sign that the Parent has left the Children. Anyone may rely on a copy of this until they hear that it has ended.
### The Parent
+sign parent | {parent}
### The Caregiver
I accept, and will put the Children first.
+sign caregiver | {care}
+witness 2
+notary {parent} and {care}
`;
