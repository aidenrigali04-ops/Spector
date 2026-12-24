export default String.raw`
slug: limited-power-of-attorney
title: *Limited* power of attorney
name: Limited power of attorney
also: special power of attorney, power of attorney for car, power of attorney for real estate closing, one time power of attorney, car title power of attorney, DMV power of attorney, vehicle power of attorney, military power of attorney
use: Lets someone do one job for you, such as sell a car or sign at a closing, and nothing more.
kind: record
area: estate-planning
when: You can't be there: you're traveling, deployed, ill, or live far away.
not: You want someone to handle everything if you become ill. Use the [power-of-attorney].
sign: You, in front of a notary. For a home, add two witnesses and use the same names as on the deed.
state: Motor vehicle offices | in most states have a form of their own for a car title. Use theirs if the job is a car.
state: Real estate | ask the title company to approve this before you leave. It's usually recorded along with the deed.
law: Reading the odometer for someone else needs a special secure form | 49 C.F.R. § 580.13 | https://www.law.cornell.edu/cfr/text/49/580.13
law: One state's rules for signing | Fla. Stat. § 709.2105 | https://m.flsenate.gov/Statutes/709.2105
q: Can I sign it from abroad? | Yes. A U.S. embassy or consulate can notarize it, and many states accept an online notary. Ask whoever will receive it which they take.
q: How specific should I be? | Very. The address, the number on the car, the last digits of the account. A vague one gets refused, or used for something you didn't mean.
with: power-of-attorney, revoke-power-of-attorney, vehicle-bill-of-sale, home-purchase-agreement
---
@ You
me: Your full legal name | Priya Raman
address: Your address | 1180 Commonwealth Avenue, Apartment 6, Boston, MA 02134 | long
@ Your agent
agent: Agent | Kevin Doyle
agent_address: Agent's address and phone | 22 Orchard Lane, Quincy, MA 02169, (555) 010-0145 | long
@ The job
job? The job | *home: Sign at a real estate closing | car: Sell or register a car | bank: Handle a bank account | other: Something else
home: Property, and what you're doing | the sale of my condominium at 1180 Commonwealth Avenue, Apartment 6, Boston, to Lena and Marc Fischer, for $612,000 | long
car: Car, with its identification number | my 2021 Subaru Outback, VIN 4S4BTACC5M3100000
bank: Bank, and the last digits of the account | my checking account ending 3302 at Bay Colony Bank
other: What they'll do | pick up my diploma and transcripts from Quincy College | long
cap: Most they can spend for you | 1500 | money
@ The time
from: From | 2027-06-01 | date
until: Until | 2027-07-15 | date
ill? If you become ill in the meantime | *on: It still works | off: It stops
---
# Limited power of attorney
I, **{me}**, of {address}, name **{agent}** (my **"Agent"**), of {agent_address}, to do one job for me, and nothing else.
## The job {#job}
[job=home] My Agent can act for me in {home}. That includes signing the contract, the deed, loan and settlement papers and tax forms, agreeing to small changes that don't lower the price, and receiving papers and keys.
[job=car] My Agent can act for me in selling, registering or getting the title for {car}. That includes signing the title, the bill of sale and motor vehicle forms, and receiving papers and plates.
[job=bank] My Agent can act for me with {bank}. That includes putting in and taking out money, paying my bills from it, and getting statements. It doesn't include closing the account, borrowing, or adding anyone's name.
[job=other] My Agent can {other}, and sign what's needed for that.
> {job=home:Match your name to the deed, middle initial included. A closing can stop over a missing letter.}{job=car:Copy the identification number from the dashboard, not from memory. It has 17 characters.}{job=bank:Take this to the branch together if you can. Many banks ask you to sign their own form as well.}{job=other:Say what, where and for whom. If a stranger could misread it, add a word.}
## Money {#money}
a) My Agent can spend up to {cap} of my money on the job, and keeps the receipts.
b) Any money that comes in for me goes straight into my own account, never through my Agent's.
c) My Agent isn't paid unless we agree in writing.
## What my Agent can't do {#limits}
My Agent can't do anything that isn't needed for this job, can't make gifts, can't buy or borrow anything from me for themselves, and can't pass this power to someone else.
## How long {#time}
a) This works from {from} until {until}, or until the job is done if that's sooner.
b) {ill=on:**It keeps working if I become ill or can't decide for myself** in that time.}{ill=off:It stops if I become ill or can't decide for myself.}
c) I can cancel it at any time by writing to my Agent.
## For anyone dealing with my Agent {#others}
You may rely on this, or on a copy, until {until}, unless you hear that it's been canceled. What my Agent signs within these limits binds me as if I'd signed it.
### My signature
Date: ______________
+sign principal | {me}
+witness 2
+notary {me}
`;
