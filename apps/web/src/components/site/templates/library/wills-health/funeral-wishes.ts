export default String.raw`
slug: funeral-wishes
title: Your *funeral* wishes
name: Funeral wishes
also: final wishes form, funeral planning worksheet, burial instructions, cremation wishes, appointment of agent for funeral, disposition of remains
use: Tells your family what you'd like, who decides, and how it's paid for, so nobody has to guess that week.
kind: form
area: estate-planning
when: You care how it's done, or you'd like to spare your family an argument.
when: The person who should decide isn't your closest relative: a partner, a friend, a stepchild.
not: You're leaving money or things. That belongs in your [last-will].
sign: You, in front of a notary and two adults who aren't named in it. Give copies to the person in charge now. A will is often read too late.
state: Most states | let you name someone to decide. Many want it signed before witnesses or a notary, and some want their own form.
state: Without it | the law picks for you: usually a husband or wife, then the children by majority, then parents.
law: Your right to a price list, and to buy only what you want | 16 C.F.R. § 453.2 | https://www.law.cornell.edu/cfr/text/16/453.2
law: What a funeral home can't tell you about embalming and vaults | 16 C.F.R. § 453.3 | https://www.law.cornell.edu/cfr/text/16/453.3
law: Who decides in one state | Fla. Stat. § 497.005 | https://m.flsenate.gov/Statutes/497.005
q: Should I pay ahead? | It fixes the price only if the contract says so. Ask who holds the money, and what happens if you move or the funeral home closes. A savings account payable to someone you trust is simpler.
q: Does this make me an organ donor? | It tells your family. To be sure, sign up on your state's donor registry, or at the motor vehicle office.
with: last-will, health-care-proxy, digital-assets
---
@ You
me: Your full legal name | Walter Emil Sorensen
born: Date of birth | 1949-03-08 | date
address: Address | 61 Harbor Street, Bath, ME 04530 | long
@ Who decides
agent: Person in charge | Annika Sorensen, my daughter, (555) 010-0191
agent2: If that person can't | Paul Reyes, my friend, (555) 010-0192
free? How closely to follow this | *guide: As a guide | firm: To the letter
@ What you'd like
rest? What happens to my body | burial: Burial | *cremation: Cremation | green: Green burial | science: Given to science
where: Where I'd like to rest | half my ashes off Popham Beach, half beside Ingrid at Oak Grove Cemetery | long
donor? Organ and tissue donation | *yes: Yes, whatever can help someone | no: No
service? The gathering | *simple: A simple gathering | faith: A religious service | none: No service
who: Who should lead it | Pastor Lena Voss, or anyone who won't go on too long
music: Music, readings and who speaks | "Simple Gifts" on the fiddle, played by Tom\nThe chowder recipe, read aloud\nNo black clothes | lines
gifts: Instead of flowers | gifts to the Bath Community Boatshop
@ The practical part
pay: How it's paid for | my savings account at Kennebec Savings Bank, payable on death to Annika | long
limit: The most I'd want spent | 6000 | money
home: Funeral home I'd like, if any | Merrymeeting Funeral Care, Bath
know: Facts for the death certificate and notice | Born in Aarhus, Denmark. Navy, 1968 to 1972; the discharge papers are in the desk. Parents Emil and Karen Sorensen. Boatbuilder. | long
call: People to call | Annika Sorensen, (555) 010-0191\nMy brother Nils in Denmark, by email\nThe Tuesday crew at the boatshop | lines
---
^ **My funeral wishes**
**{me}**, born {born} // {address}
### Who decides
I name **{agent}** to decide everything about my body and my funeral after I die. If that person can't, I name **{agent2}**. Their choice comes before anyone else's in my family.
{free=guide:Please treat the rest of this as a guide. If something here is too hard, too costly or no longer makes sense, do what feels right.}{free=firm:Please follow the rest of this as closely as the law and the money allow.}
> Naming one person does more good than all the details. Families rarely fight over a decision. They fight over who gets to make it.
### My body
{rest=burial:I'd like to be **buried**.}{rest=cremation:I'd like to be **cremated**.}{rest=green:I'd like a **green burial**: no embalming, no vault, and a plain wooden box or a cloth.}{rest=science:I'd like my body **given to a medical school**. If it can't be accepted, I'd like to be cremated.}
**Where:** {where}.
**Organ and tissue donation:** {donor=yes:Yes. Please say so to the hospital right away, because there isn't much time.}{donor=no:No, please.}
[rest=science] **If I haven't signed the school's own form yet, it may say no.** Look for my copy with this page.
> No state requires embalming for every death, and a funeral home has to tell you when it isn't required.
### The gathering
{service=simple:I'd like a **simple gathering** of the people I love, wherever it's easiest.}{service=faith:I'd like a **religious service**.}{service=none:I'd rather **not have a service**. Have a good meal instead.} {service!=none:To lead it: {who}.}
[music?] - {music}
[gifts?] Instead of flowers, I'd like {gifts}.
### Paying for it
{^pay}. Please don't spend more than {limit}. {home?:I'd like {home} to handle it, if the price is fair.}
Funeral homes have to give prices over the phone and hand you a printed list when you visit. **You can choose only the things you want**, and bring your own casket or urn.
### What the family will be asked
{know}
### People to call
- {call}
### Signature
This takes the place of anything I've signed before about my funeral.
Date: ______________
+sign signer | {me}
+witness 2
+notary {me}
`;
