export default String.raw`
slug: incorporator-action
title: Action of the *sole* incorporator
name: Action of the sole incorporator
also: incorporator consent, organizational action, first directors election
use: The person who filed the paperwork adopts bylaws, names the first directors and steps aside.
kind: record
area: business
when: The state has just accepted your certificate of incorporation.
when: The certificate didn't already name the first directors.
sign: The incorporator signs and dates it. Keep it with the company's records; nothing is filed.
law: The incorporator can organize the company and elect its first directors | 8 Del. C. §§ 107 and 108 | https://delcode.delaware.gov/title8/c001/sc01/index.html
q: Is this step really needed? | Yes. Until someone elects directors, nobody can issue shares or sign for the company. Investors' lawyers ask for this page, and a missing one is awkward to repair.
q: What if the lawyer or an online service was the incorporator? | Then they sign it. Ask for it the day the company is formed.
with: certificate-of-incorporation, corporate-bylaws, initial-board-consent
---
@ The company
company: Company's full name | Tidewater Robotics, Inc.
filed: Date the state accepted the certificate | 2027-02-10 | date
incorporator: Incorporator | Priya Raman
date: Date of this action | 2027-02-10 | date
@ The first directors
number? How many directors | one: One | *two: Two | three: Three
one: First director | Priya Raman
two: Second director | Marcus Bell
three: Third director | Leah Okafor
---
# Action of the sole incorporator of // {company}
The undersigned is the only incorporator of {company}, a Delaware corporation (the **"Corporation"**), and takes these actions in writing, without a meeting, under section 108 of the Delaware General Corporation Law.
## Certificate {#certificate}
The certificate of incorporation accepted by the Delaware Secretary of State on {filed} will be placed in the Corporation's records.
## Bylaws {#bylaws}
The bylaws attached to this action are adopted as the Corporation's bylaws.
> Attach them. A resolution that adopts "the attached bylaws" with nothing attached is a common gap.
## Directors {#directors}
The number of directors is {number=one:one}{number=two:two}{number=three:three}. {number=one:This person is elected as director}{number=two,three:These people are elected as directors}, to serve until the first annual meeting of stockholders and until a successor is elected, or until they resign or are removed:
- {one}
[number=two,three] - {two}
[number=three] - {three}
> Two directors can tie. If the founders are equal, agree now on who would break one.
## The incorporator steps aside {#resign}
Having done this, the incorporator gives up every right and duty as incorporator, effective now. The Corporation takes on the lawful expenses of forming it.
Signed on {date}.
+sign incorporator | {incorporator}, sole incorporator
`;
