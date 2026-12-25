export default String.raw`
slug: affidavit
title: General *affidavit*
name: Affidavit
also: sworn statement, affidavit form, notarized statement, affidavit of fact, affidavit of residence, blank affidavit
use: A sworn statement of facts, signed in front of a notary, for a court, a bank, a school or an office.
kind: record
area: litigation
when: Someone asks you for "a notarized statement" about something you know.
not: It's for a federal court or agency. A [declaration] works without a notary.
not: It's for a small inheritance or an immigration case. Both have their own: the [small-estate-affidavit] and the [relationship-affidavit].
sign: You, in front of a notary, after they've checked who you are. Don't sign it before you get there.
state: The oath | the notary should ask you to swear or affirm that it's true. If they only stamp it, ask them to do it properly.
state: Online notaries | are allowed in most states. Ask whoever wants the paper whether they'll take one.
law: When a plain declaration does the same job | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
law: Saying something false under oath in a federal matter | 18 U.S.C. § 1621 | https://www.law.cornell.edu/uscode/text/18/1621
q: Does a notary check that it's true? | No. They check who you are, and that you swore to it. Whether it's true is on you.
q: What if I can't swear? | You can affirm. It has the same force, without the religious part.
with: declaration, small-estate-affidavit, name-change-petition
---
@ You
me: Your full legal name | Hollis Grant Pemberton
address: Your address | 206 Sycamore Street, Lawrence, KS 66044 | long
who: Who you are in this | the owner of the house next door to 210 Sycamore Street since 2011 | long
@ The statement
about: What it's about | who has lived at 210 Sycamore Street
facts: What you know | I've known Marisol Vega since she moved in next door in June 2022.\nShe has lived at 210 Sycamore Street without a break since then. I see her most days.\nHer son, Mateo, has lived there with her the whole time, and he catches the school bus in front of my house.\nI've never known either of them to live anywhere else in that time. | lines
for: Who it's for | Lawrence Public Schools, enrollment office
---
# Affidavit about {about}
I, **{me}**, of {address}, swear or affirm that:
1) I'm an adult, and I'm {who}.
2) {facts}
3) I know all of this myself. Nobody has paid me or promised me anything for saying it.
4) I'm making this statement for {for}.
> Say what you saw and when. "She has always been a wonderful neighbor" is kind, but it proves nothing.
I know that a false statement under oath is a crime.
+sign affiant | {me}
+oath {me}
`;
