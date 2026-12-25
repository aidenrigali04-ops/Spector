export default String.raw`
slug: activity-waiver
title: Activity *waiver* and release
name: Activity waiver and release
also: liability waiver, release of liability form, hold harmless form, assumption of risk form, event waiver, field trip waiver, race waiver, climbing waiver, kayak trip waiver, bounce house waiver, gym waiver, summer camp waiver, trampoline park waiver, zip line waiver, escape room waiver, ski waiver, bike tour waiver, surf lesson waiver, scuba waiver, pool party waiver, u-pick farm waiver
use: Names the risks of an outing, a race or a class, and records that each person chose to take part anyway.
kind: form
area: personal-injury
when: You're running a hike, a fun run, a rafting trip, a camp-out, a dance or a bounce house.
not: It's a yoga or dance studio, a riding school or a tattoo. Use the [yoga-class-waiver], the [riding-lesson-release] or the [tattoo-consent].
sign: Every person who takes part, before they start. A parent for anyone under 18.
state: Louisiana and Virginia | don't enforce waivers for injuries to people.
state: New York | voids them for people who pay to use a pool, a gym or a place of recreation.
state: Montana | allows one for sport and recreation, if it names the known risks and prints a warning in bold in the law's own words. Pick it below.
state: Children | in many states a parent can't sign away a child's own claim. In others, such as California, Colorado and Florida for some activities, they can.
law: New York's rule | N.Y. Gen. Oblig. Law § 5-326 | https://newyork.public.law/laws/n.y._general_obligations_law_section_5-326
law: Montana's rule, with the exact warning | Mont. Code § 27-1-753 | https://archive.legmt.gov/bills/mca/title_0270/chapter_0010/part_0070/section_0530/0270-0010-0070-0530.html
law: Colorado: when a parent can sign for a child | Colo. Rev. Stat. § 13-22-107 | https://colorado.public.law/statutes/crs_13-22-107
q: Do these really hold up? | Often, for ordinary carelessness, in states that allow them. Never for gross carelessness, and rarely when the risk that hurt someone wasn't named.
q: Can people sign on a phone? | Yes. Make them scroll through it, keep the time and the name, and don't check the boxes for them.
q: Do we still need insurance? | Yes. A waiver is a second lock on the door. Ask your insurer for its own wording, because some won't pay without it.
with: volunteer-agreement, youth-sports-consent, facility-use-agreement, photo-release
---
@ The activity
org: Who's running it | Blue Ridge Paddlers Club
what: The activity | a guided day trip by canoe on the French Broad River | long
when_on: When | June 12, 2027, from 9 a.m. to 4 p.m.
where: Where | from Hot Springs to Barnard, North Carolina
@ The risks
risks: What can go wrong | Canoes tip over. You may be in cold, moving water, away from the bank.\nRocks, branches and other boats can hit you, or trap you under water.\nSun, heat, lightning and insects.\nHelp may be an hour away or more.\nPeople have drowned on rivers like this one. | lines
able: What people have to be able to do | swim 50 yards in clothes, and sit in a boat for two hours | long
gear: What they have to wear or bring | a life jacket, worn and buckled for the whole trip, shoes that stay on, and water | long
@ Where the waiver will be used
where_law? Does Montana law apply? | *no: No | yes: Yes
@ Who's coming
kids? Can people under 18 come? | *yes: Yes | no: No
least: Youngest age | 12 | number
---
^ **{org}**
^ Waiver, release and agreement to the risks
^ {^what}, {when_on}, {where}
> People have to see this before they pay, or be able to get their money back if they won't sign.
### Read this before you sign
**This paper affects your legal rights.** By signing it you agree not to sue us for some kinds of injury.
### What can happen
- {risks}
We can't list everything, and we can't take the risk away. It's part of what this is.
> This list is the waiver. Name the worst thing plainly. A judge won't believe that someone accepted a risk that you were too shy to mention.
### What you're telling us
a) You can {able}.
b) You have no illness, injury or pregnancy that makes this dangerous for you, or your doctor has said yes.
c) You'll wear or bring {gear}.
d) You won't drink or use drugs before or during it.
e) You'll do what the leader says. The leader can send you home, or stop, if it isn't safe.
### What you're agreeing to
a) **You choose to take part, and you accept the risks,** both the ones listed here and others that go with this kind of activity.
b) **As far as the law allows, you release {org}**, its leaders, volunteers, employees and members, and the owners of the land. You won't sue them for injury, death or damage, **even if it comes from their ordinary carelessness (negligence)**.
c) This doesn't cover gross carelessness, recklessness, or harm done on purpose. It doesn't take away a right that the law here doesn't let you give up.
d) If you're hurt and can't decide, you agree to first aid, an ambulance and a hospital, and you'll pay for them.
e) If one part of this fails, the rest stays.
[where_law=yes] **By signing this document you may be waiving your legal right to a jury trial to hold the provider legally responsible for any injuries or damages resulting from risks inherent in the sport or recreational opportunity or for any injuries or damages you may suffer due to the provider's ordinary negligence that are the result of the provider's failure to exercise reasonable care.**
[where_law=yes] > Don't change a word of the last paragraph, and leave it in bold. Montana's law asks for exactly that.
> Paragraph (b) says "negligence" on purpose. Many courts won't cover it unless the word is there, in plain sight.
### About you
|| | Please write
| Name | ____________________
| Date of birth | ____________________
| Phone | ____________________
| Who to call in an emergency, and their phone | ____________________
| Allergies, medicines, anything a medic should know | ____________________
[] You can use photos of me from the day.
[] Please don't.
**I've read this, I understand it, and I'm signing it freely.**
+sign person | Name:
[kids=yes] ### If the person taking part is under 18
[kids=yes] Children have to be at least {least}. I'm the parent or legal guardian of the child named above. I've read this and explained it to them. I give permission for them to take part, I agree to it for them and for myself as far as the law allows, and you can get them medical help if you can't reach me.
[kids=yes] +sign parent | Parent or guardian:
[kids=no] Everyone who takes part has to be 18 or older.
`;
