export default String.raw`
slug: letter-of-protection
title: Letter of *protection*
name: Letter of protection to a medical provider
also: LOP, medical lien letter, attorney letter of protection, doctor's lien agreement, treatment on a lien
use: Asks a doctor to treat an injured client now and be paid from the settlement later.
kind: contract
area: personal-injury
when: A client is hurt, has no insurance or not enough, and needs care before the case ends.
not: The client has health insurance that would pay. Use it: it's usually cheaper for them.
sign: The client, the lawyer and the provider.
state: Florida | makes the letter, and what the bills would have cost under insurance, open to the other side in a lawsuit.
state: Some states | have their own lien laws for hospitals, with forms and deadlines. This letter doesn't replace them.
law: Florida's rule on what a jury hears about these bills | Fla. Stat. § 768.0427 | https://m.flsenate.gov/Statutes/768.0427
law: Holding money that others have a claim to | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
q: What if the case is lost? | The client still owes the bill. Tell them so in person, before they sign. It's the part people don't hear.
q: Can the lawyer be made to pay? | Yes, if the settlement comes in and the provider is left out. Put every letter like this on the list you check before paying anything out.
q: Can the bill be cut down later? | Often. Providers take less when a settlement is small. Ask before you split the money, and get it in writing.
with: contingency-fee-agreement, letter-of-representation, hipaa-authorization, settlement-authority-letter
---
@ Who
client: Client, the patient | Marisol Vega
firm: Law firm | Fuentes Law, PLLC
firm_address: Its address and email | 915 East 6th Street, Austin, TX 78702, lena@fuenteslaw.example | long
doctor: Provider | Barton Creek Orthopedics, PA
doctor_address: Provider's address and email | 2700 Bee Cave Road, Austin, TX 78746, billing@bcortho.example | long
date: Date | 2027-01-22 | date
@ The care
hurt: The injury and its date | a broken wrist from a fall on October 3, 2026
care: What care is covered | visits, X-rays, one operation on the left wrist and up to 20 sessions of therapy | long
most: Most the bills can come to without asking | 28000 | money
rates: How the bills are priced | at no more than the provider usually accepts from private insurers
---
# Letter of protection
**{doctor}** (the **"Provider"**), of {doctor_address}, will treat **{client}** (the **"Patient"**) now for {hurt}, and wait to be paid. **{firm}** (the **"Firm"**), of {firm_address}, represents the Patient. This starts on {date}.
## The care {#care}
a) This covers {care}, for that injury only.
b) The bills are priced {rates}, and won't pass {most} without the Patient's and the Firm's written yes.
c) The Provider decides on the care, and the Patient agrees to it. The Firm has no say in it.
> Agree on the price first. A bill at three times what insurers pay hurts the client twice: in the settlement, and in front of a jury.
## Being paid {#paid}
a) If the Patient gets money for this injury, by a settlement or a judgment, **the Firm will pay the Provider's bill from it before it pays the Patient.**
b) The Firm's fees and costs, and liens that the law puts first, are paid before the Provider.
c) If there isn't enough for everyone, the Provider will talk in good faith about taking less.
d) If anyone disputes the bill, the Firm keeps the disputed part in its trust account until it's settled.
## The Patient still owes it {#owes}
**The Patient owes these bills whether or not the case is won.** If it's lost, or brings too little, the Provider will offer a payment plan before it does anything else. The Patient has been told this, and had time to ask about using health insurance instead.
> Say this out loud to your client. Then have them put their initials next to it.
## While the case goes on {#waiting}
a) The Provider won't bill the Patient, charge interest, send the account to a collector or report it to a credit bureau until the case ends, or for two years.
b) It will send the Firm records and bills within 10 days of being asked.
c) The Firm will answer when the Provider asks how the case is going, without giving away anything private, and will say within 10 days if it stops representing the Patient.
## The Firm's part {#firm}
The Firm promises only to pay from money it receives for the Patient. It doesn't guarantee the bill. If the Patient changes lawyers, the Firm will pass this letter to the new one.
+general
+law Texas | the state courts in Travis County, Texas
+sign patient | {client}
+sign law_firm | {firm} | by
+sign provider | {doctor} | by
`;
