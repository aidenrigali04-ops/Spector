export default String.raw`
slug: hackathon-rules
title: *Hackathon* rules and sign-up
name: Hackathon rules
also: hackathon participant agreement, hackathon terms, code jam rules, coding competition rules
use: Sets the rules for a building contest: who can enter, who owns what's made, how it's judged and what you win.
kind: record
area: business
when: You're hosting a weekend of building, online or in a room, with prizes or without.
not: It's a contest anyone can win by luck or by entering a form. Use the [contest-rules].
sign: Each participant signs at sign-up. A parent signs too for anyone under 18.
state: New York, Florida | ask for registration and a bond when a prize drawing is worth more than $5,000. A contest judged on skill usually falls outside that, so keep luck out of it.
law: The person who makes something owns it, unless they agree otherwise | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: Prizes count as income | IRS, Publication 525 | https://www.irs.gov/publications/p525
q: Should the sponsor own what teams build? | Not if you want good teams. Most events let teams keep everything, and ask only for permission to show it.
q: Can minors take part? | Yes, with a parent's signature and enough adults in the room. Plan who's allowed to pick them up at the end of the night.
with: photo-release, activity-waiver, contributor-agreement
---
@ The event
event: Name of the event | Build for the Bay
host: Host | Tidewater Makers Guild
start: First day | 2027-04-16 | date
end: Last day | 2027-04-18 | date
place: Place | the Tidewater Makers Guild hall, 25 Dock Street, Norfolk, VA 23510 | long
goal: What teams are asked to build | something that helps clean or protect the Chesapeake Bay | long
@ Teams and prizes
age: Youngest age allowed | 16 | number
size: Most people on a team | 5 | number
prizes: Prizes | First: $5,000\nSecond: $2,500\nStudents' choice: $1,000 | lines
own? Who owns what's built | *team: The team | open: The team, under an open source license
judges: Who judges | five people who work in software, science and fishing, named on the event page | long
contact: Who to talk to if something's wrong | Renee Castillo, (555) 010-0163
@ Participant
person: Participant | Devin Achebe
born: Date of birth | 2005-08-14 | date
---
# {event}: rules and sign-up
Hosted by {host} (the **"Host"**) from {start} to {end} at {place}.
## The challenge {#goal}
Build {goal}.
## Who can take part {#who}
a) Anyone who is at least {age}. If you're under 18, a parent or guardian signs below too, and an adult you've named picks you up.
b) Teams have up to {size} people. You can come alone and find a team at the start.
c) People who work for the Host or who are judges can help, but can't win.
## Build it here {#fresh}
a) Start building when the event starts. You can bring ideas, sketches, open source code and tools you already have, as long as you say so.
b) You can use AI tools. Say which ones, and be able to explain how your project works.
c) Hand in your project by noon on the last day, with a short demo and a list of what you didn't make yourselves.
> Say plainly whether AI tools are allowed. It's the first question people will ask.
## Judging {#judging}
a) The judges are {judges}. They won't judge a team they have a close connection to.
b) They give up to 25 points for each: how useful it is, how well it works, how new the idea is, and how clearly you show it. The most points win. A tie goes to the higher score for usefulness.
c) The judges' decision is final. **Winning depends only on skill, and it costs nothing to enter.**
> Points and named judges keep this a contest of skill. Once luck decides who wins, lottery laws can apply.
## Prizes {#prizes}
- {prizes}
A team splits its prize equally unless it tells us otherwise. Prizes are paid within 30 days. They count as income for the people who win them, and the Host may ask for tax forms first.
## Who owns what you build {#own}
{own=team:Your team owns its project. The Host and the sponsors get no rights in it, except to show and describe it, with your names, when they talk about the event.}{own=open:Your team owns its project and agrees to publish the code under an open source license of its choice within 30 days. The Host may show and describe it, with your names, when it talks about the event.}
Talk with your teammates before you start about what happens to the project afterwards. If you don't agree on anything, everyone who built it owns it together.
## How we treat each other {#conduct}
a) No harassment, of any kind, by anyone. That includes insults, unwanted touching or attention, and following people around.
b) No alcohol or drugs. Look after the room and other people's equipment.
c) If something's wrong, talk to {contact}, at any hour. The Host can ask someone to leave.
## Pictures and safety {#safety}
a) The Host will take pictures. If you don't want to be in them, ask for a red badge.
b) Take breaks and sleep. Follow the safety instructions for tools. You're responsible for your own things, and for getting home safely.
c) If you're hurt, the Host may call for medical help.
## If plans change {#changes}
The Host may change the schedule or cancel the event for a good reason, and will tell everyone who signed up as soon as it can.
### Sign-up
I've read these rules and agree to them. My date of birth is {born}.
+sign participant | {person}
+sign parent | Parent or guardian, if the participant is under 18:
`;
