export default String.raw`
slug: ai-training-data-license
title: AI *training data* license
name: AI training data license
also: data license agreement, dataset license, machine learning data license, content license for AI training
use: Lets a company train AI on your writing, pictures, sound or data, for a price and within limits you set.
kind: contract
area: intellectual-property
when: An AI company wants to train on your archive, photos, recordings or records.
when: You're building a model and want data you can prove you had the right to use.
not: The data is about people and they haven't agreed. Solve that first, or don't license it.
sign: Whoever owns the rights signs, and someone with authority signs for the company.
state: California | asks companies that offer generative AI to the public to post a summary of the data they trained on, and whether it was bought or licensed.
law: Where U.S. copyright law stands on AI training | U.S. Copyright Office, Copyright and Artificial Intelligence | https://www.copyright.gov/ai/
law: What a copyright owner controls | 17 U.S.C. § 106 | https://www.law.cornell.edu/uscode/text/17/106
q: Do AI companies need a license at all? | Courts are still working that out, case by case. A license settles it between the two of you, and it gives the company clean records to show others.
q: Can I take my work back out later? | You can stop new training. Taking something out of a model that's already trained is rarely possible, which is why this agreement makes the price and the limits clear before anything is handed over.
q: What should I charge? | Look at how hard it would be to replace, how much there is, and whether others can license it too. An exclusive deal should cost several times more.
with: copyright-license, data-processing-agreement, ai-voice-consent
---
@ Who
owner: Owner of the material | High Plains Birding Archive
owner_address: Owner's address | 14 Museum Way, Chadron, NE 69337 | long
company: AI company | Warbler Labs, Inc.
company_address: AI company's address | 901 Mission Bend, Austin, TX 78704 | long
date: Start date | 2027-03-15 | date
@ The material
material: What it is | 62,000 labeled recordings of birdsong made between 1974 and 2020 | long
form: How it's handed over | audio files with a spreadsheet of species, places and dates | long
model: What will be trained on it | models that recognize birds by their sound | long
@ The deal
exclusive? Can the owner license it to others? | *yes: Yes | no: No, not for this purpose
length? How long training is allowed | *years: For a number of years | good: For good
years: Years of training | 3 | number
fee: Price | 85000 | money
credit: How the owner is credited | Recordings from the High Plains Birding Archive
cap: The most either side can owe | twice the price paid under this agreement | long
---
# AI training data license
This agreement starts on {date}. It is between **{owner}** of {owner_address} (the **"Owner"**) and **{company}** of {company_address} (the **"Company"**).
## The material {#material}
The Owner will give the Company {material} (the **"Material"**), as {form}, within 15 days after the first payment.
## What the Company may do {#license}
a) The Company may copy, clean, label and study the Material, and use it to train, test and improve {model} (the **"Models"**).
b) This permission {exclusive=yes:isn't exclusive. The Owner can license the Material to anyone else, for any purpose}{exclusive=no:is exclusive for that purpose. While it lasts, the Owner won't license the Material to anyone else for training artificial intelligence, but may use it and license it in every other way}.
c) It lasts {length=years:{years} years from the start date}{length=good:for good, once the price is paid in full}.
d) The Company may keep using and selling Models trained while the permission lasted, for good.
> Name the kind of model. "Any AI, for any use" is worth much more, so it should cost much more.
## What the Company may not do {#limits}
The Company will not:
- give, sell or show the Material itself to anyone, except suppliers who work only for the Company and are bound by this agreement
- train anything other than the Models on it
- offer a Model that hands back the Material, or large parts of it, and will test for that before each release
- use it to copy the voice, face or style of a person in it, or to find out who someone is
- say or suggest that the Owner approves of the Company or its products
> The third point is the one owners worry about most. Ask how the company tests for it.
## Price {#price}
The price is {fee}: half when both parties sign, and half when the Company has checked that the Material is complete, and at the latest 45 days after it arrives.
## Credit and records {#credit}
a) Wherever the Company publishes a list of its training data, it will include "{credit}".
b) The Company will keep a record of which Models were trained on the Material and when, and will share it with the Owner once a year if asked.
## What the Owner promises {#owner-promises}
a) The Owner has the right to license the Material for this purpose. As far as it knows, the Material doesn't infringe anyone's copyright or privacy.
b) Where the Material includes someone's voice, picture or personal details, the Owner has the permissions this use needs, or has told the Company in writing which parts lack them.
c) Beyond that, the Material comes as it is. The Owner doesn't promise that it's complete, accurate or fair to every group.
## What the Company promises {#company-promises}
a) The Company will keep the Material secure and tell the Owner within three days if it leaks.
b) It will follow the laws on artificial intelligence, privacy and copyright that apply to the Models, and answers for what the Models do.
## If something has to come out {#removal}
If the Owner learns that it had no right to license something in the Material, it will tell the Company, which will delete that part within 10 days and leave it out of any later training. The Owner will refund a fair share of the price, or replace it.
+indemnity
+liability
## Ending it {#ending}
a) Either party may end this agreement if the other breaks it seriously and doesn't fix that within 30 days of being told in writing.
b) When it ends or the permission runs out, the Company stops training on the Material, deletes every copy within 30 days, and confirms that in writing.
c) If it ends because the Company broke {#limits}, the Company must also stop offering any Model trained in breach of it.
+disputes Nebraska | the state courts in Dawes County, Nebraska
+general
+sign owner | {owner} | by
+sign company | {company} | by
`;
