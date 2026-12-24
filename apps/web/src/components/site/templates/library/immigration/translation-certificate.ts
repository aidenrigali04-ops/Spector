export default String.raw`
slug: translation-certificate
title: Certificate of *translation*
name: Certified translation certificate
also: certified translation template, translation certification statement, USCIS translation certificate, certificate of accuracy translation, birth certificate translation form
use: The translator's one-page promise that immigration officers and courts ask for with any paper that isn't in English.
kind: record
area: immigration
when: You're filing a birth certificate, a marriage record or anything else in another language.
not: You need a sworn translation for use abroad. Ask that country's consulate what it accepts.
sign: The translator. It can be a friend who's fluent, but not you, and better not a close relative.
state: Everywhere | this is federal. State courts and motor vehicle offices may want a notary as well.
law: What immigration needs with a foreign document | 8 C.F.R. § 103.2(b)(3) | https://www.law.cornell.edu/cfr/text/8/103.2
law: What the immigration court needs | 8 C.F.R. § 1003.33 | https://www.law.cornell.edu/cfr/text/8/1003.33
q: Does it need a notary, or a certified translator? | Not for USCIS. The translator only has to be able to do it, and say so in writing.
q: Can I translate only the important parts? | No. Translate everything, stamps, seals and handwriting included. Where nobody can read it, write "illegible" in brackets.
with: filing-cover-letter, relationship-affidavit, personal-declaration
---
@ The document
what: What it is | birth certificate no. 2204 of María Fernanda Ochoa Ruiz
from: Issued by | Civil Registry of Cuenca, Ecuador
issued: Issued on | 1994-11-08 | date
language: Language | Spanish
pages: Pages in the original | 2 | number
@ The translator
who: Full name | Gabriel Montenegro
who_at: Address, phone and email | 58 Prospect Street, New Haven, CT 06511, (555) 010-0191, g.montenegro@mail.example | long
how: How you know both languages | I grew up speaking Spanish, studied in English from the age of 14, and have taught both for nine years | long
date: Date | 2027-01-19 | date
notary? Does someone want a notary? | *no: No | yes: Yes
---
# Certificate of translation
|| The document | What the original says
| What it is | {what}
| Issued by | {from}
| Issued on | {issued}
| Language | {language}
| Pages | {pages}
I, **{who}**, certify that:
1) **I'm competent to translate from {language} into English.** {how}.
2) The English translation attached to this certificate is a **complete and accurate** translation of the document above, stamps, seals and handwriting included, to the best of my knowledge and ability.
3) I have no stake in how it's used.
> "Complete", "accurate" and "competent" are the words that officers look for. Keep all three.
Staple this page to the translation and to a copy of the original. Make a new one for each document.
Dated {date}.
+sign translator | {who}
{who_at}
[notary=yes] +oath {who}
`;
