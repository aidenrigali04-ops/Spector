export default String.raw`
slug: director-indemnification
title: Director and officer *indemnification* agreement
name: Director and officer indemnification agreement
also: D&O indemnification agreement, indemnification agreement for directors, board member indemnity, officer indemnification
use: The company promises to pay a director's or officer's legal costs if they're sued for doing their job.
kind: contract
area: business
when: Someone is joining your board, above all an investor or an outsider, and asks for it.
when: You're closing a priced round. Most lead investors want one signed with every director.
not: You run an LLC. Put the same promises in the [llc-operating-agreement].
sign: The company, through someone other than the person it protects, and the director or officer. The board approves it first, with a [board-consent].
state: Delaware | lets a company promise more than its bylaws do. It can't cover someone who acted in bad faith, or who loses a case brought for the company itself, unless the court allows it.
state: California | has rules of its own for companies incorporated there, and they're a little narrower.
law: What a Delaware company may and must cover | 8 Del. C. § 145 | https://delcode.delaware.gov/title8/c001/sc04/index.html
law: California's version | Cal. Corp. Code § 317 | https://california.public.law/codes/corporations_code_section_317
q: Isn't this in our bylaws already? | Some of it. But bylaws can be changed by a vote, and a contract can't be changed without the director's signature. That's why directors ask for one.
q: Does it replace insurance? | No. A promise is worth what the company has in the bank. Buy directors' and officers' insurance too, before the first outsider joins the board.
q: What does it mean to advance costs? | The company pays the lawyers while the case goes on, not years later. The director promises to pay it back if a court decides they weren't entitled to it.
with: corporate-bylaws, board-consent, seed-term-sheet, side-letter
---
@ Who
company: Company | Northbeam Labs, Inc.
company_is: State and type of company | a Delaware corporation
person: Director or officer | Rosalind Achebe
role? What they are there | *director: A director | officer: An officer | both: Both
date: Date | 2027-02-01 | date
fund: Fund or employer that also covers them, if any | Tidewater Ventures II, L.P.
@ The promises
days: Days to pay after a bill comes in | 30 | number
insured: Least insurance the company will carry | 2000000 | money
tail: Years of insurance after the company is sold | 6 | number
---
# Director and officer indemnification agreement
This agreement is made on {date} between **{company}**, {company_is} (the **"Company"**), and **{person}**, who serves as {role=director:a director}{role=officer:an officer}{role=both:a director and an officer} of the Company.
> To indemnify someone is to cover their losses. People turn down board seats without this.
## What's covered {#covered}
a) The Company will cover {person} if they're sued, investigated, called as a witness or threatened with any of these because they are or were a director, officer, employee or agent of the Company, or served another business at the Company's request (a **"Case"**).
b) Cover means lawyers' fees and other costs, judgments, fines, and settlements the Company agreed to (**"Costs"**), as far as the law allows, including any later change that lets a company cover more.
c) The test is the law's own. {person} must have acted in good faith and in a way they reasonably believed was in the Company's interest, or at least not against it. In a criminal case, they must have had no good reason to think it was illegal.
d) In a case brought by the Company or in its name, the Company covers the cost of the defense. It pays nothing on a claim {person} loses to the Company, unless the court says that's fair.
> Points (c) and (d) follow Delaware's section 145. A contract can't promise more than the statute lets a company pay.
## Winning {#winning}
If {person} wins a Case, or any claim in it, for whatever reason, the Company pays the Costs of that win. No other test applies.
## Paying as it goes {#advance}
a) The Company will pay Costs in advance, within {days} days after getting each bill, before the Case is over. The bills may leave out anything that would give away legal advice.
b) {person} promises to pay back what was advanced if a court finally decides they weren't entitled to it. That promise is enough: no security, no interest and no proof of money.
> The part that matters most in real life. A defense can cost more than a house before anybody decides who was right.
## How to ask {#asking}
a) {person} will tell the Company about a Case soon after learning of it, and may choose their own lawyer, within reason. The Company may take over the defense with a lawyer {person} accepts, unless their interests conflict.
b) If the Company has to decide whether the test in part {#covered} is met, it will decide within 45 days, through directors who aren't part of the Case. If {person} asks, an independent lawyer decides. Until then {person} is presumed to meet the test.
c) Neither side may settle a Case in a way that costs the other money, or admits its fault, without its written consent, which it won't refuse without a good reason.
d) If the Company doesn't pay, {person} may go to court, and the Company pays for that too if {person} wins any part of it.
## What isn't covered {#outside}
The Company doesn't pay:
- what insurance or someone else has already paid
- profits from trading the Company's shares, or pay, that the law makes {person} give back
- a Case that {person} started, unless the board approved it or it's to enforce this agreement
- anything a court finally decides the law doesn't allow
## Insurance {#insurance}
The Company will carry directors' and officers' insurance of at least {insured} for as long as {person} serves, if it can be bought at a reasonable price, and will cover {person} as well as any other director. If the Company is sold, it will arrange cover for what happened before the sale for {tail} more years.
[fund?] ## Who pays first {#first}
{fund} may also have promised to cover {person}. **The Company pays first.** If {fund} pays something that the Company owed, the Company will pay it back, and {fund} may enforce this part itself.
> Investors look for this one. Without it, the Company's insurer may say that the fund should have paid.
## How long it lasts {#lasting}
This covers what {person} did before signing it too. It goes on after they leave, for as long as anyone could bring a Case, and it protects their family and estate. It adds to their rights under the bylaws and the law. It isn't a contract of employment.
+general
+law Delaware | the Court of Chancery of the State of Delaware
+sign company | {company} | by
+sign director | {person}
`;
