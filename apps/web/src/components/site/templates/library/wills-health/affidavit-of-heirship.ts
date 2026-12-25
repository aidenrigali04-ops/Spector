export default String.raw`
slug: affidavit-of-heirship
title: Affidavit of *heirship*
name: Affidavit of heirship
also: heirship affidavit, affidavit of heirs, inherit a house without a will, transfer house after death without probate, Texas affidavit of heirship
use: Puts on record who inherits a house or land when someone died without a will and nobody went to court.
kind: form
area: estate-planning
when: Someone died owning a home or land, left no will, and the family agrees on who the heirs are.
not: There's a will, or the family disagrees. That needs the probate court.
not: It's only a bank account or a car. The [small-estate-affidavit] is usually quicker.
sign: Two people who knew the family well and **don't inherit anything**, each before a notary. Then record it in the county where the land is.
state: Texas | uses this more than any other state, and its law has a form that this follows. After five years on record, courts take it as true unless someone proves otherwise.
state: Oklahoma | takes one for mineral rights that were split from the land, once it has been on record for ten years.
state: Many states | don't recognize it. A title company there will ask for a court order. Call one before you start.
law: What Texas courts take from it | Tex. Est. Code § 203.001 | https://statutes.capitol.texas.gov/Docs/ES/htm/ES.203.htm#203.001
law: Texas's own form | Tex. Est. Code § 203.002 | https://statutes.capitol.texas.gov/Docs/ES/htm/ES.203.htm#203.002
q: Does it make me the owner? | No. The law made you an owner when the person died. This puts the proof where a buyer or a bank can find it.
q: Can we sell the house with it? | Often, if every heir signs the deed and a title company accepts this. Ask the title company first: some want it to have been on record for years.
q: Who can be a witness? | A neighbor, an old friend, a pastor. Someone who knew the family for years, and gets nothing from the estate.
with: small-estate-affidavit, quitclaim-deed, executor-letter, transfer-on-death-deed
---
@ The person who died
who: Full name | Walter James Prewitt
died: Date of death | 2026-11-09 | date
died_in: County and state where they died | Bastrop County, Texas
lived: Where they lived | 418 Pecan Street, Smithville, TX 78957
@ The witness
witness: Witness | Dolores Navarro
witness_address: Witness's address | 422 Pecan Street, Smithville, TX 78957
knew: How they knew the family, and for how long | I lived next door to Walter from 1994 until he died, and knew his wife and children. | long
@ The family
married: Marriages, and how each ended | Walter married Ruth Ann Cole in 1971. She died on February 2, 2019. He never married again. | long
children: Children, with birth dates and where they live | Janet Prewitt Lowe, born May 4, 1973, Austin, Texas\nDavid Prewitt, born August 19, 1976, Smithville, Texas | lines
gone: Children who died before them, and their children, or "none" | none | long
others: Adopted, foster or other children, or "none" | none | long
@ The land and the debts
land: Legal description of the land, from the deed | Lot 7, Block 12, Original Town of Smithville, Bastrop County, Texas, as shown on the plat in Volume 1, page 44 of the county's plat records | long
debts: Debts and taxes still unpaid, or "none I know of" | none I know of, except this year's property tax | long
---
# Affidavit of heirship
State of ____________________, County of ____________________
I'm {witness}, of {witness_address}. I'm over 18, and I swear that what follows is true.
1) **How I know.** {knew}
2) **I gain nothing.** I don't inherit from {who}, and nobody has promised me anything for signing this.
> If a witness is an heir, or married to one, a title company will reject the whole thing.
3) **Who died.** {who} died on {died} in {died_in}, and lived at {lived}.
4) **No will.** As far as I know, {who} left no will, and nobody has opened a case about the estate in any court.
5) **Marriages.** {married}
6) **Children.** These are all of {who}'s children, by birth or adoption:
- {children}
7) **Children who died first:** {gone}.
8) **Other children:** {others}.
> Leave nobody out, even someone the family hasn't seen in 30 years. A missing child can undo a sale long afterwards.
9) **The land.** {who} owned this land, or a share of it: {land}
10) **Debts:** {debts}.
I know of nobody else who has a right to inherit from {who}. I understand that people will rely on this.
+sign witness | {witness}
+oath {witness}
> Each witness signs their own copy. Copy the land's description letter for letter from the last deed: "418 Pecan Street" isn't enough. If the person had no children, list parents, brothers and sisters.
`;
