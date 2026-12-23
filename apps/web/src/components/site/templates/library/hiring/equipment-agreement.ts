export default String.raw`
slug: equipment-agreement
title: *Company equipment* agreement
name: Company equipment agreement
also: employee equipment agreement, laptop agreement, company property agreement, equipment return form, device checkout form
use: A list of what an employee has been given, how to look after it, and that it comes back.
kind: contract
area: employment
when: You're handing someone a laptop, phone, tools, keys or a vehicle.
sign: The employee signs when they get the things, and again when they bring them back.
state: Many states | limit or forbid taking the cost of lost or damaged equipment out of a paycheck, even with written consent. This form doesn't do that.
law: Wages have to stay at or above the minimum, whatever's deducted | 29 C.F.R. § 531.35 | https://www.law.cornell.edu/cfr/text/29/531.35
q: Can I hold the last paycheck until the laptop comes back? | No. Nearly every state sets a day the last paycheck is due, and missing equipment doesn't change it. Send a prepaid box, and a letter if that fails.
with: remote-work-agreement, employee-confidentiality-agreement, termination-notice
---
@ Who
company: Company | Lakeshore Benefits Group, LLC
employee: Employee | Hannah Voss
date: Date handed over | 2027-02-01 | date
@ The things
one: First item, with serial number | Laptop, 14-inch, serial LB-20417
one_state: Its condition | New
two: Second item, with serial number | Monitor, 27-inch, serial LB-20562
two_state: The second item's condition | Used, small mark on the stand
three: Third item, with serial number | Office key no. 12 and alarm code
three_state: The third item's condition | Working
personal? Personal use | *little: A little is fine | none: None
---
# Company equipment agreement
On {date}, {company} (the **"Company"**) gave {employee} (the **"Employee"**) these things to use for work:
|| Item | Condition | Returned on | Condition then
| {one} | {one_state} | |
| {two} | {two_state} | |
| {three} | {three_state} | |
| | | |
## Looking after it {#care}
The Employee will take good care of these things, keep them locked or with them when traveling, install only approved software, and not lend them to anyone. {personal=little:A little personal use is fine if it's lawful and doesn't get in the way of work.}{personal=none:They're for work only.}
## It's the Company's {#ownership}
The things and what's on them belong to the Company. It may look at, update or erase its devices at any time, so the Employee shouldn't keep private things on them.
> Say this plainly now. An employee who knows the laptop can be read won't be shocked when it is.
## If something goes wrong {#damage}
The Employee will tell the Company the same day if anything is lost, stolen, broken or behaving strangely. Ordinary wear and honest accidents are the Company's cost. The Employee may have to pay for damage they caused on purpose or by serious carelessness, but **the Company won't take it out of a paycheck unless the law allows it**.
## Giving it back {#return}
The Employee will return everything on their last day, or sooner if asked, with any passwords. If they work far away, the Company will send a prepaid box.
+sign company | {company} | by
+sign employee | {employee}
`;
