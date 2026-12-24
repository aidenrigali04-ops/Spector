export default String.raw`
slug: last-will
title: Last *will* and testament
name: Last will and testament
also: simple will, will template, last will, will for parents, will with guardian, testament form, guardian for my kids, will with guardian for minor children, naming a guardian
use: Says who gets what you own, who raises your children, and who's in charge of seeing to it.
kind: will
area: estate-planning
when: You're an adult with children, a home, savings, or simply people and things you care about.
when: You've married, divorced, had a baby or bought a home since your last will.
not: You want your family to skip probate, or your affairs kept private. Look at the [living-trust].
not: You have a child on disability benefits, a business with partners, a second family or a very large estate. See a lawyer.
sign: You sign last, in ink, in front of two adults who get nothing from the will. They sign in front of you. A notary spares them a trip to court.
state: Louisiana | has its own kind of will, signed before a notary and two witnesses. Get a lawyer there.
state: Colorado and North Dakota | take a notary in place of the two witnesses.
state: Community property states | such as California and Texas: half of what you earned while married is already your spouse's. Your will covers your half.
state: Nearly every state | lets a husband or wife claim a share, whatever the will says.
law: One state's rules for signing | Fla. Stat. § 732.502 | https://m.flsenate.gov/Statutes/732.502
law: Sworn witnesses, so nobody has to find them later | Fla. Stat. § 732.503 | https://m.flsenate.gov/Statutes/732.503
law: Why a click isn't enough: wills are left out of the e-signature law | 15 U.S.C. § 7003(a)(1) | https://www.law.cornell.edu/uscode/text/15/7003
law: Federal estate tax, year by year | IRS, Estate tax | https://www.irs.gov/businesses/small-businesses-self-employed/estate-tax
q: What doesn't a will cover? | Life insurance, retirement accounts, anything with a named beneficiary, and a home you own jointly with someone who outlives you. Those go to the person named on them, so check those forms too.
q: Can I write a change on it later? | No. Marking up a signed will can cancel part of it, or all of it. Sign a codicil or a new will.
q: Where should I keep it? | Somewhere dry that your executor can reach, and tell them where. A bank may seal a safe deposit box when its owner dies.
q: Will my family owe estate tax? | Almost certainly not. For deaths in 2027 the federal tax starts above $15,480,000. About a dozen states have their own, and some start near $1 million.
with: codicil, living-trust, power-of-attorney, health-care-proxy, funeral-wishes
---
@ You
me: Your full legal name | Margaret Ann Doyle
home: City, county and state where you live | Asheville, Buncombe County, North Carolina
date: Date you'll sign | 2027-02-19 | date
@ Your family
spouse: Husband, wife or partner, if you have one | Thomas Doyle
kids: Your children, with birth dates | Clara Doyle, born May 2, 2015, and Henry Doyle, born October 9, 2018
@ The people you're putting in charge
exec: Executor | my sister, Ellen Marsh, of Durham, North Carolina
exec2: If the executor can't | my friend, Joseph Adeyemi, of Asheville, North Carolina
guard: Guardian for children under 18 | my sister, Ellen Marsh
guard2: If the guardian can't | my brother-in-law, Peter Doyle
@ Particular gifts
gifts: Particular gifts | my grandmother's piano to my niece, Ruth Marsh\n$2,500 to the Asheville Humane Society\nmy woodworking tools to Joseph Adeyemi | lines
@ Everything else
rest? Everything else goes to | *family: My spouse, then my children | kids: My children | named: People or charities I name
named: People or charities, and each one's share | half to my sister, Ellen Marsh, and half to the Asheville Public Library | long
last: If nobody above is living | my brothers and sisters, in equal shares
age: Age when a young person gets their share outright | 25 | number
---
# Last will and testament of {me}
I, **{me}**, of {home}, declare that this is my will. I'm an adult, I'm of sound mind, and nobody is making me do this. I cancel every will and codicil I've signed before.
## My family {#family}
{spouse?:My husband, wife or partner is **{spouse}**. "My spouse" in this will means that person, as long as we're together and neither of us has filed for divorce when I die. }{kids?:My children are {kids}. }"My children" means {kids?:them and }any child I have or adopt{kids?: later}.
> Name every child, even one you're leaving nothing. A child who isn't mentioned can sometimes claim a share as forgotten.
## Executor {#executor}
a) I name {exec}, as my **"Executor"**, to carry out this will. If that person can't or won't, I name {exec2}.
b) The Executor doesn't need to post a bond, and should be able to act independently, with as little court supervision as the law allows.
> A bond is an insurance policy your family would pay for. "Independently" is the word that courts in Texas and some other states look for.
c) Without asking a court first, the Executor may sell, rent or keep property, run or close a business, settle claims, hire help, get into my digital accounts and read what's in them, and divide things fairly by value rather than piece by piece.
d) The Executor may take reasonable pay and is repaid for costs.
[kids?] ## Guardian for my children {#guardian}
If a child of mine is under 18 and has no living parent who can care for them, I name **{guard}** as guardian of that child. If that person can't, I name **{guard2}**. I'd like my children to stay together.
> A judge makes the final choice, but your word carries the most weight. Ask the person before you name them.
[gifts?] ## Particular gifts {#gifts}
a) I give these, if I still own them when I die:
- {gifts}
b) I may also leave a signed and dated list of personal things and who should have them. I ask that it be followed. It can't cover money or land.
c) If the person a gift is for isn't living, it becomes part of everything else.
> Many states make a signed list like that binding when the will mentions it. It saves you a new will every time you promise someone a ring.
## Everything else {#rest}
[rest=family] a) I give everything else I own to my spouse. If my spouse isn't living, I give it to my children in equal shares.
[rest=kids] a) I give everything else I own to my children in equal shares.
[rest=named] a) I give everything else I own like this: {named}.
[rest!=named] b) If a child of mine isn't living, that child's share goes to their own children equally. If they have none, it goes to my other children.
[rest=named] b) If someone named here isn't living, or a charity no longer exists, that share goes to the others named here in proportion to theirs.
c) If nobody in this section is living, I give everything to {last}.
> This paragraph usually moves the most money. Read it twice, and picture each person dying first.
## Young people {#young}
a) If someone under {age} is due part of everything else, the Executor holds it for them as trustee instead of handing it over.
b) The trustee uses what's needed for that person's health, schooling, home and support, and gives them the rest at {age}. If they die before that, it goes to their children, or if they have none, to their brothers and sisters.
> Without this, a child gets the whole amount at 18 or 21, depending on the state.
## Debts and taxes {#debts}
a) Before dividing everything else, the Executor pays my funeral, the cost of settling my affairs, the debts I legally owe, and any tax due because I died.
b) A house or a car with a loan on it goes to its new owner along with the loan.
> If you'd like a mortgage paid off first, change b). Families are often surprised by it.
## A few rules {#rules}
a) Anyone who doesn't outlive me by 30 days is treated as if they died before me.
b) I've thought about everyone close to me. If I left someone out, I meant to.
c) Someone who goes to court against this will without a good reason gets nothing from it, where the law allows that.
d) If part of this will isn't valid, the rest still counts.
### My signature
I'm signing this will on {date}. It has ____ pages, and I've put my initials on each one.
+sign testator | {me}
### Witnesses
On the date above, {me} told us that this is {me}'s will and signed it in front of us. We signed as witnesses in front of {me} and of each other. We're adults, we get nothing from this will, and {me} seemed to us to be of sound mind and acting freely.
+witness 2
> Not your spouse, your children, or anyone named in the will. A witness who inherits can lose the gift.
### Sworn statement
Each of us, {me} and the two witnesses, swears that everything above about the signing of this will is true: it was signed willingly, in front of both witnesses, who signed in front of {me} and of each other, and {me} was then an adult, of sound mind and under no pressure.
+oath {me} and by both witnesses
`;
