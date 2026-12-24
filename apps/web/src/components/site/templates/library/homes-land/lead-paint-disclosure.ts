export default String.raw`
slug: lead-paint-disclosure
title: *Lead paint* disclosure for a rental or a sale
name: Lead paint disclosure
also: lead-based paint disclosure, lead warning statement, federal lead disclosure form, pre-1978 housing disclosure
use: The federal form a landlord or seller must give before renting or selling a home built before 1978.
kind: form
area: real-estate
when: You're renting out or selling a home, or part of one, built before 1978.
not: The home was built in 1978 or later, or it's a studio or has been certified free of lead paint by an inspector.
sign: Everyone signs before the lease or the sales contract is final: owner, tenant or buyer, and any agent.
state: Massachusetts, Maryland, New York, Rhode Island and others | add their own lead rules, such as inspections or removing lead where a young child lives.
law: What the disclosure must contain, word for word | 40 C.F.R. § 745.113 | https://www.law.cornell.edu/cfr/text/40/745.113
law: The pamphlet you must hand over, in many languages | U.S. Environmental Protection Agency | https://www.epa.gov/lead/real-estate-disclosures-about-potential-lead-hazards
q: I don't know if there's lead. What do I write? | Say that you don't know. The rule doesn't make you test. It makes you tell what you know and hand over any reports you have.
q: How long do I keep it? | At least three years from the day the lease starts or the sale closes.
q: Can a buyer have the home tested? | Yes. A buyer gets 10 days to do it, unless both sides agree in writing on a different time or the buyer gives it up.
with: residential-lease, home-purchase-agreement
---
@ The home
home: Address of the home | 47 Linden Street, Apartment 2, Ithaca, NY 14850 | long
deal? What's happening | *rent: It's being rented | sale: It's being sold
@ Who
owner: Landlord or seller | Oak & Ember Rentals, LLC
other: Tenant or buyer | Priya Raman and Joel Whitaker
agent? Is a real estate agent involved? | *no: No | yes: Yes
agent_name: Agent | Lorraine Pike, Pike Realty
@ What's known
paint? Is there lead paint or a lead hazard? | *none: Not that the owner knows of | known: Yes
where: What's known, and where | lead paint under newer paint on the window frames of both bedrooms, found in 2019 | long
papers? Does the owner have reports about it? | *none: No | have: Yes, and they've been handed over
reports: Reports handed over | inspection by Tompkins Environmental, May 6, 2019 | long
---
^ **Disclosure of information on lead-based paint and lead-based paint hazards**
**Home:** {home}
### Lead warning statement
[deal=rent] __Housing built before 1978 may contain lead-based paint. Lead from paint, paint chips, and dust can pose health hazards if not managed properly. Lead exposure is especially harmful to young children and pregnant women. Before renting pre-1978 housing, lessors must disclose the presence of known lead-based paint and/or lead-based paint hazards in the dwelling. Lessees must also receive a federally approved pamphlet on lead poisoning prevention.__
[deal=sale] __Every purchaser of any interest in residential real property on which a residential dwelling was built prior to 1978 is notified that such property may present exposure to lead from lead-based paint that may place young children at risk of developing lead poisoning. Lead poisoning in young children may produce permanent neurological damage, including learning disabilities, reduced intelligence quotient, behavioral problems, and impaired memory. Lead poisoning also poses a particular risk to pregnant women. The seller of any interest in residential real property is required to provide the buyer with any information on lead-based paint hazards from risk assessments or inspections in the seller's possession and notify the buyer of any known lead-based paint hazards. A risk assessment or inspection for possible lead-based paint hazards is recommended prior to purchase.__
> These words come from the federal rule and have to appear exactly like this. Don't shorten them.
### What the {deal=rent:landlord}{deal=sale:seller} discloses
1) **Lead paint and lead hazards.** {paint=none:The {deal=rent:landlord}{deal=sale:seller} doesn't know of any lead-based paint or lead-based paint hazards in the home.}{paint=known:Lead-based paint or lead-based paint hazards are known to be present in the home: {where}.}
2) **Records and reports.** {papers=none:The {deal=rent:landlord}{deal=sale:seller} has no reports or records about lead-based paint or lead-based paint hazards in the home.}{papers=have:The {deal=rent:landlord}{deal=sale:seller} has given the {deal=rent:tenant}{deal=sale:buyer} all the reports and records available about them: {reports}.}
### What the {deal=rent:tenant}{deal=sale:buyer} confirms
Put your initials next to each line that's true.
3) ________ I've received copies of everything listed in point 2, if anything is.
4) ________ I've received the pamphlet __Protect Your Family From Lead in Your Home__.
[deal=sale] 5) ________ I've had 10 days, or another time we agreed on, to have the home checked for lead, **or** ________ I've given up the chance to do that.
> Hand over the pamphlet itself, on paper or as a file. A link in an email that nobody opened is hard to prove.
[agent=yes] ### What the agent confirms
[agent=yes] ________ I've told the {deal=rent:landlord}{deal=sale:seller} about their duties under federal law (42 U.S.C. § 4852d), and I know it's my job to see that they're met.
### Everyone signs
We've each read the information above and confirm that what we've said in it is true, as far as we know.
+sign owner | {owner}
+sign other | {other}
[agent=yes] +sign agent | {agent_name}
`;
