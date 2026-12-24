export default String.raw`
slug: nil-agreement
title: *Athlete* name, image and likeness agreement
name: NIL agreement for athletes
also: NIL contract, name image likeness deal, student athlete endorsement agreement, college athlete sponsorship, high school NIL agreement
use: Pays a college or high school athlete to promote something, without putting their place on the team at risk.
kind: contract
area: business
when: A business wants a student athlete to post, appear, sign or coach for pay.
not: The person isn't a student athlete. Use the [influencer-agreement].
sign: The athlete, after showing it to the school's compliance office. A parent signs too if the athlete is under 18.
state: Most states | have their own law on student athletes' deals. Many ban alcohol, tobacco and gambling, and some ask the athlete to tell the school within days.
state: High school | rules come from each state's athletic association. Several allow deals only if the school's name, uniform and logo stay out of them.
law: Reporting deals of $600 or more from outside the school | College Sports Commission, NIL | https://www.collegesportscommission.org/nil
law: Rules for agents who sign up student athletes | 15 U.S.C. § 7802 | https://www.law.cornell.edu/uscode/text/15/7802
law: International students need permission to work | U.S. Department of Homeland Security, Working in the United States | https://studyinthestates.dhs.gov/students/work/working-in-the-united-states
q: Who has to be told about the deal? | Athletes at the top division schools report outside deals worth $600 or more through an online system called NIL Go, usually within five business days of signing. Ask your school's compliance office first; they do this every day.
q: Can a business pay me to choose a school? | No. The pay has to be for something real that you do, at a price the market would pay. This agreement says so.
q: Will this affect my financial aid or taxes? | It can do both. It's taxable income, and it can lower aid that depends on need. Put a quarter of each payment aside until you've talked to someone who does taxes.
with: influencer-agreement, photo-release, tutoring-agreement
---
@ Who
athlete: Athlete | Jada Whitfield
school: School and sport | Ridgeline State University, women's volleyball
sponsor: Sponsor | Piedmont Family Dentistry, PA
date: Date | 2027-08-20 | date
@ The deal
does: What the athlete will do | One visit of two hours to the Greenville office on September 18\nTwo Instagram posts, on September 20 and October 11\nSigned cards for up to 100 children | lines
fee: Payment | 1800 | money
end: Last day of the deal | 2027-12-31 | date
months: Months the sponsor may show the posts | 6 | number
logos? School name, uniform or logo | *no: Not used | yes: Used, with the school's written permission
agent? Does the athlete have an agent or lawyer? | *no: No | yes: Yes
helper: Agent's or lawyer's name | Colette Marsh, attorney
---
# Name, image and likeness agreement
This agreement runs from {date} to {end}. It is between **{athlete}** (the **"Athlete"**), who plays for {school}, and **{sponsor}** (the **"Sponsor"**).
## What the Athlete will do {#work}
a) The Athlete will:
- {does}
b) Team practice, games, travel, class and exams come first. If one gets in the way, the Athlete says so as soon as they know, and the parties pick another date.
c) Each post will say clearly that it's paid for, such as #ad in the first line.
## Pay {#pay}
a) The Sponsor pays {fee}: half within 10 days after signing, and half within 10 days after the last item is done. It pays by check or bank transfer to the Athlete, never in cash or through a coach.
b) **The pay is for what's listed above, at a fair market price. It doesn't depend on choosing or staying at a school, on playing time, or on how the Athlete or the team plays.**
> Point (b) protects both sides. A payment that looks like recruiting can cost the athlete a season.
## What the Sponsor may use {#rights}
a) The Sponsor may use the Athlete's name, picture and voice, as recorded for this deal, on its own website, social pages and office walls, for {months} months after they're made.
b) It won't use them for any other product, sell them, change them to say something else, or use them to make anything with artificial intelligence.
c) {logos=no:The Sponsor won't use the school's name, colors, uniform or logo, or say that the school supports it.}{logos=yes:The Sponsor may use the school's name or logo only as the school's written permission says. That permission is attached.}
## Following the rules {#rules}
a) The Athlete will tell the school about this agreement before starting, and report it wherever the rules ask, within five business days after signing. The Sponsor will answer questions about it promptly.
b) If the school, a conference or the body that reviews deals says it breaks a rule, the parties will try to fix it. If they can't, either may end it at once. The Athlete keeps pay for work already done and returns the rest.
c) The Sponsor confirms that it doesn't sell alcohol, tobacco, cannabis, gambling or anything the Athlete's school or state doesn't allow.
> Send it to the compliance office before you sign. They can't tell you if it's a good deal, but they can tell you if it's allowed.
## Other deals {#others}
The Athlete may have other sponsors, including the team's. The Athlete has told the Sponsor about any that sell the same thing.
## Agent {#agent}
{agent=no:Nobody is paid for arranging this deal.}{agent=yes:{helper} advised the Athlete on this deal and is paid by the Athlete alone.}
## If the Athlete is hurt, transfers or stops playing {#change}
The deal goes on if the Athlete can still do what's listed. If not, the Sponsor pays for what's been done, and nobody owes anything more. A transfer or an injury isn't a breach.
## Ending it {#ending}
Either party may end this agreement if the other breaks it seriously and doesn't fix that within 10 days, or does something that would badly embarrass a reasonable person. The Sponsor pays for work already done and stops using the Athlete's picture within 10 days.
+law South Carolina | the state courts in Greenville County, South Carolina
+sign athlete | {athlete}
+sign sponsor | {sponsor} | by
+sign parent | Parent or guardian, if the athlete is under 18:
`;
