export default String.raw`
slug: youth-sports-consent
title: *Youth sports* consent form
name: Youth sports consent and medical form
also: youth soccer registration form, little league medical release, parent permission form sports, youth sports waiver, concussion acknowledgment form, team medical form, travel team consent
use: One form for the season: a parent's yes, the medical facts, concussion rules, rides, photos, and who may pick a child up.
kind: form
area: personal-injury
when: You coach or run a team, a league or a sports camp for children.
not: It's a single trip or event. Use the [activity-waiver]. For a babysitter or a grandparent, use the [child-medical-consent].
sign: A parent or guardian, before the first practice, and the athlete too if they're old enough to understand.
state: Every state | has a law on concussions in youth sports. Most ask for a signed sheet each year, taking a child out at once, and a doctor's note to come back.
state: Children's own rights | in many states a parent can't sign away a child's claim. This form still shows that they knew the risks.
state: Signing up online | if children under 13 type in their own details, the federal children's privacy rule applies. Have the parent do it.
law: California's concussion rule for youth sports | Cal. Health & Safety Code § 124235 | https://california.public.law/codes/health_and_safety_code_section_124235
law: Reporting abuse within 24 hours | 34 U.S.C. § 20341 | https://www.law.cornell.edu/uscode/text/34/20341
law: Children's information online | 16 C.F.R. § 312.5 | https://www.law.cornell.edu/cfr/text/16/312.5
law: Training and rules for keeping young athletes safe | U.S. Center for SafeSport | https://uscenterforsafesport.org/
q: Who should see the medical part? | The coach, and whoever is in charge that day. Keep it in a folder that travels with the team, and shred it after the season.
q: Do parents have to give a Social Security number? | No. Don't ask for it. A hospital doesn't need it to treat a child.
with: activity-waiver, child-medical-consent, volunteer-agreement, photo-release
---
@ The team
org: League or team | Millbrook Youth Soccer League
sport: Sport | soccer
season: Season | March 1 to June 15, 2027
who: Person in charge, and their phone | Carla Jimenez, (555) 010-0195
@ The risks
risks: What can go wrong | Falls, collisions, sprains and broken bones\nBlows to the head, including concussions\nHeat, cold and lightning\nIn very rare cases, a permanent injury or death | lines
@ How you run it
rides? Does the team arrange rides? | *no: No, parents do | yes: Yes, sometimes
money: What happens if a family can't pay | Talk to Carla Jimenez, in private. No child sits out because of money. | long
chat: How coaches write to athletes | only in a group message that a parent can see | long
---
^ **{org}**
^ {^sport}, {season}
^ Consent and medical form
> One form for each child, each season. Check that every line has an answer before the first practice.
### The athlete
|| | Please write
| Full name | ____________________
| Date of birth | ____________________
| Name that they like to be called | ____________________
| School and grade | ____________________
| Shirt size | ____________________
### Parents or guardians
|| | First | Second
| Name | ____________________ | ____________________
| Phone | ____________________ | ____________________
| Email | ____________________ | ____________________
**If you can't reach either of us, call:** ____________________
**People who may pick my child up:** ____________________
**Someone who may not** (attach a copy of any court order): ____________________
### Medical facts
|| | Please write
| Doctor, and phone | ____________________
| Health plan and member number | ____________________
| Allergies, and what happens | ____________________
| Medicines, and when | ____________________
| Asthma, diabetes, seizures, heart trouble | ____________________
| Last tetanus shot | ____________________
| Past concussions, with dates | ____________________
[] My child carries an inhaler or an EpiPen, and knows how to use it.
[] A doctor has examined my child in the last 12 months and said that they can play.
### What can happen
- {risks}
I understand this, and I give my child permission to play. As far as the law allows, I accept the ordinary risks for my child and for me, and I won't hold {org}, its coaches or its volunteers responsible for an injury that comes from them. This doesn't cover gross carelessness, or harm done on purpose.
### Concussions
a) A concussion is a brain injury. A child can have one without passing out.
b) Signs: a headache, being sick, dizziness, blurred sight, confusion, being slow to answer, or just not seeming right. They can show up hours later.
c) **A child who may have one comes out at once, and doesn't play again that day.**
d) They come back only with a written note from a doctor or another trained professional, and then step by step.
e) If your child hits their head anywhere else, tell the coach.
[] I've read this, and talked about it with my child.
> "When in doubt, sit them out." If your state has its own sheet, staple it here. Most states have one, free, on the health department's website.
### If my child is hurt
If you can't reach me, {org} can get first aid, an ambulance and a hospital for my child, and can agree to the treatment that a doctor says can't wait. I'll pay for what insurance doesn't.
### Keeping children safe
a) Two adults are always there. No coach is ever alone with a child out of sight of others.
b) Coaches write to athletes {chat}.
c) Every coach has passed a background check and taken training on spotting abuse.
d) If you or your child are worried about anyone, call {who}, or the police. You don't have to be sure.
### Getting there
[rides=no] Parents bring their children, and pick them up on time. Coaches don't drive athletes.
[rides=yes] [] My child can ride with another parent or a coach who has a license and insurance, with at least one other child or adult in the car.
[rides=yes] [] My child rides only with me, or with the people named above.
### Photos
[] You can use team photos of my child, without their name.
[] Please don't share pictures of my child.
### What we ask of families
Cheer for everyone. Leave the coaching to the coaches, and the calls to the referee. Bring water. Tell us early if something is wrong.
{money}
### Signed
Everything I've written here is right, and I'll tell you if it changes.
+sign parent | Parent or guardian:
**For the athlete:** I'll play fair, listen to my coach, and say so right away if I'm hurt or if something doesn't feel right.
+sign athlete | Athlete:
`;
