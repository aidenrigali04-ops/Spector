export default String.raw`
slug: riding-lesson-release
title: *Riding* release
name: Horseback riding release
also: horse riding waiver, equine liability release, riding lesson waiver, trail ride release form, horse camp waiver, pony ride waiver, equestrian release of liability
use: Tells riders what horses can do, asks how well they really ride, and carries the warning that the law wants.
kind: form
area: personal-injury
when: Anyone gets on, leads, grooms or stands near one of your horses.
not: The person will keep riding one horse for months. Use the [horse-lease].
sign: Every rider, before they touch a horse. For anyone under 18, a parent as well.
state: The warning | most states want their own sentence here, letter for letter, and on a sign by the barn.
state: What it can't do | no state lets you off for a saddle you knew was broken, or for putting a beginner on a horse you knew was wild.
state: Children | in many states a parent can't sign away a child's own right to sue. The state's horse law still helps.
law: Florida's warning | Fla. Stat. § 773.04 | https://m.flsenate.gov/Statutes/773.04
law: Michigan's warning | Mich. Comp. Laws § 691.1666 | https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-691-1666
law: Rhode Island's warning | R.I. Gen. Laws § 4-21-4 | https://webserver.rilegislature.gov/Statutes/TITLE4/4-21/4-21-4.htm
q: Is the sign on the barn enough? | In some states yes, in others you need both. Do both. It costs $20.
q: Why ask for weight? | To choose a horse that can carry the rider safely. Ask privately, and don't guess.
with: horse-boarding, horse-lease, activity-waiver
---
@ The stable
barn: Stable | Windrow Stables, LLC
where: Address | 4400 County Line Road, Ocala, Florida
what: What people do there | lessons, trail rides, grooming and summer camp
limit: Heaviest rider the horses can carry, in pounds | 230 | number
@ Pictures
photos? Do you take pictures? | *ask: Yes, of people who agree | no: No
---
^ **{barn}**
^ {where}
^ Please read this before you meet the horses
### The rider
|| | Please write
| Name | ____________________
| Date of birth | ____________________
| Height and weight (our limit is {limit} pounds) | ____________________
| Phone | ____________________
| Who to call in an emergency | ____________________
| Health problems, allergies or medicine we should know about | ____________________
**How well do you ride?**
[] I've never ridden
[] I've ridden a few times, at a walk
[] I can trot and stop, without help
[] I can canter, and stay on when a horse spooks
[] I ride every week, and have for years
> Beginners often check one box too high. Watch every new rider in a fenced ring before anyone goes out on a trail.
### What horses do
Horses weigh a thousand pounds and are afraid of plastic bags. Even a quiet one can **run, buck, rear, bite, kick, stumble, fall, or step on you**, without warning. Saddles slip. The ground is hard. Other riders make mistakes. People are bruised, break bones and, rarely, are paralyzed or killed.
### The rules
- **A helmet, always**, buckled. We'll lend you one.
- Boots or shoes with a heel. No scarves, loose clothes or dangling jewelry.
- Do what the instructor says, and say so if you're scared or something feels wrong.
- No alcohol or drugs beforehand.
- Never walk behind a horse, or feed one without asking.
### What I agree to
a) I'm here for {what}. I understand the dangers above, and I choose to take part.
b) I've told the truth about how well I ride, and about my health.
c) As far as the law allows, **I won't sue {barn}, its people or the owners of its horses for injuries that come from the ordinary dangers of horses and riding.**
d) This doesn't cover carelessness that my state doesn't let me sign away, equipment that they knew was broken, or harm done on purpose.
e) If I'm hurt and can't speak, you can get me medical care. I'll pay for it.
+horse-warning
### Pictures
[photos=ask] [] You can use pictures of me. [] Please don't.
[photos=no] We don't take pictures of riders.
I've read this. I had time to ask questions.
+sign rider | Name:
[] For someone under 18: I'm the parent or guardian, I've explained this to my child, and I agree for both of us.
+sign parent | Parent or guardian:
`;
