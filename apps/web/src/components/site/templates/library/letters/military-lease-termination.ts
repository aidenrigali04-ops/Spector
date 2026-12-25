export default String.raw`
slug: military-lease-termination
title: *Military* lease termination letter
name: Military lease termination letter
also: SCRA lease termination letter, military clause letter to landlord, break lease military orders, PCS lease termination, deployment lease termination, end car lease military
use: Ends a home or car lease early, without a penalty, when military orders send you somewhere else.
kind: letter
area: real-estate
when: You have orders to move, or to deploy for 90 days or more. For a car, it's usually 180.
not: You're not in the service, or have no orders. Use the [lease-termination-agreement] to ask for a way out.
sign: The service member, or someone with their power of attorney. **Send it with a copy of the orders.**
state: Everywhere | this is federal law. A lease can't take it away unless you sign a separate paper that gives it up. Don't.
state: Many states | add more, such as for people told to move into housing on base.
law: Ending a lease early | 50 U.S.C. § 3955 | https://www.law.cornell.edu/uscode/text/50/3955
law: Signing your rights away | 50 U.S.C. § 3918 | https://www.law.cornell.edu/uscode/text/50/3918
q: When does the lease really end? | For a home with monthly rent, 30 days after the next rent is due. Give notice on April 10, with rent due May 1, and it ends on May 31.
q: Does my spouse have to stay? | No. Ending the lease ends it for your dependents on it too.
q: Can they keep the deposit, or charge a fee? | No early fee. They can take out real damage and unpaid rent, as for anyone else.
q: I only have a letter from my commander. Is that enough? | That can count as orders. Your base's legal office will check it for you, free.
with: notice-to-vacate, lease-termination-agreement, limited-power-of-attorney, deposit-demand
---
@ You
me: Your name, rank and branch | Staff Sergeant Alicia Moreno, U.S. Army
me_at: Your phone and email | (555) 010-0145, alicia.moreno@mail.example
others: Spouse or others on the lease, or "nobody else" | my husband, Peter Moreno
date: Date | 2027-04-10 | date
@ The lease
what? What are you ending? | *home: A home | car: A car lease
to: Landlord or leasing company, with address | Pinecrest Apartments\nLeasing Office\n1500 Bragg Boulevard\nFayetteville, NC 28301 | lines
thing: Address of the home, or the car and its VIN | 1500 Bragg Boulevard, Apartment 22C, Fayetteville, NC 28301
signed: Date of the lease | 2026-08-01 | date
@ The orders
orders? Kind of orders | *move: A move to a new station | deploy: Deployment | enter: Starting military service
report: Where and when you report | Joint Base Lewis-McChord, Washington, by June 10, 2027
next: Next rent is due on | 2027-05-01 | date
end: The lease ends, or you return the car, on | 2027-05-31 | date
how: How it's being delivered | by hand and by email
send: Where to send the deposit and the last papers | 88 Alder Court, DuPont, WA 98327
---
{me}
{me_at}
{date}
**Delivered {how}**
{to}
**Ending my lease under the Servicemembers Civil Relief Act, 50 U.S.C. § 3955**
To whom it may concern:
**I'm ending my lease of {thing}, signed on {signed}, because of military orders.** A copy is attached.
[orders=move] I've been ordered to a new station. I report to {report}.
[orders=deploy] I've been ordered to deploy. I report to {report}.
[orders=enter] I'm starting military service. I report to {report}.
> A copy of the orders has to be with the letter. You can black out what doesn't concern them, such as other people's names.
[what=home] The next rent is due on {next}. By law, the lease ends 30 days after that, on **{end}**. I'll pay rent until that day and no longer, and I'll leave the home clean, with the keys.
[what=car] I'll return the car on **{end}**, which is within 15 days of this letter. The lease ends then.
[what=home] This ends the lease for everyone on it: {others}.
[what=car] Also on the lease: {others}.
The law doesn't allow a fee for ending early, and anything I've paid for time after the lease ends has to come back to me within 30 days.
[what=home] Please tell me when we can walk through the home together. Send my deposit, with a list of anything you take out, to {send}.
[what=car] Please send the final papers to {send}.
> Take a video of every room on the last day, and one of the empty closet. It costs nothing, and it's the best answer to a cleaning bill from 2,000 miles away.
Thank you. Please confirm that you have this.
Sincerely,
+sign service_member | {me}
`;
