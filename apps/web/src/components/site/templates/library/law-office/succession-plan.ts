export default String.raw`
slug: succession-plan
title: If something happens to *me*
name: Solo lawyer's succession plan
also: attorney succession plan, assisting attorney agreement, law practice succession, inventory attorney designation, death or disability of sole practitioner
use: A lawyer who practices alone names a colleague to protect clients, and money to pay for it, if they die or can't work.
kind: contract
area: business
when: You practice alone, or you're the only one who knows where everything is.
not: You're selling your practice. That has its own rule, and it needs its own contract.
sign: You and the lawyer who agrees to step in. Tell your family, and give your executor a copy.
state: Florida, Iowa and some others | make you name another lawyer.
state: Without a plan | a court or the bar appoints a stranger, who starts by looking for your passwords.
state: Signing on your trust account | many states allow a second signer, and some limit it to when you can't act. Check with your bank and your bar.
law: Neglect, and planning for your own absence | Minn. R. Prof. Conduct 1.3 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.3/
law: Client money when you're gone | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
law: Selling a practice | Minn. R. Prof. Conduct 1.17 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.17/
q: Who should I ask? | A lawyer in your field, near you, whom you trust with client money, and who'd say yes if you did the same for them.
q: What do they need most? | One page that says how to open your computer, your calendar and your trust account. Update it when you change a password.
with: file-retention-policy, of-counsel-agreement, power-of-attorney, digital-assets
---
@ The two lawyers
me: You | Edwin Marsh
mine: Your office | Marsh Law Office, 27 Depot Street, Brattleboro, Vermont
help: Lawyer who steps in | Paula Greaves
help_at: Their office, phone and email | Greaves Law, 5 Elliot Street, Brattleboro, VT 05301, (555) 010-0167, paula@greaveslaw.example | long
date: Date | 2027-03-08 | date
@ When and what
when: Who can say that it's time | my wife, Marian Marsh, or my doctor, or two weeks without anyone being able to reach me | long
role? What the helper is | *you: Your lawyer, who protects your interests | client: The clients' lawyer, who takes over their cases
rate: What the helper is paid, by the hour | 175 | money
fund: Where that money comes from | a life insurance policy for $25,000 payable to my estate, and then the practice's receivables | long
@ Where things are
calendar: Calendar and case list | Spector, under "Matters", with a paper list in the top drawer on the first of each month | long
keys: Keys, passwords and codes | in a sealed envelope at Brattleboro Savings, box 118, which Paula can open | long
trust: Trust account | Brattleboro Savings, account ending 6620. Paula is a second signer who can act only under this plan. | long
people: People to call | Marian Marsh, (555) 010-0168\nDottie Lang, my assistant, (555) 010-0169\nMy malpractice insurer, policy LPL-20417\nThe Office of Bar Counsel | lines
---
# If something happens to me
**{me}** (**"I"**), who practices alone at {mine}, and **{help}** (the **"Helper"**), of {help_at}, agree to this on {date}. It protects my clients if I die, disappear or can't work.
## When it starts {#start}
a) The Helper can act when {when} says that I can't practice.
b) The Helper may rely on that in good faith. If I come back, I take over again right away.
> Think of a stroke, not only a funeral. Illness is the more common reason for this page.
## What the Helper may do {#do}
I authorize the Helper to:
- go into my office, and open my mail, phone, computer, calendar and files
- **look for deadlines first**, and ask courts and lawyers for more time
- write to my clients, tell them what has happened, and help them choose a new lawyer
- give clients their files, money and original documents
- send out and collect my bills, pay my office's bills, and close or sell the practice with my executor
- look at my files only as far as this takes
## Clients' money {#money}
a) The Helper can sign on my trust account only under this plan, and only to pay clients, and others who are owed, what's theirs.
b) The Helper keeps a record of every payment, and gives my executor an account within 90 days.
## Who the Helper works for {#role}
[role=you] a) The Helper acts as **my** lawyer in this. My clients aren't the Helper's clients. The Helper may have to tell a client about a mistake that I made, and I agree to that.
[role=client] a) The Helper may take over a client's case if the client agrees in writing, after checking for conflicts. Until then the Helper only keeps deadlines from passing.
b) Everything that the Helper sees stays confidential. The Helper checks names for conflicts before reading a file.
> {role=you:As your lawyer, the Helper owes you loyalty, and doesn't have to report your mistakes to your clients the way their own lawyer would. That's why this version is common.}{role=client:As the clients' lawyer, the Helper must tell them about any mistake, claims against you included. Know that before you choose it.}
## Paying for it {#pay}
a) The Helper is paid {rate} an hour and gets costs back. The money comes from {fund}.
b) The Helper isn't responsible for anything done in good faith under this plan, and my estate protects the Helper from claims about it.
## My promises {#mine}
I'll keep my calendar and my client list up to date, reconcile my trust account every month, keep my engagement agreements honest about this plan, and tell the Helper when something changes. My will and my power of attorney say that this plan exists.
## Ending it {#end}
Either of us can end this with 30 days' written notice. If the Helper can't act when the time comes, the Helper finds another lawyer who can.
+sign lawyer | {me}
+sign successor | {help}
=== Where everything is {#where}
|| What | Where
| Calendar and case list | {calendar}
| Keys, passwords and codes | {keys}
| Trust account | {trust}
**People to call:**
- {people}
> Never write a password on this page. Write where the password is.
`;
