export default String.raw`
slug: repair-request
title: Ask your landlord for *repairs*
name: Repair request letter to a landlord
also: letter to landlord requesting repairs, notice to repair, habitability letter, repair and deduct letter, no heat letter, mold letter to landlord, broken appliance letter
use: Puts a repair in writing, with a date, which is what protects you if the landlord does nothing.
kind: letter
area: real-estate
when: Something in your home is broken or unsafe, and calling hasn't fixed it.
not: You need a change because of a disability, such as a ramp or a grab bar. That's an accommodation, and stronger rules apply.
sign: You. Send it in a way that shows the day it arrived, and keep paying your rent.
state: Texas | wants the notice by certified mail or another way that you can track, or two notices. Seven days is the normal time to repair, and your rent has to be paid up.
state: California | lets you fix it yourself and take up to one month's rent off, no more than twice in a year.
state: Many other states | let you do that too, but the limits and steps differ, and getting them wrong can get you evicted. Check before you hold back any rent.
state: No heat, no water, gas, sewage | call the city's housing inspector or the utility the same day. Don't wait for this letter.
law: Texas: notice, and a reasonable time | Tex. Prop. Code § 92.056 | https://statutes.capitol.texas.gov/Docs/PR/htm/PR.92.htm#92.056
law: California: repair and deduct | Cal. Civ. Code § 1942 | https://california.public.law/codes/civil_code_section_1942
law: California: no punishing a tenant for asking | Cal. Civ. Code § 1942.5 | https://california.public.law/codes/civil_code_section_1942.5
law: Minnesota: a home has to be fit to live in | Minn. Stat. § 504B.161 | https://www.revisor.mn.gov/statutes/cite/504B.161
q: Can they evict me for complaining? | Most states forbid it, and many presume that it's payback if it comes within months of a written complaint. That's one more reason to have the date on paper.
q: Can I stop paying rent? | Not on your own say-so. Some states let you pay it to the court instead. Talk to legal aid first.
with: residential-lease, notice-of-breach, deposit-demand, landlord-entry-notice
---
@ You
me: Your name and address | Marcus Bell\n1520 Willow Street, Apartment 3\nAustin, TX 78702 | lines
phone: Best way to reach you | (555) 010-0128, any time after 3 p.m.
signer: Who signs | Marcus Bell
date: Date | 2027-01-18 | date
@ The landlord
to: Name and address | Pecan Grove Rentals, LLC\n400 Congress Avenue, Suite 12\nAustin, TX 78701 | lines
@ What's wrong
list: Each problem | The heater stopped working on January 9. The bedroom was 52 degrees on the morning of January 15.\nThe bathroom ceiling has leaked since December, and there's mold around the fan. | lines
harm: What it's doing to you | My son has asthma, and has been sleeping at his grandmother's since January 12. | long
told? Have you told them before? | *yes: Yes | no: No, this is the first time
before: When and how | I called on January 9 and texted a photo on January 12. | long
urgent? How serious is it? | *health: It affects our health or safety | plain: It's broken, and not dangerous
@ What you're asking
by: Fix it by | 2027-01-25 | date
entry: When they can come in | any weekday between 8 a.m. and 6 p.m., with a text the day before | long
rent? Is your rent paid up? | *yes: Yes | no: No, and I'd rather not mention it
next? If they don't fix it | *inspect: Call the city inspector | deduct: Fix it myself and take it off the rent | lawyer: Talk to a lawyer or legal aid
---
{me}
{date}
**By certified mail, and by email**
{to}
**Repairs needed at my home**
To whom it may concern:
I rent the home at the address above. These things need to be repaired:
1) {list}
{harm}
[told=yes] I've already told you. {before}
[rent=yes] My rent is paid up.
> Say what's broken, since when, and what you can measure. "52 degrees" is worth more than "freezing."
### What I'm asking
Please repair {urgent=health:all of this by **{by}**. It affects our health and safety, so please send someone to look at it right away}{urgent=plain:all of this by **{by}**}.
You can come in {entry}. You can reach me at {phone}.
### If it isn't done
[next=inspect] If it hasn't been repaired by then, I'll ask the city to inspect the home, and use the other rights that the law gives me.
[next=deduct] If it hasn't been repaired by then, I mean to have it done and take the cost off my rent, as far as the law here allows. I'll send you the receipts.
[next=deduct] > Look up your state's rule before you do this. Some want a second notice, some cap the amount, and some don't allow it at all.
[next=lawyer] If it hasn't been repaired by then, I'll get legal advice about my rights.
I'm keeping a copy of this letter, with photos and dates. I'd much rather just have it fixed.
> Take photos on the day you write, and again on the day they were meant to fix it.
Sincerely,
+sign me | {signer}
`;
