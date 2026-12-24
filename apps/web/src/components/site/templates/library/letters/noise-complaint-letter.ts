export default String.raw`
slug: noise-complaint-letter
title: Write to a *noisy* neighbor
name: Noise complaint letter
also: letter to neighbor about noise, noise complaint to landlord, barking dog letter, loud music letter, upstairs neighbor noise letter, quiet enjoyment letter
use: Asks a neighbor, or the landlord you share, to stop a noise, with the dates that make it hard to wave away.
kind: letter
area: real-estate
when: A noise keeps coming back, and a friendly word hasn't worked or doesn't feel safe.
not: There's shouting, threats or someone being hurt. Call the police.
sign: You. If other neighbors agree, let them sign too: three names work better than one.
state: Your city or county | sets the quiet hours and the limits, not the federal government. Search for its name and "noise ordinance."
state: Renters | have a right to "quiet enjoyment" of their home, and can ask the landlord to act on another tenant's noise.
law: Why noise is a local matter | EPA, Clean Air Act Title IV | https://www.epa.gov/clean-air-act-overview/clean-air-act-title-iv-noise-pollution
law: The promises in a Minnesota lease, as one example | Minn. Stat. § 504B.161 | https://www.revisor.mn.gov/statutes/cite/504B.161
q: Do I need a sound meter? | It helps, and a free phone app is enough to start. A log of dates and times matters more.
q: Will the police come? | They may, for a party at 2 a.m. For a barking dog, animal control or the city's code office is a better call.
with: hoa-dispute-letter, repair-request, notice-of-breach, demand-for-payment
---
@ You
me: Your name and address | Theo Marchetti\n318 Larch Street, Apartment 2B\nPortland, ME 04101 | lines
signer: Who signs | Theo Marchetti
date: Date | 2027-06-14 | date
@ Who you're writing to
who? This letter goes to | *neighbor: The neighbor | landlord: Our landlord
to: Name and address | The residents of Apartment 3B\n318 Larch Street\nPortland, ME 04101 | lines
source: Where the noise comes from | Apartment 3B
@ The noise
what: What it is | music with heavy bass
log: Dates and times | Friday, June 4: 11:30 p.m. to 2:15 a.m.\nTuesday, June 8: midnight to 1:40 a.m.\nSaturday, June 12: 11 p.m. to 3 a.m. | lines
effect: What it does to you | I start work at 6 a.m., and I haven't slept through a night this month. | long
tried? Have you already talked? | *yes: Yes | no: No
talk: What was said | I knocked on June 5, and you kindly turned it down for that night. | long
@ The fix
ask: What would solve it | keep music off the floor and turned down after 10 p.m. on weeknights and 11 p.m. on weekends | long
rule: The rule that covers it | the city's quiet hours, and section 9 of our lease | long
reach: How to reach you | (555) 010-0166, or just knock
---
{me}
{date}
{to}
[who=neighbor] Hello,
[who=landlord] **Noise from {source}**
[who=landlord] To whom it may concern:
[who=neighbor] I live nearby, and I'm writing about {what} that I hear from your home. You may not know how far it carries, so I'm telling you directly before I tell anyone else.
[who=landlord] I'm writing about {what} from {source}. It has become regular, and I'd like your help to stop it.
### When it happened
- {log}
{effect}
> Keep this list going on your phone. Ten dated lines beat one angry page.
[tried=yes] {talk} {who=neighbor:Thank you for that. But it came back.}{who=landlord:It came back.}
### What would help
[who=neighbor] Could you {ask}? If there's something that I could do differently too, please tell me.
[who=landlord] Please ask them to {ask}, and let me know what you've done. It's covered by {rule}.
[who=neighbor] You can reach me at {reach}. I'd much rather sort this out between us. For what it's worth, it's also covered by {rule}.
[who=landlord] I have a right to the quiet enjoyment of my home, and so do the others on this floor. You can reach me at {reach}.
> Leave out threats in a first letter to a neighbor. You'll still be living next to each other next year.
{who=neighbor:Thank you,}{who=landlord:Sincerely,}
+sign me | {signer}
`;
