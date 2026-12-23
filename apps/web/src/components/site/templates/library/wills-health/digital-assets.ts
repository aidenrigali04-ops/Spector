export default String.raw`
slug: digital-assets
title: *Digital* asset plan
name: Digital asset plan
also: digital will, digital executor form, password list for family, online accounts after death, crypto inheritance plan, digital estate plan
use: Tells someone you trust which accounts you have, what to do with each, and gives the permission websites ask for.
kind: form
area: estate-planning
when: Your photos, money, business or memories live behind a password.
when: You own any crypto. Without the keys, it's gone for good.
not: You only want to share a password today. Use a password manager's sharing feature.
sign: You, with two witnesses and a notary, so it holds up next to your will. **Never write a password on it.**
state: Nearly every state | follows the same order: the website's own legacy setting first, then your will or a paper like this, then the site's terms.
law: Why a website needs your clear yes to show your messages | 18 U.S.C. § 2702(b)(3) | https://www.law.cornell.edu/uscode/text/18/2702
law: The order one state follows | Fla. Stat. § 740.003 | https://m.flsenate.gov/Statutes/740.003
q: What should I do first? | Three settings, five minutes each: Google's Inactive Account Manager, Apple's Legacy Contact and Facebook's legacy contact. They beat anything written here.
q: Isn't it illegal for my family to use my password? | It can break a site's rules, and sometimes the law. That's why this page gives your permission in words.
with: last-will, power-of-attorney, living-trust
---
@ You
me: Your full legal name | Theo Marchetti
address: Address | 8 Linden Row, Providence, RI 02906 | long
date: Date | 2027-02-07 | date
@ Who
helper: Person who handles this | Noor Haddad, my partner, (555) 010-0126
helper2: If that person can't | Gina Marchetti, my sister, (555) 010-0127
read? Can they read my messages? | none: No, not my messages | *need: Only to find bills and accounts | all: Yes
@ Where the keys are
vault: Where the passwords are | A password manager. Noor is its emergency contact. | long
phone: How to open my phone and computer | The codes are in a sealed envelope with my will, at the office of Brandt and Kohl. | long
@ Your accounts
keep: Save these | Family photos, in iCloud and on the grey hard drive\nThe recipe blog\nLetters from my father, in an email folder called Papa | lines
money: Accounts with money in them | PayPal\nVenmo\nAirline miles, about 140,000\nMy shop's payments, which go to checking | lines
close: Close these | All streaming and news subscriptions\nDating profiles, without looking\nOld work email | lines
social? Social media | *memorial: Turn it into a memorial | delete: Delete it | goodbye: Post one last message, then delete it
crypto: Crypto: what, and where the keys are kept | About 0.8 bitcoin on a hardware wallet in the desk drawer. The recovery words are split between the bank box and Gina. | long
never: Things to delete without opening | the folder called Drafts 2009
---
^ **My digital life, and what to do with it**
**{me}** // {address} // {date}
### Who I'm asking
I name **{helper}** to handle my devices, accounts and files if I die or can't manage them. If that person can't, I name **{helper2}**. They work alongside my executor or agent, who can use this page too.
### My permission
I consent to every website, phone company and service giving that person access to my accounts and files. {read=none:**This doesn't include what's in my messages.** Give them only the list of accounts and the names and dates of messages.}{read=need:This includes what's in my messages, **but only as far as it's needed** to find bills, accounts and people to tell.}{read=all:**This includes what's in my messages**, photos and other private content.} It counts as my lawful consent under the federal Stored Communications Act and the computer access laws of every state.
> Companies look for the words "lawful consent" and "content". Without them, they usually hand over a list of dates and nothing more.
### Where the keys are
**Passwords:** {vault}
**Phone and computer:** {phone}
The phone comes first. Codes to get into everything else arrive there, so **don't cancel my phone number for at least six months**.
### Save
- {keep}
### Money
- {money}
[crypto?] ### Crypto
[crypto?] {crypto}
[crypto?] Move it only with someone who's done it before, a small amount first. Nobody honest will ever ask you for the recovery words.
> Tell people the keys exist and where they are. Never put the words themselves in a will, which anyone can read once it's in court.
### Close
- {close}
**Social media:** {social=memorial:turn my pages into memorial pages, and keep them up.}{social=delete:download my pictures, then delete the pages.}{social=goodbye:post one message saying that I've died and how to reach the family, wait a month, then delete the pages.}
[never?] **Delete without opening:** {never}. Please, really.
### Signature
+sign signer | {me}
+witness 2
+notary {me}
`;
