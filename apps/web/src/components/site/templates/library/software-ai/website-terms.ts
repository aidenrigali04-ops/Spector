export default String.raw`
slug: website-terms
title: *Terms of use* for a website or app
name: Website terms of use
also: terms of service, terms and conditions, website terms, app terms, user agreement
use: The rules people accept when they use your site or app, and what you're responsible for if something goes wrong.
kind: record
area: business
when: Your site or app lets people sign up, post, buy or download.
not: You need to explain what you do with people's information. That's the [privacy-policy], and you need both.
sign: Nobody signs. Ask people to tick a box next to a link to these terms when they sign up. A link in the footer alone often doesn't count.
state: California | asks paid online services for consumers to show their address, their prices and how to complain.
state: California, New York and others | have strict rules for subscriptions that renew by themselves. Show the price and the renewal next to the button, and let people cancel online.
law: Sites aren't usually responsible for what their users post | 47 U.S.C. § 230 | https://www.law.cornell.edu/uscode/text/47/230
law: Protection from copyright claims if you register an agent and take things down | 17 U.S.C. § 512 | https://www.law.cornell.edu/uscode/text/17/512
law: Online subscriptions need clear terms, consent and a simple way to cancel | 15 U.S.C. § 8403 | https://www.law.cornell.edu/uscode/text/15/8403
q: Can I copy another site's terms? | No, for two reasons. They're protected by copyright, and they describe someone else's business. Terms that don't match what you do can hurt you more than none.
q: Do I need to register a copyright agent? | If people can post things on your site, yes. It's a short online form at the U.S. Copyright Office, and you renew it every three years.
q: Can I change the terms later? | Yes, if you tell people before the change and give them a chance to leave. A change nobody was told about often doesn't hold up in court.
with: privacy-policy, community-guidelines, dmca-takedown
---
@ Your business
company: Company | Marigold Meal Plans, LLC
company_address: Company's address | 77 Fulton Street, Suite 4, Grand Rapids, MI 49503 | long
site: Website or app | marigoldmeals.example
does: What people do there | plan a week of meals, save recipes and order groceries from local shops | long
contact: Contact email | hello@marigoldmeals.example
date: Date the terms start | 2027-03-01 | date
@ How it works
age: Youngest age allowed | 18 | number
posts? Can people post things? | *yes: Yes | no: No
pays? Do people pay? | none: No | once: They buy things | *sub: They subscribe
price: Subscription price | 12 | money
every? The subscription renews | *month: Every month | year: Every year
@ If something goes wrong
fight? Disputes | *court: Go to court | arbitrate: Go to arbitration, one person at a time
law_state: State whose law applies | Michigan
courts: Courts that would hear a case | the state and federal courts in Kent County, Michigan
---
# Terms of use
**These terms start on {date}.** They're an agreement between you and {company} ("we" and "us"). By creating an account or using {site}, you agree to them. If you don't, please don't use it.
## What we do {#service}
At {site} you can {does}. We may add, change or remove features. If we close something you've paid for, we'll refund the part you haven't used.
## Who can use it {#who}
a) You must be at least {age} years old{pays=once,sub: and able to make a contract}.
b) Give us true information when you sign up, keep your password to yourself, and tell us right away if someone else gets into your account.
c) If you use {site} for a company, you're agreeing for that company and saying that you may.
[pays=once] ## Buying {#buying}
[pays=once] a) Prices are shown before you pay, with taxes and delivery. We charge you when we accept your order.
[pays=once] b) If a price is plainly a mistake, we'll tell you and let you choose between paying the right price and getting your money back.
[pays=once] c) You can return something within 30 days for a refund unless the page where you bought it said otherwise.
[pays=sub] ## Your subscription {#buying}
[pays=sub] a) A subscription costs {price} {every=month:a month}{every=year:a year}. **It renews by itself every {every=month:month}{every=year:year}, and we charge the same card each time, until you cancel.**
[pays=sub] b) You can cancel at any time in your account settings, in no more steps than it took to sign up. You keep what you've paid for until the end of that period.
[pays=sub] c) We'll email you at least 30 days before a price goes up. If you don't like the new price, cancel before it starts.
[pays=sub] d) If we charged you by mistake, tell us and we'll put it right.
[pays=sub] > Show point (a) again next to the button that takes the money. Federal law asks for clear terms and consent before the first charge.
[posts=yes] ## What you post {#posts}
[posts=yes] a) What you post stays yours. You let us store it, show it and copy it as needed to run {site}, for as long as it's there.
[posts=yes] b) Post only what you have the right to post. Don't post anything illegal, threatening, hateful, sexual without consent, or private to someone else.
[posts=yes] c) We can remove a post or close an account that breaks these terms. We'll tell you why unless the law says we can't.
[posts=yes] d) If you think something on {site} copies your work, write to our copyright agent at {contact} with a link to it, a description of your work, your contact details, and a signed statement that you own it or act for the owner, that you believe in good faith the use isn't allowed, and that what you've said is accurate, under penalty of perjury.
[posts=yes] > Register your copyright agent with the U.S. Copyright Office, or point (d) won't protect you. Renew it every three years.
## Please don't {#rules}
Don't use {site} to:
- break the law or help someone else break it
- get into accounts, data or systems that aren't yours
- copy the site or its content with bots, or to build a competing product or train an AI model, without our written permission
- send spam, or pretend to be someone else
## What's ours {#ours}
The site, its design, its words and its name belong to us or to people who let us use them. You may use them to use {site}, and for nothing else.
## No promises we can't keep {#promises}
**We work hard to keep {site} running and right, but we offer it as it is. We don't promise that it will always work, that it's free of mistakes, or that it suits a particular purpose.** Some states don't allow this kind of limit, so it may not apply to you.
## What we're responsible for {#limits}
**If something goes wrong, the most we owe you is what you paid us in the 12 months before, or $100 if that's more. We don't owe you for lost profits or for losses nobody could have foreseen.** Nothing here limits what we owe for harm we cause on purpose, for injuries we cause, or where the law doesn't allow a limit.
> These two parts are in bold because courts look at whether people could find them. Don't bury them.
## If we disagree {#disputes}
a) Write to us first at {contact}. Most problems get solved that way within 30 days.
b) The law of {law_state} applies, along with any consumer protections of the state where you live.
[fight=court] c) A dispute we can't solve goes to {courts}, or to the small claims court where you live.
[fight=arbitrate] c) **A dispute we can't solve is decided by one neutral arbitrator and not by a judge or jury, and only for you as one person and not for a group.** The American Arbitration Association's consumer rules apply, and we pay its fees except the part a court would have charged you. Either of us may use small claims court instead.
[fight=arbitrate] d) You can refuse point (c) by writing to {contact} within 30 days after you first accept these terms. Everything else stays the same.
[fight=arbitrate] > Let people opt out, pay the fees and keep small claims open. Courts look for all three when they decide whether this holds.
## Ending it {#ending}
You can stop using {site} and close your account at any time. We can close it if you break these terms in a serious way or more than once.
## Changes to these terms {#changes}
If we change something that matters, we'll email you or show a notice at least 30 days before. If you keep using {site} after that, you accept the new terms.
## Small print {#small}
If a court won't enforce part of these terms, the rest still counts. If we don't act on something once, we can still act on it later. We can pass these terms to someone who takes over our business.
## How to reach us {#contact}
{company} // {company_address} // {contact}
`;
