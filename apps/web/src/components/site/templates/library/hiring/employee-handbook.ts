export default String.raw`
slug: employee-handbook
title: Employee *handbook*
name: Employee handbook
also: staff handbook, company handbook, employee manual, HR policies, PTO policy, vacation policy, sick leave policy, attendance policy, code of conduct
use: Tells the people who work for you how things are done: pay, time off, safety, conduct and who to talk to.
kind: record
area: employment
when: You have a few employees, and you keep answering the same questions.
when: Someone asks what the policy is, and there isn't one.
not: You need one policy in depth. Use the [anti-harassment-policy], the [ai-use-policy] or the [expense-policy], and mention it here.
sign: Each employee signs the last page. Keep it in their file, and ask again when the handbook changes.
state: California | needs more: meal and rest breaks, paid sick leave, lactation, and a written harassment policy. Have a lawyer there read yours.
state: Illinois, Maine and Nevada | want paid leave that people can take for any reason: in Maine from 11 employees, in Nevada from 50. Check the hours below against the law.
state: Another 17 states and Washington, D.C. | want paid sick leave.
state: Montana | doesn't let you fire someone without a good reason once their trial period is over. Change the first part.
law: Rules that stop people talking about pay or conditions are illegal | 29 U.S.C. § 157 | https://www.law.cornell.edu/uscode/text/29/157
law: Work you allow counts as work you pay for | 29 C.F.R. § 785.11 | https://www.law.cornell.edu/cfr/text/29/785.11
law: Family and medical leave, from 50 employees | 29 U.S.C. § 2612 | https://www.law.cornell.edu/uscode/text/29/2612
law: Paid sick leave, state by state | Congressional Research Service, R48921 (2026) | https://www.everycrsreport.com/reports/R48921.html
law: Adjusting work for pregnancy and birth | 42 U.S.C. § 2000gg-1 | https://www.law.cornell.edu/uscode/text/42/2000gg-1
q: Does the law make me have one? | No law asks for a handbook, but several ask for written policies that usually live in one. It's also the first thing a lawyer asks to see when someone sues.
q: Can a handbook become a contract? | Yes, if it makes promises, such as firing only for cause. That's why it says what it isn't on the first page, and again where people sign.
q: How often should I update it? | Once a year, and whenever you pass 15, 20 or 50 employees, because new laws apply from those numbers.
with: anti-harassment-policy, ai-use-policy, social-media-policy, offer-letter
---
@ The company
company: Company | Foxglove Bakery, LLC
state: State where people work | Texas
from: Date it starts | 2027-01-01 | date
person: Who to talk to about work problems | Nadia Rahimi, nadia@foxglove.example, (555) 010-0126 | long
second: Someone else to go to | Theo Marchetti, theo@foxglove.example, (555) 010-0127 | long
size? How many people work there | small: Fewer than 15 | *mid: 15 to 49 | large: 50 or more
@ Pay and hours
hours: Usual hours | The bakery is staffed from 4 a.m. to 6 p.m., Tuesday to Sunday. Shifts are posted two weeks ahead. | long
payday: When people are paid | every other Friday, by direct deposit
breaks: Breaks | a paid 10-minute break for every four hours, and an unpaid 30-minute meal in a shift of more than six | long
@ Time off
pto: Paid vacation for full-time staff | 10 days a year, earned a little with each paycheck
notice: Days' notice to ask for vacation | 14 | number
sick: Paid sick time | one hour for every 30 worked, up to 40 hours a year
holidays: Paid holidays | New Year's Day\nMemorial Day\nJuly 4\nLabor Day\nThanksgiving\nDecember 25 | lines
unused? Unused vacation when someone leaves | *paid: Is paid out | lost: Isn't paid out
@ Day to day
late: What to do if you're late or sick | Text the shift lead at least an hour before your shift. | long
dress: What to wear | closed shoes that don't slip, an apron and your hair tied back | long
---
# {company} employee handbook
Welcome. This says how we work together, from {from}. If something here isn't clear, or doesn't seem right, ask. The people to ask are {person}, and {second}.
## What this is, and isn't {#how}
a) This handbook is a guide. **It isn't a contract, and it doesn't promise anyone a job for any length of time.** Employment here is at will: you can leave at any time, and we can end your job at any time, for any reason the law allows.
b) We may change it. We'll tell you in writing when we do.
c) Where the law in {state} gives you more than this handbook does, the law wins.
d) **Nothing here stops you from talking with each other, a union, a reporter or the government about pay, hours, safety or how you're treated.** That's your right.
> Point (a) keeps the handbook from turning into a promise. Point (d) keeps the rest of it legal: the labor board looks for rules that would make people afraid to speak.
## Fair treatment {#fair}
a) We hire, pay, promote and let people go on how they do the job. We don't treat anyone worse because of race, color, religion, sex, pregnancy, sexual orientation, gender identity, national origin, age, disability, genetic information, military service, or anything else the law protects.
b) If you need a change to do your job because of a disability, pregnancy, childbirth or your religion, tell {person}. We'll talk about it soon, and find something that works if we reasonably can.
c) If you're nursing, you'll have time, and a private place that isn't a bathroom, to express milk.
## Harassment {#harassment}
a) No one here has to put up with unwelcome touching, sexual comments, slurs, threats or jokes about who they are, whether from a boss, a coworker, a customer or a supplier.
b) Tell {person}, or {second}, or any manager. It doesn't have to be in writing. We'll look into it promptly, and tell only those who need to know.
c) **Nobody will be punished for reporting honestly**, or for helping with a report. You can also go straight to the Equal Employment Opportunity Commission or your state's agency.
> Always name two people. The first one may be the problem.
## Pay and hours {#pay}
a) {hours}
b) You're paid {payday}. Your pay slip shows your hours and everything taken out. If it's wrong, tell us, and we'll fix it by the next payday.
c) **Write down all the time you work.** No one may ask you to work off the clock, and that includes answering messages at home.
d) If you're paid by the hour, you get one and a half times your rate for hours over 40 in a week, and any more that your state requires. Ask before you work overtime. If you worked it, we'll pay it either way.
e) Breaks: {breaks}.
> "Ask first" is a fair rule. Not paying for overtime because nobody asked is illegal.
## Time off {#off}
a) **Vacation.** Full-time staff get {pto}. Ask at least {notice} days ahead. Unused vacation {unused=paid:is paid out when you leave}{unused=lost:isn't paid out when you leave, unless the law says it must be}.
b) **Sick time.** You get {sick}. Use it when you or someone in your family is ill, or for anything else the law allows. We won't ask for a doctor's note for less than three days.
c) **Holidays.** We pay for these:
- {holidays}
d) **Jury duty, voting and military service.** You get the time the law gives you, and your job is safe.
e) **When someone close to you dies.** Take up to three paid days, and talk to us if you need more.
[size=large] f) **Family and medical leave.** After a year and 1,250 hours with us, you may take up to 12 weeks without pay in a year, with your job and health insurance kept, for a new child, your own serious illness or a close relative's.
[size=small,mid] f) **Longer leave.** If you need longer for a birth, an illness or a relative's care, ask. State law may give you a right to it, and we'll try to make it work even when it doesn't.
> {size=large:From 50 employees, federal law requires the leave in point (f).}{size=mid:At 50 employees, federal family and medical leave starts to apply. Come back to this part then.}{size=small:From 15 employees, federal discrimination and pregnancy laws apply in full. State laws often start at one.}
## Safety {#safety}
a) Stop if something isn't safe, and say so. You won't be in trouble for it.
b) Report every injury the day it happens, however small, so that you're covered by workers' compensation.
c) Don't come to work drunk, high or carrying a weapon. If a medicine you need could make your work unsafe, tell us that you need a change, not what the medicine is.
## How we work {#conduct}
a) Be here when you're due. {late} Two shifts missed without a word usually means we'll take it that you've quit.
b) Wear {dress}. If your faith or health calls for something different, tell us.
c) Be honest with money, hours and stock. Don't take gifts worth more than $50 from suppliers. If you have a business or a relative who deals with us, say so.
d) Treat customers and each other with respect. You can disagree, and you can complain. Threats and insults are different.
## Computers, information and AI {#computers}
a) Work phones, computers and accounts belong to the company, and we may look at what's on them.
b) Keep what you learn about customers, recipes and suppliers private. That doesn't cover your own pay or working conditions.
c) Don't paste customers' or coworkers' information into an AI tool we haven't approved.
d) What you post on your own time is your business, as long as you don't give away the private things in point (b), harass people or say you speak for {company}.
## If something goes wrong {#wrong}
Usually we'll talk first, then write it down, then decide. But we don't have to go in that order, and some things, such as theft, violence or harassment, can end a job the same day.
## Leaving {#leaving}
Two weeks' notice helps everyone, though the law doesn't ask for it. You'll get your last pay by the date {state} sets, and a letter about keeping your health insurance, if you have it through us. Please bring back keys, uniforms and anything else of ours.
=== My copy of the handbook {#signed}
I've got the {company} handbook that starts on {from}, and I'll read it. I know that it's a guide and not a contract, that my job is at will unless a signed agreement says otherwise, and that I can ask {person} about anything in it.
+sign employee | Employee's name:
`;
