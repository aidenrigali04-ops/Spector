export default String.raw`
slug: saas-agreement
title: Software *subscription* agreement
name: SaaS subscription agreement
also: SaaS agreement, software as a service contract, cloud services agreement, subscription agreement, master subscription agreement
use: Lets a business use your online software for a fee, and settles who owns the data and what happens when it's down.
kind: contract
area: business
when: You sell software that runs on your servers, and customers pay by the month or the year.
when: A customer's lawyer asks for your contract and you don't have one.
not: The customer installs it on their own computers. Use the [software-license].
not: You're writing software for one customer. Use the [software-development-agreement].
sign: Someone with authority signs for each company. For small customers, many sellers put the same terms online and ask them to tick a box.
state: New York, Texas, Pennsylvania, Washington | tax software subscriptions, and more states do every year. Ask an accountant where you have to collect it.
law: Online renewals sold to consumers need clear terms, consent and an easy way to cancel | 15 U.S.C. § 8403 | https://www.law.cornell.edu/uscode/text/15/8403
law: What Europe asks for when a company handles personal data for another | GDPR, article 28 | https://gdpr-info.eu/art-28-gdpr/
q: Who owns the data a customer puts in? | The customer, always. Say so plainly. Then say what you may do with it: run the service for them, and nothing else unless they agree.
q: Can we use customers' data to train AI? | Only if the contract says so, and many customers will refuse. This one starts on "never" and lets you change it.
q: What's a fair limit on liability? | A year of fees is the usual answer. Customers with sensitive data often ask for a higher limit for data breaches, so decide what you'd accept before they do.
with: service-level-agreement, data-processing-agreement, acceptable-use-policy
---
@ Who
provider: Software company | Tidewell Software, Inc.
provider_address: Software company's address | 40 Granary Wharf, Portland, ME 04101 | long
customer: Customer | Harbor Street Veterinary Group, PLLC
customer_address: Customer's address | 512 Harbor Street, Belfast, ME 04915 | long
date: Start date | 2027-03-01 | date
@ The software
product: Name of the software | Tidewell Scheduling
does: What it gives the customer | online booking, reminders and patient records for animal clinics | long
users: How many people may use it | 25 | number
@ The price
fee: Price | 900 | money
per? Paid | *month: Every month | year: Every year
term: Months it runs | 12 | number
renews? When those months are over | *again: It renews unless someone says no | stops: It ends
notice: Days' notice to stop a renewal | 30 | number
increase: Most the price can rise at a renewal, in percent | 5 | number
@ Trust
uptime: Share of each month it will be up, in percent | 99.9
train? Training AI on the customer's data | *no: Never | ask: Only with written permission each time
breach: Hours to report a data breach | 72 | number
after: Days to collect the data once it ends | 30 | number
cap: The most either side can owe | the fees paid and due in the 12 months before the claim | long
---
# Software subscription agreement
This agreement starts on {date}. It is between **{provider}** of {provider_address} (the **"Provider"**) and **{customer}** of {customer_address} (the **"Customer"**).
## The service {#service}
a) The Provider runs {product}, which gives the Customer {does} (the **"Service"**). The Customer may use the Service over the internet, for its own business, while this agreement is in force.
b) Up to {users} people may use it. Each has their own sign-in and won't share it. When someone leaves, the Customer can give their place to someone new.
c) The Provider may change and improve the Service. If it plans to remove something the Customer relies on, it will say so 90 days ahead, and the Customer may leave then and get back the fees paid for the time left.
> Count people, not computers. It's easier to check and fairer to both sides.
## Fees {#fees}
a) The fee is {fee} {per=month:a month}{per=year:a year}, paid in advance, plus any sales tax the law adds.
b) Invoices are due in 30 days. If one is still unpaid 15 days after a written reminder, the Provider may pause the Service until it's paid.
[renews=again] c) The price can rise only when this agreement renews, by {increase} percent at most, and only if the Provider says so in writing at least 60 days before.
## How long it lasts {#term}
a) This agreement runs for {term} months from the start date.
[renews=again] b) It then renews for the same length, each time, unless one party tells the other in writing, at least {notice} days before the end, that it won't.
[renews=stops] b) It then ends, unless the parties extend it in writing.
c) Either party may end it sooner if the other breaks it seriously and doesn't fix that within 30 days of being told in writing. If the Provider was at fault, it refunds the fees paid for the time left.
> Put the last day to say no in your calendar on the day you sign.
## The Customer's data {#data}
a) Everything the Customer and its people put into the Service is **"Customer Data"**, and the Customer owns it.
b) The Provider may use Customer Data only to run, support and protect the Service for the Customer, and to do what the Customer asks.
c) The Provider will not use Customer Data to train, test or improve any artificial intelligence model, its own or anyone else's{train=no:, and will hold its suppliers to the same rule}{train=ask:, unless the Customer agrees in writing to that particular use. The Customer can withdraw its permission for the future at any time}.
d) The Customer can export its data whenever it likes, in a common format.
> Customers read this part first. If you do anything with their data beyond running the service, say it here and not in a policy they'll find later.
## Security {#security}
a) The Provider will protect Customer Data with safeguards that fit how sensitive it is. These include encryption when it's stored and when it travels, access only for staff who need it, a second step at sign-in for those staff, and backups it tests at least once a year.
b) If anyone gets to Customer Data who shouldn't, the Provider will tell the Customer within {breach} hours of finding out, say what it knows, and keep the Customer informed until it's fixed.
c) If the Customer will put in personal information that the law protects specially, such as health records, the parties will first sign the agreement that law asks for.
## Keeping it running {#uptime}
a) The Service will be available at least {uptime} percent of every month, not counting maintenance the Provider announced two days ahead and did outside working hours.
b) If a month falls short, the Customer gets a credit of 10 percent of that month's fee, or 25 percent if the Service was up for less than 99 percent of it.
c) The Provider answers support requests on business days, within one business day.
## What the Customer won't do {#rules}
The Customer and its people won't:
- resell the Service, or let outsiders use it as if it were their own
- copy it, take it apart, or use it to build a competing product
- get around its limits, or test its security without written permission
- put in anything illegal, harmful, or taken from someone else
The Provider may suspend a sign-in to stop any of these. It will warn the Customer first when it can.
## Who owns what {#ownership}
The Provider owns the Service, its software and its design. The Customer gets the right to use them described here and nothing more. If the Customer suggests an improvement, the Provider may use the idea freely.
## Promises {#promises}
a) The Provider promises that it has the right to offer the Service, and that the Service will do what its written guides say.
b) If it doesn't, the Provider will fix it. If it can't within 30 days, the Customer may end this agreement and get back the fees paid for the time left.
c) **Beyond that, the Service comes as it is. The Provider makes no other promises, including that it suits a particular purpose or will never fail.**
## If someone says it copies their work {#copies}
a) The Provider will defend the Customer against a claim that the Service, used as this agreement allows, infringes someone's patent, copyright, trademark or trade secret, and will pay what a court awards or a settlement costs.
b) It may also change the Service so it no longer infringes, or get permission for it. If neither is practical, it may end this agreement and refund the fees paid for the time left.
c) The Customer will do the same for the Provider when the claim comes from something the Customer put into the Service.
+confidential
+liability
## When it ends {#after}
For {after} days after this agreement ends, the Customer can still export its data or ask the Provider for a copy. The Provider then deletes it within 60 days, except what the law makes it keep, and confirms that in writing if asked.
+force
+disputes Maine | the state and federal courts in Cumberland County, Maine
+general
+sign provider | {provider} | by
+sign customer | {customer} | by
`;
