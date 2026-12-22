import { AnalysisMark, DocumentMark, SignatureMark, CrmMark, PortalMark } from './marks'

export const workflows = [
  {
    id: 'analysis',
    name: 'Document analysis',
    short: 'Analysis',
    icon: AnalysisMark,
    tour: 'Select a finding to see the exact words in the agreement. You can also ask about a specific term.',
  },
  {
    id: 'draft',
    name: 'Drafting',
    short: 'Drafting',
    icon: DocumentMark,
    tour: 'Compare the proposed language with the original. Edit the clause or accept the change to update the working copy.',
  },
  {
    id: 'sign',
    name: 'Signature',
    short: 'Signature',
    icon: SignatureMark,
    tour: 'Try the signing sequence for both parties. These are simulated signatures on a fictional agreement.',
  },
  {
    id: 'client',
    name: 'CRM',
    short: 'CRM',
    icon: CrmMark,
    tour: 'Check the client record for the latest document, signing status, and matter activity.',
  },
  {
    id: 'portal',
    name: 'Client Portal',
    short: 'Portal',
    icon: PortalMark,
    tour: 'Switch to Avery’s view. Open a shared document, check the next step, or send a sample message to the firm.',
  },
] as const
export type Mode = (typeof workflows)[number]['id']

export const clauses = [
  {
    title: 'Limitation of Liability',
    issue: 'Uncapped liability',
    level: 'High',
    lead: 'The Client’s liability under this Agreement ',
    source: 'shall be unlimited, including liability for indirect and consequential damages.',
    finding:
      'Meridian has no cap on damages, including indirect losses. The draft proposes a mutual cap tied to fees paid.',
    proposal:
      'Each party’s total liability under this Agreement shall be limited to the fees paid in the preceding twelve months. Neither party shall be liable for indirect or consequential damages.',
  },
  {
    title: 'Termination',
    issue: 'One-sided termination',
    level: 'Medium',
    lead: 'The Provider may ',
    source:
      'terminate this Agreement at any time upon ten days’ written notice. The Client has no corresponding right.',
    finding:
      'Only Atlas can terminate on notice. The draft gives both parties the same right with 30 days’ notice.',
    proposal: 'Either party may terminate this Agreement upon thirty days’ written notice to the other party.',
  },
  {
    title: 'Term and Renewal',
    issue: 'Automatic renewal',
    level: 'Medium',
    lead: 'After the initial twelve-month term, this Agreement ',
    source:
      'renews for successive one-year terms unless written notice is given at least ninety days before expiration.',
    finding:
      'Meridian must give 90 days’ notice to avoid a new term. The draft requires written agreement to renew.',
    proposal:
      'This Agreement expires after twelve months and may be renewed by mutual written agreement of the parties.',
  },
]
export const introduction =
  'This Master Services Agreement (“Agreement”) is entered into as of June 1, 2026, by and between Meridian Labs, Inc. (“Client”) and Atlas Design LLC (“Provider”).'
export const scope =
  'The Provider shall provide design and consulting services to the Client as set forth in the attached Statement of Work.'
export const fees =
  'The Client shall pay the Provider $8,000 per month. Payment is due within thirty days of receipt of each invoice.'
export const fileName = 'Master Services Agreement'
export const original = (i: number) => clauses[i].lead + clauses[i].source
export const people = [
  { name: 'Avery Chen', company: 'Meridian Labs, Inc.', role: 'General Counsel' },
  { name: 'Theo Brooks', company: 'Atlas Design LLC', role: 'Managing Director' },
]
export const recents = [
  { label: 'Meridian contract review', mode: 'analysis' },
  { label: 'Liability clause revision', mode: 'draft' },
  { label: 'MSA signing status', mode: 'sign' },
] as const
export const questions = [
  'Summarize this agreement',
  'What are the payment terms?',
  'Which clause limits liability?',
  'When does the agreement renew?',
  'Who can terminate the agreement?',
  'Who needs to sign?',
]

export type Answer = { text: string; ref?: number; action?: Mode }
export function answerFor(question: string, edits: string[], signed: number): Answer {
  const q = question.toLowerCase()
  const idx = /terminat|cancel|notice|exit|end the|§\s*3/.test(q)
    ? 1
    : /renew|expir|term of|duration|§\s*4/.test(q)
      ? 2
      : /liabil|damages|cap|§\s*2/.test(q)
        ? 0
        : -1
  if (/draft|redline|revise|rewrite|reword|amend/.test(q))
    return {
      text: 'You can review the proposed revisions in Drafting. Select a clause to edit the language before accepting it.',
      ref: idx === -1 ? undefined : idx + 2,
      action: 'draft',
    }
  if (idx !== -1)
    return {
      text: edits[idx]
        ? 'Your working copy of section ' + (idx + 2) + ' reads “' + edits[idx] + '”'
        : clauses[idx].finding,
      ref: idx + 2,
    }
  if (/fee|pay|cost|price|bill|invoice|money|how much|§\s*5/.test(q)) return { text: fees, ref: 5 }
  if (/sign|send|execut/.test(q))
    return {
      text: [
        'Avery Chen signs for Meridian Labs first, followed by Theo Brooks for Atlas Design.',
        'Avery has signed. Theo Brooks is next in the signing order.',
        'Both parties have signed the sample agreement.',
      ][signed],
      action: 'sign',
    }
  if (/risk|review|issues|analy|flag|concern|problem/.test(q))
    return {
      text: 'The original agreement leaves liability uncapped, gives only Atlas the right to terminate on notice, and renews automatically. The first issue is in section 2.',
      ref: 2,
    }
  if (/client|matter|contact|avery/.test(q))
    return {
      text: 'Meridian Labs, Inc. is the client. Avery Chen, General Counsel, is the contact for this matter.',
      action: 'client',
    }
  if (/summar|about|overview|who|service|parties|date|scope|§\s*1/.test(q))
    return {
      text: 'Meridian Labs engaged Atlas Design for design and consulting services starting June 1, 2026. The fee is $8,000 a month for an initial term of twelve months.',
      ref: 1,
    }
  return {
    text: 'This demo can answer questions about the sample agreement. Try asking about fees, liability, termination, renewal, or signatures.',
  }
}
