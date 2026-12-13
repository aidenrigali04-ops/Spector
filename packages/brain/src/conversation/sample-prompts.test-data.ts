/**
 * The owner's sample prompts (2026-12-08, Quick, each in a fresh chat), reconstructed in full, with the route the
 * router gave each in production. Test data only: the route guard tests and the conversation eval cases use them.
 */
export const SAMPLE_PROMPTS = {
  crossExam: `Based on this witness statement, generate 15 targeted cross-examination questions that test the witness's timeline, perception and possible bias. "I left the office at about 6:00 pm. It was already dark and raining hard. I walked down Main Street toward the parking garage and saw a blue sedan run the red light at the corner of Main and 3rd. It hit the cyclist, who was in the crosswalk. I was about 50 feet away. I called 911 right away and stayed until the police arrived."`,
  deposition: `Summarize the following deposition transcript in five bullet points for the trial team, and flag any admissions.
Q: Where were you on the night of March 3?
A: I was at the warehouse until about 9.
Q: Did anyone else have keys to the loading dock?
A: Only me and the night manager, Mr. Ortiz.
Q: Did you check the dock door before you left?
A: I think so. I usually do, but I can't say for certain that night.
Q: Was the alarm set when you left?
A: I don't remember setting it.`,
  leaseVersions: `Compare Version A and Version B of this lease clause and explain which one favors the tenant and why.
Version A: The Tenant shall maintain the Premises in good repair and shall be responsible for all repairs, including structural repairs, regardless of cause.
Version B: The Tenant shall maintain the interior of the Premises in good repair, ordinary wear and tear excepted. The Landlord shall be responsible for structural repairs and repairs to building systems, except those caused by the Tenant's negligence.`,
  redactedFacts: `Review this redacted fact pattern and identify the employment claims [Employee A] may have under California law. "[Employee A] worked as a warehouse lead for [Company B] for six years. After [Employee A] reported unpaid overtime to HR in January, [Employee A]'s shifts were cut by half and [Employee A] was terminated in March for alleged tardiness that had never been raised before."`,
  indemnity: `Act as a senior commercial attorney in New York. Review the following indemnification clause from the perspective of the Buyer and suggest revisions that protect the Buyer. "Vendor shall indemnify Buyer only for third-party claims arising from Vendor's gross negligence or willful misconduct, and Vendor's total liability under this Agreement shall not exceed the fees paid in the three months preceding the claim."`,
  opposingCounsel: `Act as opposing counsel in a breach of contract dispute. Based on these facts, what are the three strongest arguments the defendant can make? Facts: The buyer ordered 500 custom valves for delivery by June 1. The seller delivered 300 valves on June 10 and the rest on June 28. The buyer accepted both deliveries without objection, used the valves in production, and then refused to pay the final invoice, claiming the delays cost it a major customer.`,
  nda: `Draft a mutual non-disclosure agreement between two technology companies exploring a joint venture. Include definitions, the obligations of each party, exclusions, the term, the return of materials, remedies, and survival of obligations after termination.`,
  redline: `Redline this clause so it is fair to both parties: "Either party may terminate this Agreement at any time for any reason, and the Customer shall pay all fees for the remainder of the term upon termination."`,
  forceMajeure: `Explain a standard force majeure clause in plain language for a client who is not a lawyer.`,
  clientEmail: `Write a short email to a client explaining that their hearing has been moved from May 4 to May 18 and what they need to do before then.`,
  demandLetter: `Draft a demand letter to a tenant who is two months behind on rent, giving them 14 days to pay before we file for eviction.`,
} as const;
