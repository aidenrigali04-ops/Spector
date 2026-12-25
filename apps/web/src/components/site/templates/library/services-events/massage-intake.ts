export default String.raw`
slug: massage-intake
title: *Massage* intake form
name: Massage intake and consent form
also: massage therapy intake form, massage consent form, bodywork consent form, spa intake form, massage client health history, deep tissue consent form
use: Learns about a client's health, what hurts and what's off limits, and makes the rules of the room clear both ways.
kind: form
area: personal-injury
when: A new client comes in, and again once a year.
not: You treat patients under a doctor's orders and bill insurance. Then you also need a [hipaa-authorization] and a privacy notice.
sign: The client before the first session. For someone under 18, a parent, who may stay in the room.
state: Licenses | nearly every state licenses massage therapists. Show your number on this form.
state: Breast massage, work inside the mouth, and other areas | need separate written consent in many states, and are banned in some.
q: Why ask about medicine? | Because blood thinners bruise, some pain pills hide pain, and a clot in the leg is dangerous to rub.
q: Can I ask if someone has HIV or hepatitis? | Ask about skin problems and infections in general. You can't turn someone away for a condition that doesn't put you at risk.
with: activity-waiver, hipaa-authorization, tattoo-consent
---
@ The practice
practice: Practice | Stillwater Bodywork
where: Address and phone | 31 Mill Street, Ithaca, NY 14850, (555) 010-0163
who: Therapist | Corinne Baptiste, LMT
license: License number | 029417
@ The rules
cancel: Hours' notice to cancel | 24 | number
fee: Charge for less notice, in percent of the price | 50 | number
---
^ **Welcome to {practice}**
^ {where}
^ {who}, license no. {license}
### About you
|| | Your answer
| Name | ____________________
| Name you'd like us to use | ____________________
| Date of birth | ____________________
| Phone and email | ____________________
| Who to call in an emergency | ____________________
| Have you had a massage before? | ____________________
### Today
What would you like help with? ____________________
Where does it hurt, and since when? ____________________
**Pressure:** [] Light [] Medium [] Firm [] I'm not sure
**Please don't touch:** [] Face [] Scalp [] Feet [] Stomach [] Glutes [] Chest [] Other: ____________
**Music and talk:** [] Quiet, please [] Talking is fine
> Ask again at the start of every session. What someone wanted in March isn't a yes for May.
### Your health
Check everything that's true, now or in the past.
[] Blood clots, varicose veins, or swelling in one leg
[] Heart condition, stroke, or a pacemaker
[] High or low blood pressure
[] Cancer, or treatment for it
[] Diabetes, or numbness in my hands or feet
[] Osteoporosis, a broken bone, a joint replacement or a slipped disc
[] Pregnant, how many weeks: ______
[] Surgery, or an injury or accident, in the last year
[] A rash, an open wound, a fever or an infection today
[] Allergies to oils, nuts, lotions or scents: ____________________
[] None of these
Medicines you take, blood thinners above all: ____________________
> A hot, swollen, painful calf means no massage and a call to a doctor today. It can be a clot.
### How we work
- **You're in charge.** You can ask for more, less or something else, or stop, at any time and without a reason.
- Undress as much as you're comfortable with. You're covered the whole time, except for the part being worked on.
- We never touch genitals. We don't touch breasts.
- Massage can leave you sore for a day or two. It isn't medical care, and it doesn't replace a doctor.
- What you tell us stays here, unless you say otherwise or the law makes us share it.
- Sexual remarks or behavior, from anyone, end the session. The full price is due.
### Time and money
Please give us {cancel} hours' notice if you can't come. With less, we charge {fee} percent of the price, except in an emergency or if you're ill. If you're late, we end on time for the next person.
### I agree
I've answered truthfully, and I'll tell my therapist if anything changes. I've read how it works here, I've had the chance to ask questions, and **I'd like to have a massage**.
+sign client | Name:
[] For someone under 18: I'm the parent or guardian, I agree, and I may stay in the room.
+sign parent | Parent or guardian:
`;
