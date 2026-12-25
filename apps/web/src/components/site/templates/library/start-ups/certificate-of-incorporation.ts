export default String.raw`
slug: certificate-of-incorporation
title: Certificate of *incorporation* (Delaware)
name: Certificate of incorporation
also: articles of incorporation, charter, Delaware incorporation, incorporate a startup
use: The short document that creates a Delaware corporation when the state accepts it.
kind: record
area: business
when: You're starting a company that plans to raise money from investors, who usually expect a Delaware corporation.
when: You've picked a name and checked that Delaware will let you have it.
not: You want something simpler to run and tax. Look at the [llc-operating-agreement].
sign: The incorporator signs. No witness or notary. File it with the Delaware Division of Corporations with its cover sheet and fee.
state: Delaware | charges a yearly franchise tax. With 10,000,000 shares the first notice can show tens of thousands of dollars; the state's second method of working it out usually brings that down to its $400 minimum.
state: Your home state | will probably want the company registered there too, as a "foreign" corporation, if that's where it has an office or employees.
law: What the certificate must say | 8 Del. C. § 102 | https://delcode.delaware.gov/title8/c001/sc01/index.html
law: Franchise tax, and both ways to work it out | Delaware Division of Corporations | https://corp.delaware.gov/frtaxcalc/
q: Why 10,000,000 shares? | It leaves room to give founders millions of shares, an employee pool real numbers, and investors their part, without amending the certificate right away. The number says nothing about what the company is worth.
q: What is par value? | The least a share can be sold for. Start-ups set it as low as $0.0001 so founders can buy millions of shares for a few hundred dollars.
q: Do I need a registered agent? | Yes, one with a street address in Delaware. Many companies offer the service for a modest yearly fee.
with: incorporator-action, corporate-bylaws, initial-board-consent
---
@ The company
company: Company name | Tidewater Robotics, Inc. | text | It has to include a word like Corporation, Company or Incorporated, or a short form such as Inc. or Corp.
@ Registered agent in Delaware
agent: Registered agent | First State Agents, Inc.
agent_street: Agent's street address, city and ZIP | 1200 Orange Court, Wilmington, 19801
agent_county: Agent's county | New Castle
@ The shares
shares: Number of common shares | 10000000 | number
par: Par value of each share | $0.0001
@ Who's filing it
incorporator: Incorporator | Priya Raman
incorporator_address: Incorporator's mailing address | 88 Harbor Road, Annapolis, MD 21401 | long
date: Date | 2027-02-08 | date
---
# Certificate of incorporation of // {company}
## Name {#name}
The name of the corporation is {company} (the **"Corporation"**).
> Check the name on the state's website first, and search trademarks too. Delaware accepting it doesn't mean it's safe to use.
## Registered office and agent {#agent}
The Corporation's registered office in Delaware is at {agent_street}, in the County of {agent_county}. Its registered agent at that address is {agent}.
## Purpose {#purpose}
The Corporation's purpose is to engage in any lawful act or activity for which corporations may be organized under the General Corporation Law of Delaware.
> Delaware's own words. They cover any legal business, so leave them as they are.
## Shares {#shares}
The Corporation may issue one class of stock, called common stock. The total number of shares it may issue is {shares}, each with a par value of {par}.
> Only common stock for now. Investors in a priced round get preferred stock, and this certificate is rewritten then.
## Incorporator {#incorporator}
The incorporator is {incorporator}, whose mailing address is {incorporator_address}. The incorporator's powers end when the first directors are elected.
## Directors and bylaws {#board}
a) The Corporation's business and affairs are managed by or under the direction of its board of directors. The bylaws set the number of directors.
b) The board may adopt, change or repeal bylaws. The stockholders may do so too.
c) Elections of directors don't have to be by written ballot unless the bylaws say so.
## Limit on personal liability {#exculpation}
A director or officer of the Corporation isn't personally liable to it or its stockholders for money damages for breach of fiduciary duty, to the fullest extent Delaware law allows, now or as it's later changed. A later change to this section doesn't reduce the protection for anything done before it.
> Almost every Delaware company includes this. It can't excuse disloyalty, bad faith or a deal in which someone wrongly benefits.
## Indemnification {#indemnify}
The Corporation may indemnify its directors, officers, employees and agents, and advance their expenses, to the fullest extent the law allows.
## Where internal lawsuits are heard {#forum}
Unless the Corporation agrees otherwise in writing, the Court of Chancery of Delaware is the only place for a claim that a director or officer breached a duty to the Corporation, or any claim under the General Corporation Law, this certificate or the bylaws. If that court can't hear it, another state or federal court in Delaware will.
## Changes {#changes}
The Corporation may amend this certificate in any way the law allows, and every right a stockholder has under it is subject to that.
The incorporator has signed this certificate on {date}, and states that it is their act and that the facts in it are true.
+sign incorporator | {incorporator}
`;
