export default String.raw`
slug: music-lessons-agreement
title: *Music lessons* agreement
name: Music lessons agreement
also: piano lesson contract, music teacher policy, guitar lessons agreement, private music studio policy, voice lessons contract, music lesson cancellation policy
use: The studio policy a music teacher hands out in September: monthly tuition, make-up lessons, practice and recitals.
kind: contract
area: business
when: You teach music, dance or art one to one, or your child is starting.
not: It's help with school subjects. Use the [tutoring-agreement].
sign: The teacher, and the parent or adult student, at the start of each year.
state: Teaching at home | some towns want a home business permit. A lease or a homeowners association may have rules, too.
q: Why monthly, and not by the lesson? | Because the teacher holds your hour all year. Monthly tuition spreads a year of lessons evenly, short months and long ones.
q: What's a fair make-up policy? | This one is typical: a set number a year, with a day's notice, used within a set time. "Whenever you like" is how teachers lose their Saturdays.
with: tutoring-agreement, live-performance-agreement, photo-release
---
@ The people
teacher: Teacher | Fiona Castellane Piano Studio
parent: Parent, or adult student | Grace Okafor
student: Student | Theo Okafor, age 9
date: Date | 2027-08-23 | date
@ The lessons
what: Instrument | piano
when: Day and time | Wednesdays, 4:30 to 5:00 p.m.
where: Where | at the studio, 18 Lindell Street
start: First lesson | 2027-09-08 | date
end: Last lesson | 2028-06-14 | date
count: Lessons in the year | 36 | number
@ The money
month: Tuition a month | 152 | money
months: Number of months | 10 | number
extra: What costs extra | books, about $40 a year, and $25 for each recital
@ Missing a lesson
make: Make-up lessons a year | 3 | number
notice: Hours' notice | 24 | number
@ Practice and recitals
practice: Practice | 20 minutes, five days a week
shows: Recitals | December 12 and June 11, optional and friendly
---
# Music lessons agreement
**{teacher}** (the **"Teacher"**) will teach **{student}** (the **"Student"**) {what}. **{parent}** agrees to this and pays for it. It's dated {date}.
## The lessons {#lessons}
a) Lessons are {when}, {where}, from {start} until {end}: **{count} in the year**.
b) The Teacher sends a calendar with the weeks off.
c) Please come five minutes early, with books, clean hands and short nails. If you're late, the lesson still ends on time.
d) A parent is welcome to sit in, as long as the Student is the one playing.
## Tuition {#tuition}
a) Tuition is **{month} a month for {months} months**, due on the first. It's the same every month, whether there are three lessons in it or five.
b) These cost extra: {extra}.
c) If tuition is two weeks late, lessons pause until it's paid.
> Do the math together: tuition for the year, divided by the number of lessons, is the real price of one.
## Missing a lesson {#miss}
a) With {notice} hours' notice, the Student gets a make-up lesson, up to **{make} a year**, within 60 days. With less, the lesson is used up.
b) Too sick to come, well enough to play? We can do it by video instead.
c) If the Teacher cancels, the lesson is always made up or paid back.
d) If the roads are closed or the power's out, we do it by video, or make it up.
## Practice {#practice}
Practice makes the difference: **{practice}**. A little every day beats two hours on Sunday. If practice stops for a month, we'll talk about why, without blame.
> The student needs something to practice on at home. A keyboard with 88 weighted keys is enough for the first years.
## Recitals {#recitals}
{shows}. The Teacher records only students whose parents have agreed, and posts nothing online without asking.
## Stopping {#stop}
a) Either of us can stop with 30 days' written notice. Tuition is due for those 30 days, and lessons go on.
b) Tuition paid for later months is paid back.
+sign parent | {parent}
+sign teacher | {teacher}
`;
