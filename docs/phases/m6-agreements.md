# Agreements (modeled on PandaDoc)

Agreements is Spector's own PandaDoc: engagement letters, fee agreements, NDAs and conflict waivers built
from templates, filled from the client record, sent for e-signature and tracked until signed. Every
agreement is filed under a client (and optionally a matter), sits behind that matter's walls, and leaves a
signing record that holds up: who signed, when, from where, with a fingerprint of exactly what they signed.

Plan doc sources: "Agreements (modeled on PandaDoc)" (first version, record, payments, done when), the data
model row ("Envelope, signer, signing field, signature event, completion certificate"), the build decision
("E-signature: built in-house as part of Agreements"), and `/send-for-signature` in the chat's commands.

## Rulings

- **Built in-house, no e-signature vendor.** The legal parts are well defined: intent to sign, consent to
  do business electronically, attribution, an audit trail and tamper evidence (ESIGN Act, UETA).
- **No email provider yet.** Every message an agreement sends (the signing request, reminders, the
  completed copy) goes to a local **outbox**: a table and an Outbox screen that shows each message as the
  recipient would get it, with its signing link. "Copy signing link" works without any email, as
  PandaDoc's *Share via link* does. A real provider plugs in behind the same `send` call at go-live.
- **The AI drives it through the same actions as the UI.** `@spector/core/agreements` lists every action
  (create from a template, add a recipient, place a field, fill a variable, send, remind, void) with its
  input schema. The server runs each one as the signed-in member, under row-level security. The UI calls
  the same server functions, so anything a lawyer can click, the chat can ask for. **Sending, voiding and
  anything that leaves the firm wait for a lawyer's approval:** the AI prepares, a person sends.
- **An agreement is not a Docs document.** It has its own body (the same editor schema, plus fields and
  variables) so it never shows in Docs' lists, and once sent its body is frozen and hashed.
- **Only lawyers send.** Owners, admins and attorneys send, void and remind. Paralegals and staff prepare.
- **Statuses** (PandaDoc's, minus what isn't built): Draft, Sent, Viewed, Completed, Declined, Expired,
  Voided. Approval and payment statuses arrive with their slices.
- **E-sign exclusions are flagged, not hidden.** ESIGN excludes wills, codicils and testamentary trusts,
  adoption, divorce and other family-law matters, court orders and notices, and a few notices (utility
  shut-off, foreclosure and eviction, insurance cancellation, product recalls). Spector flags a document
  that reads like one before it can be sent, and the lawyer decides.

## Built so far (2026-12-14)

Each slice is its own branch and pull request to `main`, in this order. The numbers here are the order
they were built in; the inventory above groups features by PandaDoc's screens, so its slice labels differ.

