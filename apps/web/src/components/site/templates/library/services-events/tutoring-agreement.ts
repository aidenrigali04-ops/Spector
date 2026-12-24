export default String.raw`
slug: tutoring-agreement
title: *Tutoring* agreement
name: Tutoring agreement
also: tutor contract, private tutoring contract, homework help agreement, test prep contract, online tutor agreement, tutoring services agreement
use: Books a tutor for a child or an adult: which subject, how often, how much, and what a tutor won't promise.
kind: contract
area: business
when: You tutor, or your eighth grader and algebra aren't on speaking terms.
not: You're hiring for a whole school or a program. Use the [independent-contractor-agreement].
sign: The tutor, and the parent. An adult student signs alone.
state: Background checks | parents can ask for one in every state. If a company runs it, it needs the tutor's written yes.
law: Rules for background checks | 15 U.S.C. § 1681b | https://www.law.cornell.edu/uscode/text/15/1681b
q: How soon will we see a difference? | Often in confidence after a month, and in grades after a term. Ask the tutor to write three lines after every fourth session.
q: Can a tutor do the homework? | No. A good one asks questions until the student does it.
with: music-lessons-agreement, coaching-agreement, background-check-disclosure
---
@ The people
tutor: Tutor | Simon Adeyemi
parent: Parent, or adult student | Laura Kettering
student: Student, and grade | Owen Kettering, eighth grade
date: Date | 2027-01-20 | date
@ The lessons
what: What you'll work on | Algebra I, and getting ready for the state test in May | long
goal: What a good result looks like | Owen can do his homework alone, and stops saying that he's bad at math. | long
when: Day and time | Tuesdays and Thursdays, 4:00 to 5:00 p.m.
where? Where | *home: At the student's home | online: Online | library: At a public library
start: First lesson | 2027-01-26 | date
end: Last lesson | 2027-05-27 | date
@ The money
price: Price of each lesson | 65 | money
pay? Paid | *month: At the start of each month | each: After each lesson
notice: Hours' notice to cancel | 24 | number
---
# Tutoring agreement
**{tutor}** (the **"Tutor"**) will teach **{student}** (the **"Student"**). **{parent}** agrees to this and pays for it. It's dated {date}.
## The lessons {#lessons}
a) They'll work on {what}
b) Lessons are {when}, from {start} until {end}, {where=home:at the Student's home}{where=online:online}{where=library:at a public library}.
c) What we're hoping for: {goal}
d) The Tutor plans each lesson, brings what's needed, and sends a short note every fourth lesson: what went well, what's still hard, and what to practice.
> Give the tutor the last two tests, with the mistakes. They say more than the grades do.
## What a tutor can't promise {#promise}
Nobody can promise a grade or a score. The Tutor promises to come prepared, on time, and patient. The Student promises to try, and to say "I don't get it" out loud.
## Honest work {#honest}
**The Tutor explains, and the Student does the work.** The Tutor won't write essays, take tests, or finish homework that's handed in as the Student's own, and follows the school's rules on AI tools.
## Safe for everyone {#safe}
[where=home] a) An adult is at home during every lesson, and the door of the room stays open.
[where=online] a) Lessons take place on an account that a parent can see. Nobody records them unless both sides agree.
[where=library] a) Lessons take place where other people can see them. A parent brings the Student and picks them up.
b) The Tutor writes to a Student under 18 only in messages that a parent can read.
c) The Tutor agrees to a background check if asked.
> Good tutors ask for these rules themselves. They protect the tutor as much as the child.
## Money {#money}
a) Each lesson costs **{price}**, paid {pay=month:at the start of each month}{pay=each:after each lesson}.
b) With {notice} hours' notice, a lesson moves for free. With less it's paid for, unless the Student is ill.
c) If the Tutor cancels, there's nothing to pay, and we find another time.
## Private {#private}
Grades, learning differences and family matters stay between us. The Tutor talks with a teacher only if the parent says yes. If the Tutor believes that a child is in danger, the Tutor will get help.
## Ending it {#end}
Either of us can stop with one week's notice. Lessons that were paid for and not given are paid back within 7 days.
+sign parent | {parent}
+sign tutor | {tutor}
`;
