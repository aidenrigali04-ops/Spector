export default String.raw`
slug: relationship-affidavit
title: Affidavit that a *marriage* is real
name: Affidavit of a bona fide marriage
also: bona fide marriage affidavit, marriage affidavit for immigration, affidavit of support for marriage green card, I-751 affidavit, I-130 affidavit from friend, third party affidavit relationship
use: A friend or relative swears to what they've seen of a couple's life together, with the details the rules ask for.
kind: record
area: immigration
when: A couple is filing for a marriage green card, or removing the conditions on one.
not: You promise to support someone with money. That's Form I-864, and only the government's form will do.
sign: The friend or relative, under penalty of perjury or in front of a notary. Two or three of these is usual.
state: Everywhere | this is federal, so it works the same in every state.
law: What a petition for a spouse can include | 8 C.F.R. § 204.2(a) | https://www.law.cornell.edu/cfr/text/8/204.2
law: Affidavits when conditions are removed | 8 C.F.R. § 216.4(a)(5) | https://www.law.cornell.edu/cfr/text/8/216.4
law: Signing under penalty of perjury | 28 U.S.C. § 1746 | https://www.law.cornell.edu/uscode/text/28/1746
q: Is this enough to prove a marriage? | No. Officers want papers first: a lease with both names, joint accounts, insurance, photographs over time. These statements fill the gaps.
q: Could I be called in? | Yes. When a couple removes conditions, the rules let the officer ask the people who signed to come to the interview.
with: character-letter, filing-cover-letter, translation-certificate, personal-declaration
---
@ You
me: Your full name | Beatriz Salgado
me_at: Your address | 2210 Folsom Street, Apartment 5, San Francisco, CA 94110
born: Your date of birth | 1986-02-17 | date
born_at: Where you were born | Guadalajara, Mexico
tie: Who you are to them | Daniel's coworker since 2017, and a friend of them both
date: Date | 2027-05-06 | date
@ The couple
one: One spouse's full name | Daniel Whitcombe
two: The other's full name | Lin Mei Tan
short: What you call them | Daniel and Mei
wed: Date they married | 2025-06-14 | date
@ What you know
met: How you know them both | I met Mei in March 2023, when Daniel brought her to my birthday dinner. I've seen them about twice a month since. | long
wedding: Their wedding, if you were there | I was at their wedding in Golden Gate Park. Mei's mother cried through the whole toast, and I gave the second one. | long
home: Their home, and how you've seen them live | I've been to their apartment on Balboa Street at least 20 times. They cook together, argue about the thermostat, and share one very old car. | long
times: Two or three moments, with dates | In October 2025 Mei had surgery. Daniel slept at the hospital for three nights, and I brought him clothes.\nIn July 2026 the three of us and my son went camping at Big Basin.\nLast month they asked me to be a reference for a joint lease. | lines
swear? How you sign | *perjury: Under penalty of perjury, with no notary | notary: In front of a notary
---
# Affidavit of {me}
I, **{me}**, {swear=notary:swear}{swear=perjury:declare}:
1) I live at {me_at}. I was born on {born} in {born_at}.
2) I'm {tie}. I know **{one}** and **{two}** (**"{short}"**), who married on {wed}.
> The rules ask for all of this about you: full name, address, date and place of birth, your tie to them, and how you know what you know.
3) {met}
4) {wedding}
5) {home}
6) These are some of the times that I remember best:
- {times}
> Dates, places and small details are what officers believe. "They're a lovely couple" could be about anyone.
7) From everything I've seen, their marriage is real. They share a life, and they married to do that.
8) Nobody has paid me or told me what to say. I'll answer questions, in person if I'm asked to.
[swear=perjury] I declare under penalty of perjury under the laws of the United States of America that the foregoing is true and correct. Executed on {date}.
[swear=perjury] +sign me | {me}
[swear=notary] Dated {date}.
[swear=notary] +sign me | {me}
[swear=notary] +oath {me}
`;