| Slice | Branch | What it adds | Migration |
|---|---|---|---|
| 1 | `agreements/slice1-foundation` (PR #65) | The list with status tabs and counts, starter templates, create from a template, the action registry | 20261224001000 |
| 2 | `agreements/slice2-editor` | The editor: edit a draft, its variables and recipients, place signer fields, preview it | none |
| 3 | `agreements/slice3-signing` | Send, the outbox, the public signing page, sequential signing, tracking | 20261224002100 |
| 4 | `agreements/slice4-lifecycle` | Remind, void, revert, duplicate, expiry sweep, the signed copy and its certificate | 20261224002200 |
| 5 | `agreements/slice5-templates` | Firm templates with roles, the template editor, the clause library | 20261224002300 |
| 6 | `agreements/slice6-sign-first` | The firm signs in Spector (and can sign first), the "your turn to sign" notification, one rule for whose turn it is | 20261224002400 |
| 7 | `agreements/slice7-in-clients` | Signed agreements on the Clients timeline, an Agreements card on client and matter records, a matter filter | 20261224002500 |
| 8 | `agreements/slice8-reports` | Reports: sent, viewed, signed, time to sign, value, by owner and template; `agreement_report` | none |
| 9 | `agreements/slice9-bulk-send` | Bulk send: one template to several clients; `create_agreements_for_clients` | none |
| 10 | `agreements/slice10-chat-command` | `/send-for-signature` in a member's chat opens New agreement, filed under the chat's client and matter | none |
| 11 | `agreements/slice11-dropdowns` | A dropdown's choices: written beside the text, picked from a list on the signing page, checked when signed; in markup and the chat's `add_agreement_field` | 20261224002700 |
| 12 | `agreements/slice12-system-actor` | What Spector does is Spector's: the sweep's expiries and automatic reminders, and a decline, completion or expiry in the audit log, credited to Spector, not the member whose page load ran the sweep or the sender | 20261224002800 |
| 13 | `agreements/slice13-change-recipient` | Change a recipient once it's sent, without a revert: signatures given stay, the old link closes, the new person gets theirs now or at their turn, the old one is told; a name corrected on the same email keeps the link; `change_agreement_recipient` | 20261224002900 |
| 14 | `agreements/slice14-signature-styles` | The signing dialog as PandaDoc's: a typed signature in one of three hands (script, formal, casual), drawn, or a picture of their own uploaded (its paper taken out, cropped to the ink, kept as a PNG); the hand and the method shown on the page and the signed copy | 20261224003000 |
| 15 | `agreements/slice15-in-person` | Sign in person, as PandaDoc's: a lawyer opens the agreement on their own device for a client at the office whose turn it is (not a colleague, not a CC), through a link of its own that opens for two hours; the signing page says who is hosting and asks for the device back; the emailed link keeps working; the history, the certificate and the audit log say what was done in person and who hosted it; `start_in_person_signing` for the chat | 20261224003100 |
| 16 | `agreements/slice16-access-codes` | Access codes, as PandaDoc's passcode: a lawyer sets a code on a client's link (draft or sent; "Suggest" gives six digits) and tells it to them; the link shows nothing of the agreement until a browser enters it, which keeps it twelve hours in a cookie of that link's own; five wrong tries lock it for fifteen minutes; a new code, a new link or someone else in their place asks again; signing in person doesn't ask; the trail says when it was set, entered and locked, never the code; `set_agreement_access_code` for the chat | 20261224003200 |
| 17 | `agreements/slice17-approvals` | Approval before sending, as PandaDoc's approval workflow: whoever drafts an agreement (a paralegal, say) asks a lawyer who can open it to approve it, with a note; the approver is told in Spector, finds it under Your turn (badged "Your approval") and gets a banner to approve it or ask for changes (saying what); while it waits, or after changes are asked for, Send waits, and the database refuses to send it; an approval is of the text, values and who it goes to as the approver saw them, so a change after it asks again (the title, signing order and message don't); whoever asked, or an owner or admin, can withdraw a request still waiting (asked again after a decision, withdrawing brings that decision back, so it never gets round an answer); an approver who stops being a lawyer who can open it leaves a request only a withdrawal ends; the seeded lease-renewal letter waits on Dana; the trail and the audit log say who asked whom and what they decided (the certificate leaves the firm's review out); `list_agreement_approvers`, `request_agreement_approval`, `decide_agreement_approval` (a lawyer confirms it) and `withdraw_agreement_approval` for the chat | 20261224003300 |
| 18 | `agreements/slice18-signing-page` | The client's signing page, redone around the letter: it starts right under the header, with a panel beside it (a dock under it on a phone) that says who sent it and what for, lists the signer's own fields with the heading each sits under, and keeps one button that always names the next step (Start signing, Add your initials, Add your signature, Finish signing). Agreeing to sign electronically comes first, in the same words, one sentence to a line; on a phone it opens over the letter. Margin tabs number their fields; the hand they initial in carries to their signature; leaving with something filled in asks first; an error shows beside the button. Wherever there's nothing to do (not their turn, declined, withdrawn, expired, signed) the panel says why and who to ask. A client is told who signs, never the firm's approver or who is copied. Spector's starters make a client tick what they acknowledge (the conflict waiver, the conflict clause, the contingency agreement's receipt) | 20261224003400 |
| 19 | `agreements/slice19-document-desk` | The home as a document desk (the owner's C1 design): *Start an agreement* (a blank page, then the templates the firm uses most, each drawn as a page; it folds, and stays folded), *Waiting on you* (what the reader signs, soonest to expire first, then drafts they approve, then drafts sent back to them to change, each saying why and what follows, with one button), and *Recent* as pages or a table. It opens on the reader's own (made, sent or signed by them); *Whole firm* shows everyone's. A search (agreements, clients, matters by name or number, the text) or a status, client or matter filter puts its results first and the rest away, and offers the whole firm's when it looked only in theirs. Blank agreements: `create_agreement` with no template, an empty page with a line each for the client and the firm; nothing goes out until something is written in it | none |
| 20 | `agreements/slice20-outcomes` | Hearing how an agreement ended: whoever owns it, sent it or signs it for the firm gets a notice in Spector when everyone has signed (naming who signed last), when someone declines (quoting why) or when it expires first; never for their own signature, and not after they turn off *Agreements*, a switch of its own in Settings › Notifications. A notice hides with its matter's wall and with the agreement in the trash; taking a declined or expired agreement back to a draft reads it. Agreements expire and reminders come due on the hour for every firm, not only when someone opens Agreements | 20261224003500 |
| 21 | `agreements/slice21-progress` | How far an agreement has gone, above its page (the owner's row E design): the draft, its approval when someone was asked, each place in the signing order (*You sign*, *Marcus signs*, everyone in one step when there's no order), *Files to Clients*, then the copies for whoever is outside the firm; both say it's done only once it is. Each says where it stands (*Gets the link after you*, *Link to pass on*, *Opened 2h ago*, *Expires tomorrow*); a decline, an expiry or a void stops it where it happened. One pure model in core (`signingSteps`) draws it, and numbers each signature box on the firm's own view. A signer's step shows them in Recipients, the filed step opens the client, the copies step opens what's to pass on, including to people who were only copied in. The header says what it's filed under, as links, with its value and expiry. On a narrow screen the page and its panel are one scroll | none |
| 22 | `agreements/slice22-drag-drop` | Rearranging a draft or a template by hand (the owner's row E design): one grip beside the block under the pointer, or the caret's. A heading's grip takes its whole section; a blue line shows where it lands, only between sections, and the signatures stay at the end. Clicked, it's a menu (*Move up* ⌥⇧↑, *Move down* ⌥⇧↓, *Save as clause*, *Delete* with Undo); a phone uses the menu. Sections numbered in order are renumbered, and text that points at a number that changed ("Section 3") is named for the writer to check, never rewritten. *Clauses* is a tab: click one to add it after the caret's section, or drag it onto the page. *Fields* lists what's on the page for each signer, with its place, to jump to; a field let go in the margin goes at that end of the paragraph. The toolbar is one row, undo first, and under 1024px the panel is a sheet under the page. Two actions do the same by a section's name, `move_agreement_section` and `remove_agreement_section`, and a clause or passage added with no place named goes before the signatures, not after. One model in core (`sections.ts`) says what moves, where it may land and what's renumbered; each change is one undo | none |
| 23 | `agreements/slice23-ai-button` | Spector beside an agreement, behind an *AI* button (the owner's row E design): pressed, or ⌘J, it takes the tools' place at the same width, so the page doesn't move sideways, and the progress strip folds into a chip in the header (a small bar, *Step 2 of 6 · You approve*, the steps in a list). Closed, everything is back where it was, the keyboard too; the address keeps it open (`?ai=1`); under 1024px it covers the page. From the record, with no model: who made it, the step it's on, what's left before it can be sent, each with a way to put it right (*Fill it in* lands on the value), and links waiting to be passed on. Where the firm's chat is on, questions about it: each carries the agreement in plain text as it reads at that moment (`agreementBrief`: where it stands, who is on it, what's left, its words, with what the signers filled in; never an email, a link or a code), and starts a chat under its matter. With it, a signer beyond the parties the text names (a spouse, a co-owner) signs as themselves: a party of their own, so a field can be placed for them, under the signatures there are; and a field or variable added while one is selected goes after it, never in its place. Waiting for the live AI: edits kept or undone on the page, and a chat that stays linked to its agreement (that one needs a migration). | none |
| 24 | `agreements/slice24-copied-links` | A signed copy for people only copied in: when the last person signs, each person outside the firm who was copied gets a link of their own in the Outbox (`/copy/<token>`). It opens the copy for outsiders (the agreement and who signed it) and nothing else: it can't sign, decline or open the signing page (its hash is kept apart from signing links, in `copy_token_hash`), and it never shows the trail, an address, the firm's approver or anyone else copied. It lasts while the agreement is kept (as a signer's link to the signed copy does) and closes when the agreement goes to the trash; agreements already completed got their links in the migration. `public.agreement_copy` | 20261224004460 |

**Whose turn it is** has one rule, `private.agreement_can_act`: the agreement is open and not past its
expiry, the person signs or approves, their link is open, and no one ahead of them in signing order is
still to sign. The agreement page, the list's "Your turn", the notifications, the chat and signing itself
all read it, and a trigger refuses to open anyone's link out of turn.

**Not built yet, and why:**
- Chat pieces that need the live model: agreement chips in answers, approval cards, and the model drafting
  from `/send-for-signature` (today the command opens the New agreement dialog; nothing here calls a model).
  The actions are ready for it.
- A retainer asked for in the agreement: Slice 29 in [m6-agreements-next.md](m6-agreements-next.md). Fee tables are built (Slice 28).
- Forms (a public link anyone fills and signs).
- Email delivery: links go through the outbox, Copy link and mailto until an email service is added.
- Binding an in-app signing link to the signed-in member: today the link is a bearer token, masked from
  colleagues in the outbox.
- Ending an in-person sitting early: it closes after two hours, when another starts, or when the recipient's
  link changes; an *End* beside it would close it at once. And a view in person within ten minutes of one by
  link is logged once (the signature still says in person).
- An access code's lock doesn't lengthen with repeated lockouts (a code is six characters at least, so about
  twenty guesses an hour can't find it), and a lock carries over a revert. A link whose access code ran out
  mid-signing asks for it again, and what was filled in is filled in again.
- The consent to sign electronically is kept word for word from slice 3 but for one phrase (a copy is saved "from
  this page", as the menu is gone on a desktop). A lawyer should read it before a firm relies on it.
- What a signer fills in is kept only in their open page until they finish; the page asks before they leave it
  by a link, a reload or closing it. The browser's own Back, for someone at the firm signing in Spector, doesn't ask.
- A client isn't told who at the firm approves or is copied, by who is at the firm now: someone who approved and
  has since left is shown to them by name.
- A copy link is a bearer link, like a signing link, and doesn't expire on its own; it isn't logged when opened, so the copies
  step can't say *Opened*. Someone copied in at the firm's own address reads the agreement in Spector and gets none.
- The desk draws the 40 most recent as pages and lists 200 as a table; past that, search or filter. Grid or table is
  kept in the address, not remembered for next time (as Docs' home).
- A draft waiting on an approver who has since left, or is no longer a lawyer, is on nobody's desk: whoever asked sees
  "Waiting for approval" on its card, and withdraws the request on its page to ask someone else.
- A notice says how an agreement ended, not each step on the way: one signature of two, or a first view, shows on the
  desk and the agreement's page only. Approvers asked before sending aren't told how it ended unless it's theirs too.
- Approval is asked for per agreement; a firm-wide rule ("drafts over $10,000 need a partner") would make it
  required. While a request waits the draft can still be edited (PandaDoc locks it); the approver's answer is
  bound to what their page showed, so an edit in between is refused and they look again. One approver at a time.

## PandaDoc, inventoried

What PandaDoc has, sized, and the slice that builds it. *Later* means after this module's slices.

### Documents list (Slice 1)
- Documents home: status list with counts (All, Draft, Sent, Viewed, Completed, Declined, Expired,
  Voided), search, owner and client filters, sort. **S–M** (since slice 19 a document desk, its statuses in a menu)
- Table: name with client and matter, status pill, recipients (avatars with each one's state), value,
  owner, last activity ("Viewed 2h ago"). Row menu: open, copy link, duplicate, delete. **M**
- Bulk select: delete, change owner. **S** (delete in Slice 1, owner later)
- Folders. **Later** (clients and matters are the folders)

### Create (Slice 1)
- New document: template gallery with search and categories, blank document. **M**
- File under a client and matter first (the wall). **S**
- Variables filled from the client record, the matter, the firm and the lawyer. **M**
- Upload a PDF or Word file. **Later** (needs the Docs Word round trip)

### Editor (Slice 2)
- Canvas with the Docs editor's formatting, page setup and toolbar. **L**
- Right panel tabs: Recipients, Fields, Variables, Settings, History. **M**
- Recipients: signer, approver or CC; signing order on or off, drag to reorder; a colour each. **M**
- Fields: Signature, Initials, Date signed, Name, Email, Text, Checkbox, Dropdown; each assigned to a
  recipient and coloured as theirs; required or optional; click to place, drag to move. A dropdown's choices
  (up to 25) are written in its settings: Enter adds one, ⌥↑ / ⌥↓ reorder, a repeat is flagged. **L**
- Variables panel: every `[Client.Name]` token, filled or not, edited in place. **S**
- Settings: expiry date, auto-reminders (first after, then every), message and subject. **S**
- E-sign exclusion check, live, as a callout. **S**
- Preview as a recipient. **M**
- Content library: saved clauses inserted as blocks. **Later** (Slice 5)

### Send and sign (Slice 3)
- Send dialog: message and subject, signing order, the recipients' list, *Send by email* (to the
  outbox) or *Copy link*. Lawyer only. **M**
- Outbox screen: each message as the recipient would see it, with its link. **S**
- Public signing page, phone-first, in the firm's brand: consent to sign electronically, a panel of the
  signer's own steps whose one button names the next (slice 18), the signature dialog (Draw, Type with three styles,
  Upload), initials, date filled in, Finish; decline with a reason. **XL**
- Sequential signing: the next signer is sent their request when the one before finishes. **M**
- Tracking: viewed (time, IP, browser), each field, signed, declined; notifications to the owner. **M**

### Completion and after (Slice 4)
- Completion: frozen body + values hashed (SHA-256), certificate of completion (every event with time,
  email, IP), the signed copy filed to the client record. **L**
- Download: the signed copy with its certificate as a print-ready page (PDF from the browser). **M**
- Reminders: send one now, auto-reminders on schedule; expiry. **M**
- Void with a reason, revert a sent one to draft (signatures cleared, recipients told), duplicate. **M**

### Templates and clauses (Slice 5)
- Agreement templates with roles (Client, Firm) instead of people; firm templates; save as template. **L**
- Content library of approved clauses; conditional sections driven by variables. **L**

### The chat and the record (Slice 6)
- `/send-for-signature`, agreement chips in answers that open the preview, an Agreements tab on client
  and matter records, the AI action registry handed to the brain as tools, approval cards. **L**

### Bulk, money and reports (Slice 7)
- Bulk send one template to many clients. **M**
- Fee tables (PandaDoc's pricing table) with totals; a retainer request riding on the envelope, paid
  through M5 Invoicing's provider (fake locally). **L**
- Reports: sent, viewed, completed, time to sign. **M**
- Forms: a public link anyone fills and signs (intake). **M**

### Later
- Reassign to another signer: built (slice 13, "Change" beside a recipient on a sent agreement).
- In-person signing: built (slice 15, "Sign in person" beside the recipient whose turn it is).
- Recipient verification by access code: built (slice 16). By email or SMS code: waits on those services.
- Internal approval before sending: built (slice 17, one approver per request). Rules that require it: later.
  Two edges left as they are: an approver who approves from chat may leave out the fingerprint (the page always
  sends it), and an edit saved in the same instant as Approve can land just after it; both end in a text that
  differs from what was approved, and the send gate catches that ("It changed after X approved it").
- Comments, collect files, notarization, folders, Word and PDF upload.

## Slice 1: the documents list, templates and the data core

**Data** (`20261224001000_agreements.sql`):
- `agreement_templates`: Spector's starters (engagement letter, hourly fee agreement, flat fee agreement,
  contingency fee agreement, mutual NDA, conflict waiver), each with its roles and body.
- `agreements`: client, matter, title, status, body (editor JSON with variable and field nodes),
  variables, value, signing order, expiry, reminders, owner, revision; soft delete. Members edit only a
  draft's own columns; status moves only through functions.
- `agreement_recipients`: name, email, role (signer, approver, CC), order, colour, state. Edited only while
  the agreement is a draft.
- `agreement_events`: the audit trail, append-only, written only by the database.
- Walls: everything reads through the agreement's client and matter (`private.can_see_linked`).

**Core** (`@spector/core/agreements`): statuses and their words, the list query (parse and href), variables
(the keys, filling a body, what's missing), the e-sign exclusion check, and the action registry with
input schemas.

**Server**: list with counts, one agreement, create from a template with variables filled from the record.

**UI**: `/agreements` as PandaDoc's documents list; *New agreement* (template gallery, then client and
matter, then recipients from the client's people); `/agreements/[id]` shows the agreement read-only with
its recipients, status and history until Slice 2 makes it editable.

**Seed**: Marrow & Lisle gets contacts for its clients and six agreements, one in each state that has a
story (completed, viewed, sent, declined, expired, draft), one behind the Ridgeway wall.
