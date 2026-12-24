/*
 * The case a new chat opens with: Coastline's motion to dismiss, in the sample lawsuit. Everything in it is invented.
 * The same pages make the PDF in public/try (`node scripts/build-try-pdf.mjs`), so what Spector quotes is what the
 * file says. It carries no dates, since the rest of the sample is dated from the visitor's own day.
 */
export const CASE_FILE = {
  doc: "motion",
  name: "Coastline motion to dismiss.pdf",
  href: "/try/coastline-motion-to-dismiss.pdf",
  court: "United States District Court, District of Maine",
  caption: "Bellhaven Marine Supply Inc. v. Coastline Freight LLC",
  docket: "Sample case, not a real filing",
  prompt: "Read this motion to dismiss against the supply agreement and show me where it’s weak. What should our opposition say?",
};

export const CASE_PAGES: string[] = [
  `# Defendant’s motion to dismiss

Coastline Freight LLC asks the Court to dismiss the complaint of Bellhaven Marine Supply Inc. for failure to state a claim.

## Introduction

This is a dispute about bronze fittings. Bellhaven ordered 340 crates, took delivery at its Pier 4 warehouse, and now says the fittings were corroded. It wants its money back, and more.

The complaint fails for three reasons. Bellhaven never gave the notice its own agreement requires. It relies on a report by an inspector it hired itself. And it asks for far more than the agreement allows.

## Background

The parties signed a supply agreement for marine-grade fittings at $148 per crate. Coastline delivered 340 crates, and Bellhaven paid $50,320 for them.

Some time later, Bellhaven’s counsel wrote to say the goods were corroded. Coastline did not replace the crates. Bellhaven then filed this suit.`,
  `## Argument

**1. Bellhaven did not give proper notice.**

Section 4 of the agreement requires written notice describing the breach, and thirty days to cure. Coastline does not dispute that it received a letter from Bellhaven’s counsel by email. But the letter did not list the lot numbers of the crates it complained about.

A seller that isn’t told which goods are bad can’t fix them. Without lot numbers, the letter was a complaint and not a notice, and the thirty days never began to run.

**2. The inspection report proves nothing.**

The complaint attaches an inspection report, but the report was prepared by an inspector Bellhaven chose. The report blames salt exposure before delivery. It does not say how the inspector ruled out salt exposure after delivery, at a warehouse that stands on a pier.

The declaration of Coastline’s warehouse manager, filed with this motion, states that every crate left its site in good condition.`,
  `**3. The agreement limits what Bellhaven can recover.**

Even if the complaint stated a claim, the damages it seeks are barred. The parties agreed in Section 5 that “neither party’s liability will exceed the amounts paid under this agreement in the six months before the claim arose.”

That sentence is plain, and it binds both sides. Bellhaven asks for the price of the crates, the cost of replacing them and its lost business. Most of that is over the limit the parties set.

## Conclusion

Coastline asks the Court to dismiss the complaint with prejudice, and to award any other relief it finds just.

Gordon Teague
Teague & Moss
Attorneys for Coastline Freight LLC`,
];
