export default String.raw`
slug: nonprofit-articles
title: Nonprofit *articles* of incorporation
name: Nonprofit articles of incorporation
also: articles of incorporation for nonprofit, certificate of incorporation nonprofit, 501(c)(3) articles, incorporate a charity, nonprofit charter, how to start a nonprofit
use: The paper that brings a nonprofit into being, with the three sentences that the IRS looks for.
kind: record
area: business
when: You're ready to form a charity and to ask the IRS for 501(c)(3) status.
not: You want to try an idea first, under someone else's exemption. Look at [fiscal-sponsorship]. For a business, use the [certificate-of-incorporation].
sign: The incorporator, who can be any adult and has no other power. Then file it with the state.
state: Use the state's own form | where there is one, and attach the sections on purpose, limits and closing down, because many state forms leave them out.
state: California | wants to know which kind it is: public benefit, mutual benefit or religious.
state: Asking for donations | most states want a charity to register before it asks the public for money, often in each state where it asks.
law: The words that the IRS needs to see | IRS, required provisions | https://www.irs.gov/charities-non-profits/charitable-organizations/charity-required-provisions-for-organizing-documents
law: The IRS's own sample | IRS, sample organizing documents | https://www.irs.gov/charities-non-profits/charitable-organizations/sample-organizing-documents-public-charity
law: What section 501(c)(3) says | 26 U.S.C. § 501 | https://www.law.cornell.edu/uscode/text/26/501
q: Does filing this make us tax-exempt? | No. It makes you a corporation. Then get a tax number (EIN), approve bylaws, and file Form 1023 or the shorter 1023-EZ, normally within 27 months.
q: Do we need a lawyer? | Many people do it alone. A lawyer is worth it if you'll make grants abroad, run a school, a church or a clinic, or pay a founder.
with: nonprofit-bylaws, conflict-of-interest-policy, donor-receipt, fiscal-sponsorship
---
@ The organization
name: Its full name | Riverside Community Garden Association
state_in: State where you're filing | Oregon
kind? What will it be? | *public: A public charity | faith: A church or religious group
mission: What it will do | grow fresh food on empty lots in Lane County, give it to families who need it, and teach gardening to children and adults | long
at: Main office | 340 Mill Street, Eugene, OR 97401
@ Who the state can reach
agent: Registered agent | Alma Reyes
agent_at: The agent's street address in that state | 340 Mill Street, Eugene, OR 97401
@ Who's behind it
members? Will it have members who vote? | *no: No | yes: Yes
first: First directors and their addresses | Alma Reyes, 340 Mill Street, Eugene, OR 97401\nTobias Lund, 18 Fir Lane, Eugene, OR 97405\nPriscilla Oyelaran, 77 River Road, Eugene, OR 97404 | lines
inc: Incorporator | Tobias Lund
inc_at: Incorporator's address | 18 Fir Lane, Eugene, OR 97405
date: Date | 2027-01-08 | date
---
# Articles of incorporation
^ **{name}**
^ A nonprofit corporation
## Name {#name}
The name of the corporation is **{name}**.
> Search the state's list first. Then check the web address, and the federal trademark database.
## Kind {#kind}
This is a nonprofit corporation, formed under the nonprofit corporation law of {state_in}. {kind=public:It's a public benefit corporation, organized for public and charitable purposes, and not for anyone's private gain.}{kind=faith:It's a religious corporation, organized for religious purposes, and not for anyone's private gain.}
## Purpose {#purpose}
a) The corporation is organized and will be operated exclusively for charitable, religious, educational or scientific purposes within the meaning of section 501(c)(3) of the Internal Revenue Code, including making distributions to organizations that are exempt under that section.
b) Within those limits, it will {mission}.
> Paragraph (a) is the first thing that the IRS looks for. Keep "exclusively," even though it sounds stiff.
## Limits {#limits}
a) No part of the net earnings of the corporation will benefit, or be paid to, its directors, officers or other private persons, except that it may pay reasonable compensation for services and make payments that further its purposes.
b) No substantial part of its activities will be propaganda, or other attempts to influence legislation, except as section 501(h) allows.
c) It won't take part in, or intervene in, any political campaign for or against a candidate for public office, and that includes publishing or handing out statements.
d) It won't carry on any activity that isn't permitted to an organization that's exempt under section 501(c)(3), or to one that can receive deductible contributions under section 170(c)(2).
[kind=public] e) In any year when it's a private foundation, it will follow the rules in sections 4941 to 4945 of the Internal Revenue Code, and pay out what section 4942 asks for.
## Closing down {#closing}
If the corporation is dissolved, then once its debts are paid, all its remaining assets will go for one or more exempt purposes within the meaning of section 501(c)(3), or to the federal government or a state or local government for a public purpose. A court in the county of its main office will dispose of any assets that aren't distributed that way, exclusively for those purposes.
> This is the second thing the IRS looks for: that the money stays charitable forever. Without it, they send the application back.
## Registered agent and office {#agent}
The registered agent is {agent}, at {agent_at}. The main office is at {at}.
## Members {#members}
[members=no] The corporation has no members.
[members=yes] The corporation has members. The bylaws say who they are, and how they vote.
## First directors {#directors}
These people serve until the first election under the bylaws:
- {first}
## Protection {#protect}
As far as the law allows, a director isn't personally liable to the corporation for money damages for a breach of duty as a director. This doesn't cover a breach of the duty of loyalty, acts in bad faith, knowing violations of the law, or an improper personal benefit.
## Incorporator {#incorporator}
The incorporator is {inc}, of {inc_at}. The incorporator's job ends when this has been filed and the first directors have met.
Signed on {date}.
+sign incorporator | {inc}
> **After you file:** hold the first board meeting, approve the bylaws, get an EIN on IRS.gov (it's free), open a bank account, and put the Form 1023 deadline in your calendar.
`;
