# Open items

What has been built, what was left unfixed on purpose, and what still has to be done before Spector is more than a demo.

The owner's rule (2026-12-06): a task gets at most two rounds of fixes. If it still doesn't pass review, it is recorded here and work moves on. Nothing here is fixed until the owner gives the green light to optimize and finish.

Keep this file current: add an entry whenever a review finding is left open, and remove one only when its fix has passed review.

## What is built

| Area                                                                              | State                                                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Reading documents (PDF, Word, text)                                               | Built and reviewed                                                       |
| Finding citations and their context                                               | Built and reviewed                                                       |
| Looking cases up (CourtListener, case.law archive)                                | Built and reviewed                                                       |
| Checks: existence, case details, pin cite, quote                                  | Built and reviewed                                                       |
| Checks: support, overruled or questioned                                          | Built and reviewed; never run against live models                        |
| The run pipeline                                                                  | Built and reviewed                                                       |
| Test set and accuracy report                                                      | Built and reviewed; recorded data only                                   |
| Case-name check (Task 10b)                                                        | Built and reviewed (passed on the fourth round)                          |
| Start and stream routes                                                           | Built and reviewed                                                       |
| Live run screen (Task 12)                                                         | Built and reviewed (old look; being restyled)                            |
| New look, layout, composer, modes, status words, results screens                  | Built and reviewed; the new look is the home page                        |
| History of checks, checks at their own address, shared frame and navigation       | Built and reviewed                                                       |
| Sidebar: flat top list, folding Tools, Firm and Recent, account menu              | Built; seen in the browser, covered by the whole-branch review           |
| Shown screens for ten planned modules (sample data under a Preview banner)        | Built; one header, width and pill set across the inner pages             |
| Local firm database, local sign-in, roles, audit log                              | Built and reviewed (local only; refused in production)                   |
| Clients, matters, teams, access levels (open to firm, team only, walled)          | Built and reviewed, database and screens                                 |
| Conversation engine: routing, four-part answer, grounding, every citation checked | Built and reviewed; recorded replies only, never run against live models |
| Stored conversations and chat context behind the wall                             | Built and reviewed                                                       |
| Chat in the app                                                                   | Built and reviewed; recorded replies only                                |
| Free-access dashboard, sign in and create account screens                         | In progress                                                              |

## One project, two services (2026-12-07)

Left over from the review of the Vercel Services change; none blocks the rollout.

- `/api/health` is public and each hit is a billed service request that may wake verify. Cache the verify probe result in process for about 30 s.
- Top-level `regions: ["pdx1"]` may not apply to every service in the `services` model (undocumented). Also set Settings, Functions, Region to pdx1 and check `vercel inspect` on the preview.
- The verify bundle includes `tests/` (about 300 KB). Add `services.verify.functions["main.py"].excludeFiles: "tests/**"` if it grows.
- The worker memory cap (768 MiB address space, two workers) is unmeasured on Linux; the Linux-only cap test has not run yet (CI will run it). If real PDFs are refused as out of memory on a preview, raise the cap or move to the 4 GB function size.
- The install directory (`cd ../..` from `apps/web`) is assumed from the docs; the first preview's build log and the clean-install marker confirm it.
- Forkserver behaviour across a Fluid instance freeze and thaw is untested.

## Case status, part 1: treatment (2026-12-07)

Built on feat/case-treatment; review fix rounds 1 and 2 done. Spec: `docs/superpowers/specs/2026-12-07-case-treatment-design.md`.

- **Eval fixtures (resolved 2026-12-07):** 33 later-opinion texts were recorded with the free CourtListener-only recorder (`pnpm --filter @spector/evals record:cl`, no model calls, 13 s apart, at most 40 requests a run). `pnpm evals` passes: positive control 8 of 10 real green, `treatment.no_treatment_flagged` 0 of 8. 24 texts stay unrecorded (2 positive-control cases and some conversation cases still read "couldn't be checked"); no gate needs them. One request timed out and was skipped; the recorder now skips a slow text instead of stopping.
- The passage reader (`treatmentPassage`, Sonnet at medium effort) has never run against the live model. Its recall and precision gates read "awaiting live run".
- Budget (fix rounds 1 and 2): treatment reads later opinions for the first 3 cases per run that need CourtListener, by position (SPECTOR_TREATMENT_MAX_CASES). A case whose verdict needs no request (a state or unknown court, no CourtListener record) takes no place. Past the cap a case says it wasn't checked and why ("Unchecked", as for a state case), except that a Supreme Court case on the overruled table still shows "Overruled" from the table, without the overruling passage. Treatment may make 2 CourtListener requests per clock minute (SPECTOR_TREATMENT_MINUTE_REQUESTS; past that it waits for the next minute, within the run's wait cap) and 20 per clock hour (SPECTOR_TREATMENT_HOURLY_REQUESTS; past that it stops for the run, without waiting). Its 429 is remembered apart from the other checks' (`cl:blocked-until:treatment`), so it never blocks them. Parked minor: both shares are counted in the source cache by read-then-write, so two runs at once (or two instances, each with its own memory layer in front of the database cache) can go a request or two over. CourtListener's own per-minute limit may be per token, so the other checks' traffic plus treatment's 2 can still reach it.
- Per case: 6 later opinions read (history first, then the most recent and the most cited), 2 flagged passages per opinion, 8 per case, 5 findings shown; up to about 10 CourtListener requests.
- A CourtListener 429 while reading throws away the partial read; the run waits (up to the wait cap) and reads the case again.
- In the eval fixtures, the "most cited" and "history" searches are derived from the recorded "recent" search, not recorded on their own. The `source_record` negatives are labelled from that same recorded search (older query terms), so `no_treatment_flagged` is partly circular.
- Subsequent history (a reversal on appeal) is found only when the appellate opinion cites the case in CourtListener.
- The Library of Congress table covers the Supreme Court through 2022-06-24. Its overruling passage is found in code; when that opinion's text can't be read, the line links to the overruling case with no passage.
- `findNegativeTreatment` stays in `@spector/sources` for `build-datasets.ts`; the check no longer uses it.
- Chat takes the treatment shortcut only for a short question about a named or cited case's status (it starts like a question or ends with "?", and asks for no work such as a draft, summary or explanation). Everything else goes to the router. The case is resolved only from a full citation or a full name that matches one case (and the year, when given); two or more matches ask which one.
- Parked minor: the positive control passes at exactly 8 of 10 real cases green, the gate's minimum. 24 later-opinion texts stay unrecorded; one more unrecorded text, or a CourtListener change on re-recording, fails it. Recording the rest (`record:cl`, about 2 runs an hour apart) would add margin.
- Parked minor: a short question about the client's own case ("Was Johnson v. Acme reversed?") still goes to a CourtListener name search, and a name that matches one case among the top results is taken even if a better-known case was not returned. The answer names the case and citation it resolved.
- Parked minor: fix round 1's diff mixes formatting-only rewraps (courtlistener.ts, stages.ts, pipeline.ts, tests) with the real changes.
- Migration: `20261223001300_fact_sources.sql` (renamed from 20261211000000 and edited after its first commit). It must never have been applied to a hosted or shared database under the old name; if it was, `add column` fails. Confirm before merge.

### Add to client context

- With no matter open (a chat outside a matter, a check not filed to one), selecting text offers nothing (decided 2026-12-07). A client-level record without a matter is parked: chat context reads matter facts only.
- The source link is checked by kind (CourtListener https for a case; `/checks/<run id>` or `/chats/<uuid>`), and the text is checked on the server against that source. Not found word for word, or a source that can't be read (including the overruled-decisions table's link, which names no opinion), it is kept as the member's note ("Note on …", no quote).
- A selection that runs across parts of a chat answer with headings between them isn't found word for word, so it is kept as a note.
- Parked minor: the fact sheet shows a fact's source only through its "From …" or "Note on …" label; the link itself isn't shown.
- The treatment passages in the shared report page (`/checks/<id>/report`) offer nothing: that page has no matter in hand.
- A selection is limited to the fact sheet's 1,000 characters; a longer one is refused with "Select 1,000 characters or fewer."
- Parked minor: provenance on insert is still self-asserted through the Data API. A member session can insert `source_*` and `source_quote` directly (RLS checks only `approved_by` and the wall), so the server's text check binds only the server action. Who, when and the wall stay server-set. A stricter fix needs a server-only insert path (not a new callable function, because of the PG17 rule).
- Parked minor: a saved quote's title isn't checked against its link ("From X" can sit on a link to case Y).
- Parked minor: no per-user limit. Add to client context fetches the opinion text from CourtListener (uncached, in the `api` group) for any cluster id in a valid CourtListener link. A member can spend the shared allowance, and its 429 sets the block the existence checks read. Fix: read only the cache, or use the treatment group, or cap requests per user.
- Not seen in a browser (owner, 2026-12-07: tests and the gate are enough). Shift and the arrow keys select text only where the browser allows a caret (after a click, or with caret browsing on).

## Sign-in with password and code (2026-12-07)

Left over from the review of the sign-in change (lane I).

- Correction (fix round 1): the earlier note here said the code step can't be reached by probing. That held for sign-in, not for the reset page, where anyone can send a code to any email and then try codes. Now: every code answer is padded to at least 700 ms; the reset page allows 5 wrong codes per email until a new code is sent and 20 a day; the sign-in code step allows 10 wrong codes per email in 15 minutes; codes are 8 digits. A slow Supabase answer can still run past the padding.
- Bot check on the reset page's send step (Vercel BotID) is parked: it works on Vercel without a dashboard change (Basic mode), but needs the new `botid` dependency, `withBotId` in `apps/web/next.config.ts` and an `instrumentation-client.ts` with `initBotId({ protect: [{ path: "/sign-in/password", method: "POST" }] })`, all outside the sign-in lane's files. Then call `checkBotId()` first in `sendPasswordCode` and `resendPasswordCode` and answer a bot with the same copy as a send. Until then the send step is limited per address (20 an hour, IPv6 per /64) and per email (6 an hour), plus Supabase's own send limits.
- The signed "password passed" cookie is good for 10 minutes and isn't single-use; it only reaches the code step, which is limited by wrong codes per email.
- A send's answer time is padded to 1.5 s; a mail server slower than that can still show that an email has an account.
- Setting a password from an email alone is a way in for anyone who can read that email (as with any reset). A notice to the person when their password changes is not sent.
- Spector's attempt windows are fixed (15 minutes, an hour, a day), so up to twice a limit can land across a window's edge.
- Supabase's own per-address limits count the visitor only with `SUPABASE_SECRET_KEY` set and IP address forwarding on in Supabase; without them, Supabase counts the server's address for every visitor and Spector's limits are the only per-visitor ones.
- A check moved from a visitor to a member on sign-in (local "Sign in as" does this) doesn't happen with real sign-in yet.

## Team invites (2026-12-07)

Settings, Team (`/settings/members`): owners and admins invite people, change roles, resend or cancel an invite, and remove people. An invite (`member_invites`) that made the person's account (Supabase Auth's Invite email, no link; they set a password at `/sign-in/password`) becomes a membership at their first sign-in, if it is under 7 days old and its sender may still grant the role; joining never blocks a sign-in. Migration `20261210000000_team_invites.sql`. Fix rounds 1 and 2 done (mail kept on removal; one answer for new and existing accounts; removed people lose their audit rows and mail; target row locked; account deletion leaves no dangling ids; stale invites don't join; existing accounts never join silently). Left open after the last round:

- **Accepting an invite (existing accounts).** An invite to an email that already had an account never becomes a membership: the person must accept, and the Join and Decline screen (a banner in the shell and on the no-firm page, with `accept`/`decline` calls that write the membership or delete the invite and log both) isn't built. Until it is, inviting an existing account does nothing visible to them, and the Team screen lists them as Invited.
- An invite that is too old, or whose sender has since lost the right to grant it, stays listed as Invited and doesn't join; renewing it (Resend) makes it count from now, as from whoever renewed it. The screen doesn't mark it expired.
- The existing-account path makes no Supabase call, so response time and the absence of an email still tell a careful inviter that an account existed.

- Owner steps: apply `20261210000000` to the hosted database, and make sure `SUPABASE_SECRET_KEY` (`sb_secret_...`) is set for the web service on Vercel (production and preview). Without it the Team screen says invites aren't set up; role changes and removals still work.
- Not yet run against a real Supabase project: joining relies on Supabase writing `auth.users.last_sign_in_at` at sign-in (the trigger `on_auth_user_signed_in`), and resending on Supabase sending the Invite email again to an unconfirmed account.
- Someone who already has an account gets no email when invited or renewed (Supabase can't invite an existing account). The screen and the audit log say "Invited" and "Renewed the invite", which hold either way. A Spector notice email would close this.
- Owners can now make, change and remove owners from the Team screen (the old roster policy forbade any owner change through the API). Admins still can't touch an owner, but can make other admins. A firm always keeps one owner.
- The last-owner race and the locked-row checks are tested in one connection only (PGlite); two real concurrent sessions are not tested.
- A removed member's open tasks stay assigned to them (shown as a former member) until someone reassigns them; matters they lead, clients they are responsible for and their mailbox keep their name. Whether removal should hand open tasks or the mailbox to someone is the owner's call. Deleting such an account (offboarding or erasure through Supabase) is refused while its tasks or mailbox exist; nullable references are cleared. Nobody at the firm can read a removed member's filed mail through the app until the mailbox is given to someone (Phase 3).
- A record can name a member at the moment they are removed (the check waits for the write, then the removal goes ahead).
- A cancelled invite deletes the account only if it never signed in and is in or invited to no firm; that can also be an account made some other way that was never used.
- The resend limit is per firm and account; cancelling and inviting again starts a new count, and there is no per-email cap across firms. The firm's daily count is used even when the inviter's hourly limit then refuses.
- Resending emails first and logs after: if the person joins in between, the email went out and isn't logged.
- Deleting an unused invite account holds a database transaction open across Supabase's delete call (fine at this volume).
- Local development can't send invites at all (no Supabase Auth). The migration adds `last_sign_in_at` to the local stand-in for `auth.users`; "Sign in as" doesn't set it.
- The migration replaces `private.audit_membership` (20261209000100) and rewrites `audit_select` (20261206100200), `mailboxes_select_own`, `private.owns_mailbox` and `private.owns_thread` (20261209000100). It turns every foreign key to `workspace_members` that refused a delete, and the mailboxes' cascading one, into a check on write plus a key to the account, found in the catalog. If the 20261209 migrations change again, re-run the db tests.

## Wired what already existed (C1, 2026-12-07)

A matter record's Chat starts the home composer with the matter as a chip, so the question opens a chat bound to it (`/api/chats` with `matterId`) and its fact proposals show. A finished answer has Good answer and Bad answer buttons (`/api/chats/<id>/feedback`). ⌘K finds chats (by title), clients and matters (`/api/crm/clients/search`, new `/api/crm/matters/search`). `/api/crm/*` answers a visitor 401 JSON. `/settings` redirects from the config. `/internal/design` is for owners and admins in production. The rail's Calendar logo shows today's date. The unreachable sample preview tabs, sample Share popover, `PLACEMENTS`, `MattersTable`, `lib/sample-data.ts`, the old client screens and `createMatterAction` are gone. Left open:

- **A client's Chat isn't bound to the client.** It starts the composer with "About <client>: "; a chat can be bound to a matter only (`conversations` has no client column). Binding a chat to a client needs a migration.
- Feedback is a thumbs up or down only. The route also takes a reason and a sentence index; there's no control for them, and a rating can't be changed or withdrawn from the screen (pressing the other one adds a second row).
- ⌘K searches the titles of the member's latest 50 chats, in the browser; older chats and chat text aren't searched (no chat search route).
- `/internal/design` in production: a visitor or non-admin gets the not-found page from inside a Suspense boundary, so the status may be 200 with not-found content rather than a 404.
- The rail's Calendar logo is blank until the page hydrates (the server doesn't know the reader's time zone). Other Calendar logos (⌘K, the Calendar page header) still show the default 7.
- Chat on the client and person previews (`client-preview.tsx`, `person-preview.tsx`) still starts an empty composer, while the client record's Chat starts "About <client>: ".
- Each CRM route checks the session twice (`refuseVisitor`, then `getViewer`): two Supabase round-trips per request with real sign-in, and ⌘K sends two searches per pause. `findMatters` also counts rows it then cuts to 8. Latency only.
- ⌘K's found records arrive about 150 ms after typing stops and go above the commands while the highlight stays on the first row, so Enter pressed just then can open a chat instead of the command that was highlighted.
- A blank or wildcard-only ⌘K search asks for nothing and `findMatters` answers it with nothing; `*` inside a longer term matches literally. The clients picker route itself still reads `*` as "everything".

## Parked: did not pass review within the limit

_(None yet.)_

## Never tested live

These work on recorded data only. Each needs a real run before anyone relies on it.

- Real model calls for the support and treatment checks, including whether the token limits leave room for thinking.
- The live CourtListener API under its rate limits, and a real wait-and-retry.
- Vercel's hosted runtime: a durable sleep, a step retried after a write, more than one server instance.
- A real browser on a slow run: refresh mid-run, a dropped connection, Safari.
- The accuracy numbers themselves. They come from fixtures built from the same sources the engine reads. A paid live run (needs the owner's yes) gives the real baseline.
- Whether CourtListener treats a page inside a case as that case in general; seen once, never measured.

## Known weaknesses left in place

### Could show a real citation as red or amber

- A brief's name that is longer than the source's ("State of Ohio v. Smith" against a source named "State v. Smith") reads red.
- "Smith v. Jones. Brown, 347 U.S. 483": a bare short name after a sentence end reads red against Brown v. Board.
- Short forms that drop a party's first word ("Univ. of Cal. v. Bakke" for "Regents of the University of California v. Bakke") read red.
- A Supreme Court case cited only by S. Ct. or L. Ed., with no U.S. cite found, is amber for treatment.
- Early Supreme Court reporters (Wall., Cranch) are not recognized as federal; treatment is skipped.
- A state case the case.law archive doesn't hold, with no court named, says "Couldn't tell which court decided this case".
- The fabricated Mata citation to "Hyatt" shows amber, not red, because CourtListener answers "ambiguous".
- Initials written with spaces in the source ("Chevron U. S. A.", "J. L. Fulton Co.") read red against the usual unspaced form. The reviewer's first pick to fix.
- "R.R." or "Ry." in a brief against a source that prints "R. Co." reads red.
- Abbreviations the rule doesn't read: "P'ship", "Emps.'", and place initials such as "L.A.", "S.F.", "V.I.".
- A bare short name with a lead-in the extractor glued on ("Under Miranda", "Compare Chevron") reads red; so does "as in Brown" before a bare name.
- A short form that drops a party's first word ("Wrigley" for "William Wrigley, Jr., Co.") reads red.
- A correct name followed by a capitalised word before the citation ("Roe v. Wade, the Court held, 410 U.S. 113") is not compared, so the name result is amber rather than green.
- The reviewer estimates all name-check false reds together at 1-2% of real citations. That is an estimate; the test set has no abbreviated-name cases to measure it.
- Star-page, paragraph and footnote pin cites are not checked.
- A quote that runs from the text into a footnote is amber.
- Hyphenated line breaks in PDFs are not rejoined; a quote across one may not match.
- Reporter abbreviations before digits or capitals ("Mich. App.", "Wash. 2d") can split a sentence and shorten the proposition.
- A short standalone quote (under four words of proposition) is not checked.

### Could let a wrong name pass (each needs the wrong case to share the cited volume and page)

- A clause that names another case with a noun after it ("Smith v. Jones, as the court held in the Brown decision, 410 U.S. 113") is not compared at all; the name check is skipped and the result rests on year and court.
- Party order is ignored on purpose ("Katz v. United States" matches "United States v. Katz"), because captions flip on appeal.
- A bare name matches either party ("Brown, 410 U.S. 113" matches "Smith v. Brown").
- An abbreviation matches any word with the same letters in order: "Gen. Elec." against "Generic Electric", "Bus." against "Bush", "Nat'l" against "Natural".
- A plaintiff suffix right after an abbreviation passes: "Gen. Elec. Co. v. Smith" against "Electric Co. v. Smith".
- Subset matching: "Johnson v. Smith" against "Johnson & Johnson v. Smith"; "New York v. United States" against "New York Times Co. v. United States".
- Acronym collisions: "NLRB" against any party whose initials spell it.
- A one-party name ("Roe") matches any case with that party.
- The same surname with a different first name ("Joe Smith" against "Linda Smith").

### Checks that are weaker than they look

- The model is not told when an opinion's text was cut at the length limit.
- The treatment search reads at most 10 snippets and says nothing when more exist.
- The overruled table stops at June 2022.
- When the case.law archive finds a case by page, the result is not cross-checked against CourtListener's record.

### New design system

- Windows high-contrast mode: every control gets an outline, and the focused one differs only by colour. Not checked in a real browser.
- The amber status dot on its own fails the 3:1 contrast bar; it must always sit next to its word.
- Base components other than dialogs, sheets, menus and tooltips render unstyled if used outside the new design's wrapper. Nothing checks for that.
- The new typeface is downloaded on old pages that don't use it, until the old look is removed.

### New layout

- A "Recent" entry isn't marked when its check is no longer available, and it keeps its finished-looking summary.
- Files and pasted text for this session's checks stay in memory until the page closes (up to 4 MB each).
- Starting a check switches the preview to the Steps tab even if you were reading Sources or Document.
- The resize edge's touch area overlaps the header's panel button by a few pixels.
- If a content security policy is added later, the small script that prevents the sidebar jump needs to be allowed by it.
- A custom widget inside the preview panel must handle Escape itself, or Escape closes the panel.

### Composer

- The composer's hairline edge is about 1.3:1 against the page, under the 3:1 bar for a field's edge. This is the old bar's look, kept at the owner's direction; the shadow and focus halo carry it.
- The input is a text area marked as a combobox for the slash menu, which some screen readers announce oddly.
- The input grows with its text using a CSS feature some browsers lack; there it stays one fixed height and scrolls.
- The status line repeats the mode that the mode chip already shows.
- The greeting follows the clock only by morning, afternoon and evening; at 2am it says "Good morning".
- "Check citations" under the bar only puts a hint in the input; it doesn't start anything.
- Text typed beside a document isn't sent. The bar says so and keeps the text; sending it waits for chat (Phase D).
- One document per check; a second is refused with a message.
- On first page load the mode shows the default for one frame before the saved one.
- In dark mode the empty pips of the Speed and Depth meters are faint.
- Attaching the same file again right after removing it isn't announced a second time to screen readers.
- A leftover slash command ("/cite") stays in the input after sending with a document attached.
- The mode menu's footer note sits inside the menu, where screen readers moving by menu item skip it.
- Not confirmed in a real browser: the focus outline in Windows high-contrast mode, and whether screen readers put a space between "Speed" and "4 of 4".
- One composer test (nothing but the mode is saved to the browser) is slow and timed out once on a busy machine.

### Results screens

- The Sources heading shows the case name as the document cites it; the engine doesn't pass along the source's own name.
- The date and source of the overruled-or-questioned check are read out of the reason's wording ("as of …"), and the citator note on a citation's card is matched by wording too. A structured field from the engine would be safer.
- Citation chips inside the document text are smaller than 44px (allowed for inline targets).
- "Open the report" opens the Document tab; Steps is one tab away.
- After closing the preview with Escape, focus goes to the header's panel button, not back to the chip that opened it.
- No green (Verified) citation has been seen in a browser: the recorded sample data only produces Not found, Mismatch and Needs review. Verified is covered by unit tests only.
- A long opinion passage compared with a short quote could strike through most of the passage.
- The answer card's padding (20px) and the document text's line height sit just off the shared scale.

### After the cleanup

- While reconnecting, a step's icon is still but its word still reads "Running".
- `docs/PLAN.md` still mentions the old prompt pill.
- Reduced motion was checked by reading the CSS, not in a browser with the setting on.
- The phone and tablet passes used narrow frames inside a desktop window, not a real device.

### History of checks

- A check marked "Not finished" because its run data was gone cannot be corrected later if the data comes back. Local data only.
- Each request for the list re-reads the run of every record whose run data is gone.
- A stopped check is recorded, but the live screen does not show "Stopped" until the real stop is built.

### Wording

- Core's summary still prints "checked <date>" for a finished run that has unfinished citations. The web screen hides this; core itself should drop the date.
- Quick mode's hint says "Checks every citation", which overstates it when a run hits its citation limit.
- The test that keeps model names out of user-facing strings checks a hand-kept list of exports; a new string could slip past it.

### Test-harness limits

- The fixture model always answers "supported" except for constructed unsupported cases, so the support logic is not exercised offline.
- Overruled detection is circular offline: labels and engine read the same table.
- The fabricated set is mostly page-shifted real names; only 12 are real hallucinated names (Mata). The court-order set (V7) is not built.
- 163 "page inside another case" fakes were dropped from the set; 16 hand-picked ones are in.
- `--accept-baseline`: adding one case makes a recall drop acceptable; recall can slip one case per run unflagged.
- The 34 wrong-name cases don't include an abbreviated plaintiff, a "… Cases" title or a reversed pair; those are guarded by unit tests only.
- The report still labels the wrong-name, wrong-year and wrong-court measure "Wrong year or court".
- No person with legal training has checked the test labels. The spot-check list is in `packages/evals/reports/latest.md`.
- Two browser tests depend on the day they run, and fail on `main` too: `help-steps.spec.ts` "How do I take notes in a meeting?" (and the meeting-note-to-task one) looks for the sample's "Settlement conference" under **Coming up**, but it's Thursday at 2 pm (`seed-events.ts`), so from Thursday afternoon to Sunday it has passed; `local-invoices.spec.ts:32` counts "18 days past due". Both should take their day from the seed, not the clock (Dec 24).

### Web app and stream

- No sign-in. Anyone who can reach the server can start a check when checks are on. Checks are refused in production until a durable run counter exists.
- The daily run cap counts per server instance, in memory.
- A client that disconnects is not noticed promptly; the stream function runs on until the run ends.
- A very slow write could make a reconnect get "finished" a moment early.
- There is no cancel. Starting a new chat mid-check hides the old run, but it keeps running on the server and counts toward the daily cap.
- If the browser gives up on the stream and the follow-up status request hangs, two reconnects can be scheduled and one connection can be left open. Duplicates are hidden by the seq check.
- Text kept in the composer after "Keep as text" is saved as a draft in the browser's local storage. A pasted brief may be privileged, so this needs a decision.
- An over-limit row reads "Unchecked" and its reason also starts "Unchecked:".
- Check reasons name the data source ("CourtListener isn't available right now").
- The web package has no DOM test setup: focus after Send and the file-size refusal are covered by helper tests and a manual browser pass only.
- Runs are not saved. A refresh works within the session; a server restart loses the run.
- The engine's extraction quirks seen in the UI: a citation's text can start with the previous citation's parenthetical; "Cited for" sometimes repeats the quoted sentence.

### Service and sources

- CourtListener's free limit is 125 requests a day, about five briefs. The bulk-data plan (C12–C15) is not built.
- Look-ups are now remembered between checks on this computer (a cache on disk, 30 days for case text, 7 days for a name search, 24 hours for an overruled-or-questioned search). The disk cache has no size limit; only expired entries are removed.
- The deployed app has no disk, so it remembers look-ups only while a server instance stays warm (about 64 MB). A shared store is still to build.
- A CourtListener limit is remembered (up to an hour) so the app stops spending requests on it. A limit from the case.law archive is not remembered.
- The words of a brief are still sent to CourtListener's citation finder on every check; that request is not cached, by design (it would mean keeping text keyed to a document).
- The document reader refuses an upload over 4 MB before reading it, caps a Word file's unpacked parts (10 MiB each) and text (2 million characters), caps PDF pages and text, and parses each file in a separate process that is killed after 20 seconds. At most four files are parsed at once; a fifth waits 3 seconds, then gets "try again".
- A Word brief near 2 million characters with unusually heavy markup could be refused by the 10 MiB cap. Not seen in practice.
- The reader's memory limit per file applies on Linux only and has been tested with a stand-in, never on a real Linux run.
- The reader's JSON endpoints (quote checks) have no body-size cap of their own.

### History and the check store

- Every member with the owner role sees older checks that have no owner recorded. With several owners, all of them do.
- With the firm database on, if saving a new check fails at the start, the person who started it gets "not found" on their own check.
- A stale comment sits above `membersOnly` in `signed-in.tsx`.

### Firm database

- Two people creating the same client name in the same instant are now made to go one after the other (a lock inside the name check). It is a lock and not a unique index on purpose: an index would confirm the name of a client behind a wall. The two-connection test runs only in CI, on real Postgres.
- One statement that creates several clients at once can deadlock against another doing the same in the opposite order. The app creates one at a time.
- Deleting a whole firm depends on the order two cascades fire in (team rows before the "a matter needs a lead" rule). Not reachable today: the audit log already blocks deleting a firm.
- In a container that keeps its data folder, a restarted server can get the same process id as the old lock and refuse to start.
- New tables are safe by default only when created by the role that runs migrations; a table created by Supabase's admin role would keep the loose defaults.
- Deleting a matter (server only) deletes its conversations with it.
- An owner or admin who is not on a matter's team and sets it to Walled loses access at once, with no confirmation.
- A not-found page answers HTTP 200 once it has started streaming. A walled id and a missing id behave the same.
- The client list's matter count may be stale right after a matter is created. Not checked.
- Tests run on the local database only, never on hosted Postgres.
- Notifications: nothing deletes old notices yet. The panel and its count look back 90 days, so older ones only take space. A notice whose record was hard-deleted stays too, since `record_id` has no foreign key. Recommended: a scheduled job (a Vercel cron calling a protected route) that deletes notices older than 90 days, and those whose record is gone.

### Hosted database and sign-in (2026-12-07)

- **Supabase image crash (2026-12-07): gone on the hosted version (checked 2026-12-28).** On the Supabase Postgres image 17.6.1.106, which the CLI started in CI by default, calling any function the caller may not execute crashed the server (signal 11). On 17.12.0.002, the hosted database's version, the same probes (`supabase/tests/record-work-crash-probe.sh`, A to G) leave the server alive, and CI now starts that version (`.github/workflows/ci.yml`). When the hosted project is upgraded, raise the version there too. `private.record_work` stays executable by members and refuses them itself (20261207500000).
- Members' checks are stored in the hosted database, and the retention purge reads it (2026-12-07). On a deployment, visitors (no account) are asked to sign in before a check; History there is members-only.
- With SPECTOR_DATABASE_URL set on a computer (not only when deployed), a member's checks go to the hosted database. The local check history is not imported there, so it seems to disappear until the URL is unset.
- The daily question count is used up by a turn that fails after it is counted (for example a 503 from a misconfigured check setup), and a Retry counts again.
- Live chat also runs in a preview deployment with the same settings, and spends from the same hosted ledger and cap.
- Live chat on the hosted database (2026-12-07) needs SPECTOR_CHAT_LIVE=true, SPECTOR_DATABASE_URL, the spend ledger in the database (SPECTOR_SPEND_STORE unset or "database") with SPECTOR_SPEND_CAP_USD set, and the ledger created with a cap. Each member may ask SPECTOR_CHAT_DAILY_TURNS questions a UTC day (default 200), counted before any model call. It has not run against a real model yet: that needs the owner's yes.
- The connection is encrypted but does not verify the server's certificate until Supabase's CA file is shipped and the URL says `sslmode=verify-full`.
- /api/health answers 503 in production until the database URL, session secret and site URL are set.
- Sign-ins through an email link are not written to the audit log.

### AI work log (2026-12-06)

- Nothing is logged in production: the firm database is off there. To switch it on, the hosted server path must set the signed-in member and firm as session settings in the same transaction as each `record_work` call; only the local database does that today.
- Owners and admins see that AI work happened and what it cost, but not the id of another member's private, unfiled chat or check (owner's call to change).
- The two wall helpers can be run by any signed-in member and answer differently for "walled from you" and "does not exist", so they could confirm a walled chat or check id exists. Not reachable through the API (private schema) and the ids are unguessable.
- The "one matter" filter in the firm view uses the matter at the time of logging; work filed later does not show under its new matter. Incomplete, not a leak.
- The read rule checks the wall once per row; may be slow on a large firm log.
- The purpose test skips any model call that passes a variable named `req`, even outside a wrapper.
- A step or chat turn waits at most 2 seconds for its log rows; rows still pending if the process then freezes are lost without being counted.
- The first model call of each step opens the local database to find the check's author, so it is slightly slower.

### Conversation

- In sample mode an answer's sources are checked against recorded data only. A case outside the recordings reads "Needs review", including an invented one that a live look-up would mark "Not found".
- Stopping an answer cannot interrupt the wait between retries of the overruled-or-questioned check; it stops at the next request.
- An attached document is held in the browser's memory. After a reload, later questions go without it until it is attached again.
- No screen starts a chat on a matter yet. The matter fact sheet, memory and "Remember this" are not built.
- The shape of the chat context is written out twice, in the database package and the engine.
- Conversations are kept until deleted. Nothing is deleted automatically yet.

### Inner pages

- On a narrow window (about 1024px) Invoicing's Work column wraps to three lines.
- The sidebar has no Search, Help, Language or Usage: nothing exists behind them yet.

### Free dashboard and sign-in (2026-12-06)

- Two first checks started at the same moment by one visitor can leave one row with no owner.
- The visitor cookie is never re-issued, so a visitor's history is lost after 30 days.
- On a shared computer, the next person to sign in claims the previous visitor's checks.
- The sign-up page has no "Local testing" list of sample accounts.
- Session tokens carry no type claim.
- The daily cap on checks is counted per server, not across servers.

### Settings

- The theme radios show the default for one frame before the saved choice.
- A second open tab keeps the old theme until it reloads.
- The design page's theme toggle always starts at "system".
- The 44px touch-target test checks a class name, not a measured size.
- A stale line for `/settings` is left in the module list.

### Delete, retention and stop

- A lone check whose run data has vanished answers 503 on delete until another run exists; the same if the run-data folder is moved.
- Stop: calls to the treatment classifier that were already sent together are not recalled.
- Stop: a check that finishes in the same millisecond as Stop can read as either finished or stopped.
- Three failed status reads in a row end a running check (fails closed).
- Only the person who ran a check can stop, delete or file it; matter leads cannot yet.
- The retention purge runs only when someone uses checks (a request to /api/checks, at most hourly per server), so a check can outlive the retention period when nobody does. Recommended: a scheduled purge (a Vercel cron calling a protected route that runs `purgeExpiredFromEnv`). "What Spector checks" words the period to match.
- On a deployment without the hosted database, a check's run (its text and results) has no History row, so nothing ever deletes or purges it. "What Spector checks" says so.

### Spend ledger

- A microsecond window exists between reading and writing the ledger file on one machine.
- A damaged ledger refuses every live call until the owner resets it.
- The second model family is priced at the top rate until its id is in the price table.
- The deployed app refuses all live calls until the ledger has a shared store.
- A Postgres ledger, run count and source cache exist (2026-12-06) but are not connected in production yet. Stale reservations are judged by each server's own clock, not the database's, so clock skew between instances shifts which count as stale.
- Creating the database ledger while a reset runs can report success without writing (owner-only, low impact).
- The source cache has a per-value cap but no total cap; rows with no expiry are never pruned, and pruning runs only on a process's first cache use. Settled spend entries and daily run counts grow without limit.
- The hosted connection must run at READ COMMITTED, or the ledger refuses calls under contention (it still fails closed).
- The reserve has no two-connection race test (sound by construction and by interleaved tests). The reset race test runs in CI only.

### Look

- The sidebar is still 256px wide.
- In sample mode, chat sources read "Needs review".
- Invoicing keeps a red "Overdue" and an amber "Waiting for approval" label, outside the rule that status colours are for verification results.

### Paid-run tooling

- The cost shown per case includes attempts that were not scored.
- For a real citation, "right" only means it was not shown red.
- A source with no text is retried twice before the case gives up (3 tries in all).

### Fact sheet, filing and chat screens (2026-12-06)

- A quote of one or two words counts as "found", and a suggested fact's value is not checked against its quote.
- A suggestion with a quote over 4,000 characters is refused with the wrong message.
- No cap on how many facts go into a chat's context (each fact's length is capped).
- A repeat Delete, Save or Add on the fact sheet is not announced again to screen readers.
- On a colleague's running check the composer looks idle (the result card still says "Checking").
- Opening a finished check shows "Checking" for a few seconds before the result appears.
- Two citations joined by "and" in one sentence can give the second a garbled case name.

### General answers in chat (2026-12-07)

- General answers show as plain text: no markdown formatting yet, and no rating button (ratings are stored by the server only).
- A stopped general answer is not kept after a reload, and is charged its full reserved amount.
- A question sent with a document goes to the checked document route. A message, a letter or notes asked for in the chat box is written from the document instead (owner, 2026-12-24; see "From M0, the chat box").
- General answers never see the chat summary, so a very long general conversation loses its oldest context.
- A quote in a general answer is checked only against the member's own words, and in a text written from documents against those too. A rewrite that quotes Spector's earlier draft is marked "[quote not checked]", unless that draft was written from a document and the quote was found then.
- A citation span found in free text can run into the next sentence.
- Chat runs on the hosted database when live answers are configured (see "Hosted database and sign-in"); with the on-disk database it runs on recorded replies only.
- The 71 new conversation cases have only run on recorded replies; a paid live run needs the owner's yes.

### Preferences, remembered items and summaries

- Two turns finishing together can both call the summarizer; one result is kept.
- Messages between the summary and the last six are not seen by the model (as planned; worth a second look).
- A document attached to `/remember` is dropped without a word.
- In a shared matter chat, teammates can read the `/remember` command text, though the saved item is private.
- A member walled off from a matter cannot delete their own remembered item on it.
- A person in two firms has one set of answer preferences, which follows the firm they last saved in.
- Summary quality has only been checked on recorded samples.
- Focus can be lost if two remembered items are deleted at the same moment.

### Light and dark switch

- On a device set to dark, the switch can show the moon icon for one frame on load.
- Touch-target sizes were checked by layout only, not on a touch device.

### From the whole-branch review (2026-12-06)

- The cost estimate is not a ceiling: at worst one citation can cost about $5.50, so a 20-case sample could reach about $94 and an 8-citation check about $44. The spend ledger's cap is what limits spend; a run stops partway if it is reached.
- The second model family's effort setting is never sent, and an answer cut off at the length limit is reported as a refusal.
- A run killed mid-case loses that case's records, and a resume pays for it again (at most two cases).
- The new client, new matter, access and team forms need JavaScript to submit.
- Sign out and the local sign-in action can land on the error page if they fail (local only).
- The team panel keeps an old "Remove" error on screen after a successful add.
- The prompt escape does not catch tag names spelled in full-width letters; an instruction written as a place name is held back only by wording.
- A failed write of a new check's record answers a plain 500.
- Small duplicates left in place: the data-folder path, the run-id pattern and the not-found copy are each written in more than one file.
- Migration notes: `stopped` is added in two migrations (harmless); the checks migration carries a comment edited after it was written.
- The conversation prompts (version 2026-12-06.2) have not been run against a live model.

### From the first live sample attempt (2026-12-06)

- Two live sample runs scored 0 of 20 and spent $0.00. The auditor key answered HTTP 429 on every call, and CourtListener's limit of 60 look-ups a minute stopped the run two seconds in.
- The preflight passes a key that can list models but has no quota to generate. It makes no billed call, so it cannot see this; a first-call check that costs under a cent would.
- A live run now waits out a source's rate limit (up to three waits per request). The app itself does not wait on a look-up limit: a check started during one shows "CourtListener is limiting requests right now" and stays "Needs review".
- CourtListener limited the run after about four look-ups. Why so few is not known; the run is slower for it.
- A test-only switch, `SPECTOR_AUDITOR_STAND_IN=same-family`, runs the auditor on a model from the tie-breaker's family so a live test needs one key. It is refused in production. A run under it is marked at the top of its report: it shows the pipeline works and what a case costs, and is not the product's accuracy. The app's own copy still describes a second model family while the switch is on.
- First scored live sample (run 2026-12-07T03-55-02Z-53d93d, auditor stand-in): 18 of 18 scored cases right, 2 provisional cases flagged as labelled, $0.74 in all. A sample this size is not an accuracy figure.
- CourtListener's free API limits were cut in May 2026 (reported as 5 requests a minute, 50 an hour, 125 a day; the official page was not read). The run was limited after about four look-ups, which fits. At those limits the live API cannot sit behind users. Recommended: the Caselaw Access Project first, CourtListener's bulk files in our own database, and the live API only for cases newer than the last download.
- The product's real configuration (second-family auditor) has still never run live.
- **The auditor runs on Claude Sonnet (high effort) since 2026-12-08** (owner: the Gemini account has no credit; every production auditor call failed as `provider`, so every support check was uncertain). It is the stand-in's binding, so run 2026-12-07T03-55-02Z-53d93d (20 cases, $0.74) is the only live evidence for it. CLAUDE.md asks for an eval run on a model change: a balanced live sample of 20 (`pnpm evals:live --sample 20 --balanced`, estimated $4 low, $19 high; the stand-in run of the same size cost $0.74) needs the owner's yes. Production no longer requires `GEMINI_API_KEY` or `GEMINI_AUDITOR_MODEL`; switching back is binding `FIXED_ROLES.auditor` to `GEMINI_AUDITOR` in `profiles.ts` (the keys are then required again through `AUDITOR_ENV_KEYS`).

### From merging the shell into the backend (2026-12-07)

The shell's screens (Clients, Matters, the pipeline board, settings, the record pages) now run on the backend's database layer and its walls. Left open:

- One UI (2026-12-07): chat, checks, sign-in and the matter file now live in the shell's frame and look; `app/(classic)`, `ui-classic`, the sidebar and dark mode are gone. Duplicates redirect: /documents to /docs, /invoicing to /invoices, /email to /messages, /preferences to /settings/answers, /matters/new to /matters. Left open:
  - "Start a chat about this record" now opens New chat in the same frame with its text in the composer, but the record's context (the client or matter) is not attached to the chat yet.
  - The matter file (`/matters/[id]/file`) is linked from the matter record's header ("Matter file"), not folded in as a tab, and has no breadcrumb back to the record.
  - The backend's own client and matter screens and forms (`client-screens`, `client-form`, `client-list`, `matter-form`, `matter-list`) are still unrouted, kept only for their tests. Delete or reuse them.
  - Brand blue: the shell keeps `#2457f5` (the 2026-12-06 decision); the one-UI brief named `#3366EE`. The owner picks one.
  - Dark mode went with the classic layout; the shell is light only.
- Conflict search runs as the member, so matters walled off from that member don't show as conflicts. Whether a conflict check must see past a wall (and how to show it without leaking the matter) is a legal-practice decision.
- A matter made from the shell gets the backend's default access, team only. The shell assumed open to the firm.
- The command palette and several module screens still show sample data.
- The local seed is back (`pnpm db:seed`, 2026-12-07): Hale & Ortiz LLP on the local stack through `SpectorDb`, with accounts made by Supabase Auth's admin API. Docs seed rows are not in it yet. The shell's development sign-in shortcut (`SPECTOR_DEV_SIGN_IN_AS`) did not come over: on the stack every sign-in is a password, then an emailed code.
- The settings page's AI test call was removed (it called a provider from the page). The AI page now lists the work log only.
- The shell's Playwright specs (`apps/web/e2e`) turn the development sign-in shortcut off and sign in with the shell's old helper (an emailed code, no password), which main's sign-in replaced (a password, then a code). They are not in the gate and have not been run since the merge.
- Two timing tests fail when the machine is saturated (load average about 300 on 8 cores during the merge's gate) and pass alone: the conflict-search speed test in `packages/db` (warmed up, best of five, under 1s locally and 2s on CI) and the web test "signs a seeded person in and goes home" (60s timeout).
- Minor findings left from the migrations review (2026-12-07):
  - Some new foreign keys have no ON DELETE: a matter's lead and originating member, a client's responsible and originating member, and a task's assignee. Removing a member who is still in one of those places fails (23503), so the app needs a reassign step. `property_changes` and `audit_events` reference the firm without cascade, so a firm with history can't be deleted. That matches the applied audit design.
  - `handle_new_user` rejects a new user whose invite gives a job title longer than 120 characters. Trim or drop a bad title there.
  - `conflict_search`, `create_client` and the other new `public.*` functions grant execute to `anon`. They fail on the tables' permissions, so no data leaks.
  - `private.audit_client_rename` runs the conflict search as the definer when a rename doesn't come through `update_property`, so its stored evidence could include walled matters. The app renames only through `update_property`, so this path isn't reachable today.
  - Done (2026-12-08, `20261222100000_conflict_walls`): a conflict check's audit line kept the hits the searcher could see, names included, for everyone who reads the client or matter. A matter's hits are now rows of `public.conflict_evidence`, ids only, read under row-level security, and audit lines carry counts. Lines written before that migration keep their names, but a restrictive policy shows them only to the person who wrote them. Redacting them outright is the owner's call: the log is append-only.
  - `public.conflict_evidence` is readable through the Data API, under the same policy the record's panel reads it with: a member gets only rows whose matter, record, hit matter and source name they may read, and the rows hold ids.
  - The new `profiles.email` is readable by firm colleagues (applied `profiles_select_firm`).
  - A conflict search is marked by `spector.conflicts_search`, a setting any caller can set. A member who sets it in the same transaction as the update can write a matter's search time, hits and evidence ("searched, nothing found") without running the search. Neither the app nor the Data API gives a member that transaction; a direct database connection as a member would. They still can't clear the conflicts while a wall hides a party or a hit. Recording the search inside a security-definer step would close this.

### From the Slice 3 review (parties, deleting a matter, stages; 2026-12-07)

- Who may delete a matter: any member who can read it, as with clients and people (main's `*_update_readers` policies). Deleting is audited and can be undone for 90 days. If the firm wants it narrower (the lead, the team, or owners and admins), that is a policy on `deleted_at`.
- A matter whose party is behind a wall can be searched only by someone who can see every party. Anyone else's search runs nothing and answers `partial`, so the last full search and the status it led to stand; their panel says who searches. What a search finds is stored as ids, and each reader sees only the hits they may read, under names they may read (2026-12-08, the re-review's N1 and N3).
- Clearing needs someone who can see every party and every hit. A matter whose parties sit behind two walls with no member on both teams can't be cleared until a party comes off it or someone joins both teams. Owners and admins can't help: walls bind them. Anyone with the say can still mark it a conflict.
- The board's card counts every hit of the last search, and a reader's panel says how many of them are behind a wall. The count tells someone outside the wall that hits exist there, not what they are. It can confirm a guess, though: someone who adds a party under a name they suspect, then sees a search by someone inside the wall come back with a hidden hit, learns that the firm has a walled record of that name. Hiding the count would hide why they can't clear.
- A conflict search's evidence is ids. When there is a purge of deleted clients, people and matters (90 days after deletion, as the service role), it deletes the `conflict_evidence` rows that name a purged record and lowers each searched matter's `conflicts_hit_count` to match, so no matter keeps a hidden hit that no longer exists.
- A matter can be stranded by its evidence: when a hit is hidden from every current member (its record or matter is walled from everyone on this matter's side, or the only member who could see it has left), nobody can search again or clear, since both need someone who sees every hit. Anyone with the say can still mark it a conflict. Today the way out is to put a member of this matter's team on the team of the walled matter the hit is on. A better one (say, an audited search run by the server at an owner's request) is the owner's call.
- Minor findings left:
  - A stage save moves matters into the stage picked without checking what that stage requires (`move_matter` checks). Matters missing a required property should go to the first stage kept, as matters that can't open do.
  - Constants live in two places: the party roles (`matters/actions.ts` and `record-parts.tsx`), the searched roles (`record-parts.tsx` and `private.searched_role`), the requirable properties (`stage-actions.ts` and core), and `party-sheet.tsx` has its own `fold`.
  - `matter-record.tsx` is reflowed, and the record pages moved to container queries in the same PR. The layout change belongs in its own PR.

### From the brain phase 1 review (prompt coherence and output guards; 2026-12-08)

- The identity scrub covers only what an answer says about itself in the first person ("I'm Claude", "I was trained by Anthropic", "I'm built on Claude", "as an AI model made by Anthropic"). A self-reference in the third person ("This model was trained by Anthropic") is no longer rewritten. That keeps true statements about AI companies intact (Bartz, NYT v. OpenAI, Mata), but the owner may want a narrower third-person rule.
- Fact proposals and the stored conversation summary are model-written and reach the browser unscrubbed. Fact proposals quote the member's document, so scrubbing them is risky.
- The style gate (`packages/evals/src/style.ts`) checks line-start markers, em and en dashes, headings, "good law", bold and emoji. Known gaps:
  - It misses a spaced hyphen used as a dash (" - "), italics, and "good-law", "good  law" or "good law" across a line break.
  - It flags an en dash inside a verbatim member quote, which a general answer may keep, and a line that starts with "# of shares".
- The chat Constitution's evidence rules also reach the router, the summarizer and the fact finder, where they mostly do not apply. A third variant for the general role (general knowledge, labelled) needs a live run to judge.
- While streaming, the leak hold can keep a letter after an apostrophe (the "t" of "can't") until the next delta.
- On fixtures the new wording proves nothing about the model. A live run of the conversation set waits for the owner's yes.

### From the brain phase 2 review (cost, latency and chat documents by file; 2026-12-08)

- **No route deletes a chat.** `deleteChat` (apps/web/src/lib/chat-server.ts) deletes a chat and removes its stored document's file, race-safe, but nothing calls it yet. Until a delete route exists, a stored file stays with the provider until its chip is removed or a new document replaces it. A firm or member removal cascades the rows away without removing their files; that needs a sweep (an outbox of references to delete) before live documents go to the provider.
- **After a reload the document's text isn't held**, so its quotes can't be checked: none are shown, and the answer says so. Checked quotes after a reload need the text kept (owner Q1) or native citations (B5).
- **Each turn that reuses a stored file first asks the provider whether it still exists** (one extra request, free), so a file gone elsewhere is dropped rather than breaking the chat.
- **The fact finder's spend reservation now overlaps the checks'.** Near the ledger cap, it could make a check's model call fail with the cap reached where the old order would have passed.
- **A new document is uploaded before the first event is sent**, so the first turn with a large document waits for the upload. It could overlap the routing call.
- **`maxDuration` is 300 s**, the ceiling on every plan. Since the 2026-12-08 stall (a general answer citing two Supreme Court cases waited on treatment's CourtListener minute share, up to the 600 s wait cap, until the function was cut off with no `final`), a chat answer's check never waits on a rate-limited treatment check (treatment says the case database asked us to slow down; a full cite check still waits) and ends at `CHECK_BUDGET_MS` (240 s from the turn's start) with what it finished, the rest Unchecked. Raising the limit needs a plan that allows more.
- The Files API is not eligible for zero data retention, and a stored file works on Anthropic models only. Chat documents go only to Anthropic profiles today.

### Client chats (D1, the right matter)

- **A client chat isn't shared, filed on a matter, recalled or offered in the @ picker yet.** The server refuses sharing and filing (409, with its own words), the menu hides both, recall skips client chats, and the database refuses a share. These wait for client-aware sharing and recall.
- **A client chat reads no client context yet:** no fact sheet, no filed checks, no client notes. Its turns run as an unfiled chat's do.
- **An agreement with no matter starts its AI panel chat unfiled**, as before, not on the agreement's client.
- **Home's `?client=` / `?matter=` address names the record's id.** A member who can't read it gets an unfiled composer, the same as for an unknown id, but the id is still in the URL they were given.

### From Phase 3, Slice 1 (the intake form; 2026-12-20)

- **The form opens whenever the brand is published.** There is no switch to keep it closed; a firm that doesn't want one simply doesn't share the link. A setting may be wanted before go-live.
- **A lead from the form is created by the firm's owner** (`created_by`), because the inquirer has no account. Its source says "Intake form" and its trail says the form added it.
- **A taken name gets a mark** ("Marla Quince (web inquiry)"), because a firm's client names are unique (`client_name_free`). The inquiry keeps the name as given. Staff merge or rename once they know who it is.
- **Leads has no filter for inquiries whose conflict check waits.** The firm's owners and admins, and whoever takes its consultations, are told of each inquiry (2026-12-28).
- **Spam guard is a hidden field and thirty inquiries an hour per firm.** Vercel BotID on the form waits for go-live.
- **The form lives at `/intake/<portal address>`**, and the portal at `/portal/<portal address>` (Slice 3). Neither has a host of its own.

## Not started

**What isn't built yet, who has it and what waits on the owner is in [phases/handoff.md](phases/handoff.md), under "Right now" and "Questions for the owner".** The lists below are from Dec 6 and most of them has been built since; they stay until someone has gone through them line by line.

Left from the plans in progress:

- Usable basics (`docs/superpowers/plans/2026-12-06-phase-a2-usable-basics.md`): delete a check and 30-day retention, a real stop ("Stop check"), report and copy summary, settings, "What Spector checks" with "Where your text goes", the browser pass.
- Foundation (`docs/superpowers/plans/2026-12-06-foundation-skeleton.md`): checks filed to matters in the firm database, the matter fact sheet, memory, conversation tests and browser pass.
- The whole-branch review of everything since the UI pass.
- A running cost count with a hard stop, then the first paid runs: live checks on real briefs and the accuracy sample.

Then, in the order the roadmap gives (`docs/superpowers/plans/2026-12-06-spector-platform-roadmap.md`):

1. Groundwork: local database stack (Docker Desktop), the single AI gateway, AI work log, real sign-in and accounts, seed data.
2. Shared core: documents, search.
3. Chat with Verify: verification record, sign-off and export; opposing-filing mode; work log view.
4. CRM, client onboarding, white-label portal, own signing.
5. Docs with live co-editing, and templates; agents and review tables; agreements, invoicing and calendar; meetings and messages; Word and Outlook add-ins; the marketing site.
6. Go-live: hosted database and app, production AI account, security review, real providers.

## Owed by the owner

- Set the hosted Supabase Magic Link and Invite email templates to show the 8-digit code only, with no link.
- Accept Docker's terms on first launch, when the groundwork phase installs Docker Desktop (chosen 2026-12-06).
- A go-ahead right before each paid run starts (approved 2026-12-06 at a $35 total cap: live checks on real briefs and the accuracy sample, run after the Vercel deployment; chat stays on recorded samples).
- A Gemini key with paid quota in `.env.local`: the current one is refused (HTTP 429) on every auditor call, so no live run can score a case.
- First customers, practice areas and launch states.
- One licensed attorney to review templates, test labels and site pages.
- A trademark search on the name.
- Lawyer interviews.
- Whether to pause the idle hosted Supabase project (about $10 a month).

### From the Slice 4 review (views, segments, bulk work, export; 2026-12-08)

- A segment's Updated date moves only for its own edits (name, filters), and each reader's Segments page shows the later of that and the last addition they can see. Taking a record out leaves no date, and a walled member's addition leaves none for anyone off the wall. Moving the date for every member change told readers off a wall that something hidden had been added.
- An export's row count is the member's own claim: `public.record_export` records what the route says it sent. The view's name is the database's, kept only for a firm view or a built-in one.
- Minor findings left:
  - Undo of a deleted saved view makes a new view owned by whoever clicks Undo, with a new id: tabs others kept for it are lost, and a same-named view of theirs makes the Undo fail. Soft-deleting views, as segments are, would fix it (M5).
  - The Segments page counts each segment in its own transaction. A firm with a hundred segments queues a hundred on the pool for one page view (M9).
  - Saved views store the address as sent, up to 4,000 characters: text that's never applied (a `q=`) is readable by the whole firm on a firm view. Parse and re-serialize before saving, as segments from filters do (M10).
  - `undoSegmentChange` and `setSegmentDeleted` don't check their booleans with zod, and a bulk refusal for lack of rights (42501) says "Try again" (M11).
  - The Clients index can't filter by a role on another matter (an organization client that is an adverse party elsewhere). The spec's "PostgREST filters" line should say parameterized SQL, which is what the app sends (M12).

- **Chat answer marks (fix/chat-marks-speed, parked 2026-12-08 at the fix-round cap):**
  - Reviews start together only while 4 or fewer citations are reviewed (`pipeline.ts` batches of 4, in text order). An answer that reviews 5 or more, such as one where mentions make their own claims, can push a source card's review into a second batch, which runs after the first. Fix: order source citations before mentions reviewed for their own claim, and add a test with 5 or more reviewed citations.
  - A next-step line that names a case ("Pull X before relying on it") is reviewed for its own claim and may read Mismatch.
  - Words after a citation such as "(en banc)" count as a claim, so that mention is reviewed instead of showing "No claim to check".

- **Logo, speed and spinner (ui/logo-speed-spinner, 2026-12-08), minor review notes:**
  - `next/dynamic` caches a failed chunk import. After a deploy, a stale tab opening a preview whose chunk is gone (404) lands on the whole-page error screen. Retry the import once, or fall back to a reload prompt. The lazy previews have no test.
  - A structured answer that has fully arrived but has no checkable sources shows "Spector is answering…" until its final event.
  - The per-citation pending badges, the history list icon and `run-panel.tsx:189` still use the old small spinner, so two spinner styles can show at once.
  - zod still adds about 25 kB gz to every page through `@spector/core`, and Home and chat show a blank area while they load (no `loading.tsx`).

- **Smooth submit and faster answers (ui/chat-smooth-fast, 2026-12-08), minor notes:**
  - A stopped call that has streamed is charged for what it used, estimated with an assumed ceiling of 400 output tokens a second. Nobody has checked that against billing.
  - A stopped call that hasn't streamed yet still books its worst case, fallback hops included. Only the stopped early answer is charged for actual use.
  - When the early answer reaches its 8,000-token cap on a general route, the reader sees the cut text until the full rewrite replaces it.
  - `POST /api/chats` still adds about 1 s before the first word of a new chat's answer.
  - Quick's quality on the mid model has no live conversation eval (the conversation gates run on fixtures only). Check it in production: ai_work_log time and cost, and a few answers read by a person.


- **Approval before anything leaves (ops/o1-release-approval, O slice 1, 2026-12-20), follow-ups:**
  - No firm-wide view of packages waiting for my approval: the outbox is per matter, linked from the matter record's header.
  - The browser walk (`local-told.spec.ts`) makes a package, asks for approval and asks for changes. Approving, handing off and recording what came of it are tested below the page only.
  - A pending request can only be taken back by editing the package (which voids it). Agreements' withdraw (which restores the prior decision) wasn't carried over.

### From O Firm operations, slice 6 (conflicts when parties change; 2026-12-20)

- The board's conflicts badge doesn't show a hold: a held matter is still Cleared, and the badge only shows before clearing. Showing it means recreating `matter_index` with `conflicts_on_hold`. The record's Conflicts card shows the hold, and moving a held matter to Open lists conflicts as its blocker.
- The reviewer's notice goes out whatever the member's notification settings are. It has no switch of its own.

### From Docs footnotes, steps 4 to 7 (M4, 2026-12-21)

- **Speed with a footnote on every page.** `docs-performance.spec.ts` on the dev server, the same afternoon, on a loaded machine (numbers move a lot with load): main, without footnotes, typed at a 40 ms 95th percentile, Enter and Backspace 296 ms, and laid out 306 pages in 11.5 s. This branch, with 300 footnotes, typed at 72 ms, Enter and Backspace 360 ms, and laid out 322 pages in 43.7 s. The 16 ms budgets fail on both. `SPECTOR_PERF_FOOTNOTES=0` measures this branch on the same agreement without footnotes; that run didn't finish before the machine's load passed 300. Look first at the idle-time layout of pages with notes.
- A note that runs on to the next page is edited in the room of its first part, and scrolls there. Google Docs edits it across both pages.
- The doubts in m4-docs-footnotes.md about the layout (a layout that stops early inside a run of all-note pages, `standIn()`, `unchanged()` with a note that runs on) weren't seen in the browser tests, but no test aims at them.

### From M2 Calendar, slice 5d (import and export; 2026-12-21)

- A calendar export isn't in the audit log. The log's export line (`record_export`) is for CRM records; a calendar's goes in when it takes other kinds.
- Import takes one file of at most 800 KB (a server action's 1 MB limit, with room for its encoding). A larger export has to be split, or the limit raised for this action alone.
- An imported event that comes again isn't updated: the copy already there is kept as it is. Google updates it from the file.
- Events on client and matter records: built in their own PR (issue #131). A record lists 50 upcoming and 50 past; past that it points to search. A client's tab has no Add event, because the editor takes a matter but not a client yet.

### From Phase 3, Slice 2 (booking a consultation; 2026-12-21)

- Nothing is sent: the inquirer keeps the booked page, and the firm tells them how they'll meet. Confirmation and reminder emails wait for the email integration.
- An inquirer can't cancel or move a booking themselves. Staff move it on Calendar. Booking again with the same token is refused.
- Returning to the form later opens a new form, not the booking already made. The cookie only opens the booking step after a send.
- One attorney takes every consultation. Choosing by practice area, or round robin, needs firm settings that don't exist yet.
- Court holidays and the firm's closures aren't taken out of the open times: only the attorney's hours and calendar are.

### From M2 Calendar, slice 7a (confirmed deadlines; 2026-12-21)

- "No one else here may confirm it" counts the firm's owners, admins and attorneys other than the preparer. It doesn't check whether they can read the deadline's matter: on a walled matter with one attorney on the team, the card shows nothing wrong while no one can confirm it. That needs a who-can-read-this-matter check for another user.
- Court holidays aren't counted. The card says so, and the attorney checks them. The rules engine (Phase 6) counts them.
- A confirmation is bound to the trigger, its source, the jurisdiction, the rule, the count and the due day. A change to anything else (title, notes, responsible attorney) keeps the confirmation.
- The disagreement notice adds `deadline_review` to the notifications checks by reading each check's current list. A later migration that restates one of those lists by hand must include it.

### From M2 Calendar, slice 7b (amended scheduling orders; 2026-12-21)

- Nothing tells anyone an order is waiting: approvers find it on the matter's Amended orders page. A notice to everyone who may approve it (and to the preparer when it's decided) needs a new notification kind.
- The orders page is reached from a matter calendar's menu only. The matter record (M1, after #131) should link to it too.
- The source's "missing service trigger" and "holiday with no approved rule" checks aren't here: an order moves dates, and doesn't check them. A moved critical deadline goes back to pending, so the second attorney's check still applies. Holidays wait for the rules engine (Phase 6).
- The form lists one-off events from 30 days back, up to 500. A matter with more doesn't say that some are missing.
- An order can't move a repeating event or a single date of a series. That's done on the calendar.
- Who may approve uses the same rule as changing an event (organizer, or a deadline's responsible or backup). An owner or admin can't approve someone else's events, as on the calendar.

### From Docs, the table of contents (M4, 2026-12-21)

- It goes only in the body's own text, not in a table, a list or a quote (Google Docs allows a table cell).
- It lists Heading 1 to 3, as the outline does, without the Title. Docs has no Heading 4 to 6.
- Copied into another app, it's an empty block: its entries are drawn from the document it's in, never stored.

### From Docs spelling (M4, 2026-12-21)

- Headers, footers and footnote text aren't checked: they're edited in their own views, which don't carry the spelling plugin. The body, tables and lists are.
- No grammar. Tools > Spelling and grammar checks spelling only; grammar needs a model (Slice 8).
- Ignore keeps a word for one document in one browser (`localStorage`). Google Docs keeps it with the document for everyone; that needs a table of its own.
- Suggestions come from `nspell`, which can take a second or two for a long or badly mangled word on a slow machine. The menu says "Looking for suggestions…" until they come.
- English (US) only. The dictionary is `dictionary-en` 4.0.0 (Hunspell en_US), served from `public/spelling/`; a test checks the copies match the package.
- The e2e checks the firm's dictionary with Priya opening Sam's document. There's no signed-in state for Sam, so Priya stands in as the second person.

### From Docs images (M4, 2026-12-21)

- Images go only in the body's text, not in a header, a footer or a footnote. Their editors leave a pasted image out.
- An image in pasted HTML from another site (an `<img>` without our id) is left out, as in Google Docs without its "paste images" step. A picture copied as a file (a screenshot) uploads.
- Images taken out of a document stay stored. Undo can bring one back, so nothing deletes the row or the file. Nothing yet cleans up images no document uses any more, or uploads that were started but never finished.
- An image sits in its line, with text around it (Google Docs' "In line"). Wrap text, Break text, Behind text and In front of text aren't there yet, nor crop, rotate or the image options pane.
- Copied into another app (an email), an image's link points at Spector and doesn't show there.
- There's no Insert image button on the toolbar. Insert > Image, paste and drop do it. At 1280px, one more button would push the list controls under More; it comes when the toolbar is laid out again (Comment, the mode menu).
- An upload whose placeholder was deleted while it went up (the text around it cut) is dropped without a word.
- **The browser test that drags a picture's corner fails now and then** (`docs-images.spec.ts`, line 157: the picture doesn't reach the expected size in time). Seen by Merge desk on 2026-12-24 in 2 of 3 runs on `main` and 1 of 2 on a branch that doesn't touch it. Whether the test or the drag is at fault isn't known.
- On a hosted deployment, the upload goes straight to Supabase Storage from the browser. The bucket's own size and type limits apply there, and the server checks the bytes again before the image is served.

### From Docs comments (M4, 2026-12-21)

- Comments go only on the body's text, not on a header, a footer, a footnote or an image.
- Make a copy doesn't copy the comments. Google Docs asks whether to.
- No chord keys for the next and previous comment (Google Docs' Ctrl+Alt+N C and Ctrl+Alt+P C).
- Others' comments arrive by a 15-second poll, not live.
- Text restored from a version (Slice 5), or kept text restored by someone who isn't editing, isn't written back as anchors until the next save of the person editing. A thread whose quote is gone in between shows in the comment list as "The text this was on was deleted".
- A 1280-wide window with the sidebar open has no room for the margin, so the comments are the panel there. Google Docs overlaps the cards on the desk instead.
- When the cards above the active one don't fit above it near the top of the page, it sits a little below its text.
- Watch: the footnotes e2e "deleting a reference takes its note, and one undo puts both back" failed 3 runs in 23 on the comments branch, every time with the machine at load 13 or more (the note is back in the list after the text, but not at the page's foot for 15 s). It passed 16 of 16 at normal load, and main passed 12 of 12. It looks like a timing race between the page layout and the notes at the page's foot that load exposes: look at it if it shows up again.

### From Docs Suggesting and Viewing (M4, 2026-12-21)

- A footnote can't be edited while suggesting, and Insert > Footnote is off: clicking a note's number shows it. A note's text takes no suggestions yet.
- Text in a code block, or with the code mark, can't carry a suggestion mark: typed there while suggesting it goes in outright, and Delete does nothing.
- A formatting change (bold, a style) is a "Format" or "Replace" suggestion of the same words. Google Docs says what changed ("Format: Bold").
- Accepting or rejecting leaves no zero-width space behind for a new paragraph, but other structure changes (a list turned on, then rejected) haven't been checked for one.
- Word count and find still count deleted text that hasn't been accepted.
- Composing with an input method (Japanese, Chinese) while suggesting isn't tested.
- A suggestion has no replies. Google Docs lets people discuss one in its card.
- The mode isn't remembered between visits, and Viewing keeps the editing lease: someone who only wants to read should open the document while someone else holds it.

### From Docs Word, PDF and print (M4 Slice 7, 2026-12-21)

- **Suggestions as Word tracked changes (Phase 4).** A download (Word or PDF) and a print go out as if every suggestion were rejected. Google Docs can write suggestions as Word's tracked changes. A Word file's own tracked changes are read the same way when it's uploaded (insertions left out, deletions kept), and the notice says so. Bringing them in as suggestions is Phase 4 too.
- Upload leaves out a Word file's pictures, equations, comments, text boxes and drawings, and says which after it opens. Pictures would need the upload to store each one as the document's image (Task 19's flow, run on the server).
- Upload maps Word's styles onto Docs' named styles: Heading 1 to 3 (Word's 4 to 9 become Heading 3), Title and Subtitle. Word's own style definitions, and a firm style built on Normal, aren't kept as styles, though their bold, sizes and colors stay on the text. Paragraph spacing before and after isn't kept; Docs has no setting for it. Small caps, all caps, character spacing, borders and shading on paragraphs, columns, text direction and section breaks (only the last section's paper and headers are read) aren't kept.
- Upload keeps only the fonts Docs has (Arial, Courier New, Georgia, Times New Roman, Verdana). Text in any other font (Calibri, Aptos, Cambria…) takes the page's font.
- In Word, the page's font (Source Serif 4) is Times New Roman and Instrument Sans is Arial. In the PDF, the standard fonts stand in: Times, Helvetica and Courier, with Georgia as Times and Verdana as Helvetica. A character outside Windows-1252 (Greek, Cyrillic, CJK, most symbols) prints as "?" in the PDF, and the person is told which after the download. Keeping them needs embedded fonts (TrueType files and `@pdf-lib/fontkit`).
- Numbering edge cases in Word: a nested list's own restart number, and the restart of a list in the headings' scheme under numbered headings, aren't kept (Word continues from the list it's in). Docs' labels and Word's agree everywhere else; a test checks them on the sample agreement.
- WebP images aren't in the Word file or the PDF (neither format takes them); they show as their alt text in brackets. GIFs are in the Word file but not the PDF (a grey box with the alt text). The person is told how many after the download.
- The PDF takes about 14 seconds for 30 pages on a loaded machine. A 300-page agreement may pass the route's 60 seconds; making it in the background and emailing a link would be the fix.
- Printing prints the pages as drawn only where the window is wide enough for whole pages. Pageless, or in a narrow window, the browser makes its own pages: no headers or footers, the footnotes listed after the text, and a table of contents with the screen's page numbers.
- Printed while a header, footer or footnote is being edited, that page shows its editor where the screen has it, which can be off by the desk between pages.
- Print hides suggestions by their `ins[data-suggestion]` and `del[data-suggestion]` elements (Slice 4c). Leaving the inserted text out moves the lines, so a page with suggestions on it can print a little off its sheet; Viewing first, or accepting or rejecting them, avoids it.
- Download goes through `fetch` and a blob, so the PDF's "Making the PDF…" notice stays until it's done but there's no progress or cancel. A very large document's download holds the whole file in the tab's memory once.

### From Docs @mentions and Assign to (M4, 2026-12-22)

- The @ list offers every member of the firm. Someone walled off the document's matter is told nothing they can read (the notice is hidden from them), and the author isn't warned. Google Docs asks whether to share the document with them.
- Completing the task in My tasks doesn't resolve the thread; only resolving the thread completes the task.
- A thread can't be reassigned, or assigned after it's made: Google Docs assigns from a reply too.
- Mentions are read from the text against members' names as they are now, so a member renamed later is no longer found in older comments' highlighting (the kept `mentions` still name them).
- Assigning: editing the first comment doesn't retitle its task. Reopening a thread reopens its task even when the assignee completed it in My tasks.
- A substitute covering a matter without the tasks action can't resolve an assigned thread there (the task's cover check refuses it), and sees "Couldn't save".
- Mention notices about a document in the trash stay readable until it's deleted for good.
- Only someone who can open the document can be assigned it ("can't open this document" beside the box). Covers and shares count, as they do for reading; on a walled matter neither does.

### From Docs, the phone layout (M4 Slice 4d, 2026-12-22)

- The phone layout is the narrow window's, not the device's: a narrow desktop window gets it too, and a tablet held wide gets the full editor.
- A phone has no formatting: no toolbar, menus, styles or lists. Google Docs' app has a format sheet; text formatting from a phone's keyboard shortcuts (a Bluetooth keyboard's ⌘B) still works.
- The More menu has no Share, Download or Version history yet; those come with their slices, and Download (Slice 7) and Version history (Slice 5) should join it when they land.
- The round Add comment button can cover the last line's end until the text is scrolled; it has no room of its own at the foot of the text.
- Tested at 390×844 with touch in Chromium only; Safari on iOS (its selection handles and keyboard resizing the window) isn't tested.
- The text-only paste goes around ProseMirror's own paste handler, which leaves a paste during input-method composition to the browser (but on Android). On iOS mid-composition (Japanese, Chinese) the paste goes in anyway; untested.
- A footnote's or header's own editor keeps a paste's formatting on a phone: only the body's paste is text only.
- The menus' keys (Ctrl+⌥+F on a Mac, Alt+F elsewhere) still open a menu below 640px, where the menu bar is hidden, so it opens at the top left. Only a hardware keyboard reaches it.
### From Docs version history (M4 Slice 5a, 2026-12-22)

- Show changes compares plain text, so a formatting change (bold, a style, a heading) isn't a change there and the comparison reads without the document's formatting. Google Docs tints the changes on the formatted page.
- A version on its sheet is pageless: no pages, headers, footers or footnote text (a footnote shows as its number). Show changes does include the notes' text.
- A restored version isn't labelled "Restored from <date>" in the list, as Google Docs labels it, and a version can't be copied to a new document ("Make a copy").
- Versions are listed up to the newest 500, with no paging past them.
- Restoring isn't offered in Suggesting or Viewing. Google Docs restores in any mode the person can edit in.
- Each version is one person's: two people editing in turns make a version each time the editing lease changes hands. Google Docs groups everyone's edits in a session into one version with all their names.
- Any editor can still seal the newest version without holding the lease, which splits the lease holder's next saves into a new version. Sharing (5b) made sealing and naming an editor's, so a viewer or commenter can't. Only a restore seals, from the editor holding the lease; requiring a live lease, as `document_save` does, would close it.
- Show changes on a long document: past 2000 changed lines on each side the comparison falls back to "all removed, all added" (`MAX_CELLS` in `packages/core/src/docs/diff.ts`).

### From Docs sharing (M4 Slice 5b, 2026-12-22)

- Commenters can't suggest. Google Docs lets them: the save would have to take a change made only of suggestion marks from someone who isn't an editor.
- Nobody is told when a document is shared with them (Google Docs sends a notification and an email, with a message), and a viewer has no Request edit access.
- Sharing changes aren't in the audit log, and a document's owner can't be changed.
- File > Rename, Move, Move to trash and Page setup, and the Docs home's row actions, are still offered to viewers and commenters. The database refuses them, and the server actions report it as "failed" (`app/(paper)/(app)/docs/actions.ts`), so the person sees "Couldn't…".
- A request to edit made at the moment its asker is made a viewer can outlive `document_drop_non_editors`; Hand over then fails with `read_only` instead of closing it. An editor who sets `general_role` straight through the API skips `document_drop_non_editors`, so a demoted holder's lease lingers until it lapses (60 seconds).
- Shares of people who later lose access to the matter stay listed with their role.

### From O slice 4, the discovery register (Merge desk, 2026-12-21)

- The register's forms spread `Field`'s `ids` onto inputs (`{...ids}` in `components/discovery/matter-discovery.tsx`), so `describedBy` reaches the DOM as an unknown prop (a React warning in the console) and a field's hint, such as "Version 1 stays on the record.", isn't linked by `aria-describedby`. Pass `id`, `aria-describedby={ids.describedBy}` and `invalid` instead. `crm/bulk-bar.tsx` and `crm/segments.tsx` on main do the same.
- The Response form is named "Response" and so is its field, so a screen reader hears the name twice. The e2e now finds the field by role.

### From D, Slice 3 (doubtful scans; 2026-12-21)

- A page a member marked "It differs" still shows its first badge in the page list, and doesn't count in the record's "pages to check".
- An answer still on screen from its own stream doesn't notice a page corrected after it; it does after a reload, and the Defense Report always does.
- A chat whose answers quote more than 200 different record pages looks up only the first 200; the rest keep what their spans say.
- The record viewer's page had no scrolling of its own, so the bottom of a tall page couldn't be reached. Fixed here; other pages under `matters/[id]/records` weren't audited.
- Comparing needs the page image and the text side by side; on a phone they stack, so the image is above the text.

### From D, Slice 4 (fact history; 2026-12-21)

- A fact that was typed in can't be given a source afterwards, so it can never be verified: it has to be added again from the document. Attaching a record passage to an existing fact is not built.
- Chat is not told a fact's basis. An answer can state a client-reported fact plainly; the Defense Report marks it Unverified, the chat card only says "From the fact sheet". Telling the model changes the prompt and needs an eval run.
- The basis picker shows "Verified fact" to everyone; a paralegal learns they can't use it only after saving.
- An answer that read a version shows Needs review after any later change, even one that left the value alone (a new basis, or retire then restore).
- The Defense Report's dates are UTC days; the fact sheet's history uses the firm's time zone.
- The fact sheet's history loads every version of every fact on the matter with the page; there is no paging.
- A client release package can't be offered a retired fact any more, but the database's check on a package's facts still only asks that the fact exists.
- The Defense Report reads a matter's facts and their versions in two steps. A change landing between them shows that fact as "nothing shows which version" until the report is opened again.

### From D, Slice 5 (every page accounted for; 2026-12-21)

- A review has no question box yet: it accounts for every page but doesn't say which pages bear on a question. The column for it exists (`matched`) and isn't shown.
- Absence claims are found by wording, in English. A claim phrased another way ("the first complaint appears in March") isn't held back.
- An answer still on screen keeps the scope it was written with; a review finished afterwards doesn't change it.
- Repeated pages are matched by identical text only. A rescan of the same page with different OCR counts as a separate page.
- The review panel lists every page in one table; a matter with thousands of pages has no paging there.
- Chat's scope line counts readable pages on ready records; a record still being read is left out without saying so in the line (the review panel does say it).
- When the count of a matter's readable pages fails, or the matter has none, an answer carries no scope, so nothing is held back on it. The failure is logged.
- The database refuses to finish a review with a page pending or failed, but doesn't itself stop pages being added to or removed from a running review; only the server writes them.
- If the Records tab is switched to another matter while a review is running, the old run's last result can briefly show.

### From D, Slice 8 (acceptance; 2026-12-22)

- A matter's own pages say "This matter wasn't found" and a record's page says "This matter isn't available". Each says the same for a walled and a missing matter, but the two wordings differ from each other.
- No release test opens the Defense Report or downloads its citations as Priya. The report is built only from a chat she can open, and the database test shows she can read none of what it draws on, but the route itself isn't called.
- The two-editors test sends both corrections together, but the test database takes them one at a time, so the row locks are not raced against each other.
- `e2e/local-records.spec.ts` leaves a record on the walled matter, and `e2e/local-review-tables.spec.ts` then finds three documents where it expects two. Run together in that order, the second fails; each passes alone. It predates this slice. The walk removes its own record when it ends.
- No workflow runs the browser tests, so the walk protects the track only when someone runs it. Without the verify service it is skipped, and says so.
- The walk doesn't include a chat answer: that needs a live model. The chat card and the Defense Report are covered by unit tests on stored answers only.
- In local mode the sidebar shows "Couldn't load your checks." for every person. It predates track D.
- The dev server logged a hydration mismatch (a `margin-left` style) while the walk ran. It wasn't traced.

### From D, Slice 7 (portable citations; 2026-12-21)

- No Docs citation mark: a citation pasted into a draft is plain text with its link. The mark needs a `DOC_SCHEMA` bump and waits for the Docs recovery fix.
- A citation gives the file's page, and the number printed on it when the page has one (Case Review), but no transcript line numbers: those aren't read at all.
- Only the Defense Report offers the spreadsheet file. Chat copies one citation at a time.
- Chat builds a citation's link from the address in the browser; the report builds it from `SPECTOR_SITE_URL`. On a preview address the two differ. Where the site address isn't set, the report's text has a relative link and the spreadsheet file isn't offered.
- A quote that starts with `-`, `+`, `=` or `@` gets a leading apostrophe in the spreadsheet file, which some spreadsheets show. The quote in that cell is then not character for character the page's.
- The one-line citation joins a word hyphenated across a line break with a space ("treat- ment").
- Case citations and facts are not in the spreadsheet file; it lists record quotes only.
- The one-line citation keeps straight quote marks inside the quote as they are, so a quote that itself contains quote marks reads with nested marks.

### From D, Slice 6 (the exact passage; 2026-12-21)

- A choice of place is shared by every answer that quotes the same words on that page. An answer that meant the other place can't say so for itself.
- A quote is placed at the first place its words stand. The model isn't asked which place it read, so a repeated sentence always starts as Needs review.
- Words that repeat with different wording around them still count as repeats when the quote is short ("Yes."). There is no minimum length before the page asks.
- An answer still on screen knows a quote repeats only from the excerpt it was taken from; a repeat elsewhere on a long page shows once the chat is reopened.
- A quote that overlaps itself ("no no" in "no no no") counts once, so it isn't asked about.
- The table's trigger checks that the chooser is a member of the firm, not that they can still read the matter; the server checks the wall just before writing. Someone walled off in that instant could still leave a choice (no text is shown to them).
- Where a quote was placed at one place and a member chose another, the support review still read the first place's surroundings.
- Findings, events, issues and excerpts don't exist yet (Case Review); only chat quotes, the Defense Report and review pages open a passage today.
- Observations with no location have no store of their own: a quote not found on its page stays in its answer as Unverified.

### From M8, Slice 2 (review tables: sources and review; 2026-12-22)

- A passage can't be linked on a page with characters outside the common range (some emoji and rare scripts) before or inside it, or on a page whose text has Windows line endings: the browser and the database count those differently, and the link is refused with "couldn't be matched". Converting the browser's offsets would lift this. The fact sheet's Add source picks a passage the same way, so it has the same limit; a page of text messages is where someone would meet it.
- "Review again" stays until the source is linked again or unlinked: a second "Mark reviewed" on a changed source doesn't clear it.
- A cell shows who reviewed it and when only in the badge's tooltip.
- After a row's or cell's menu closes, its tooltip can sit over the source link until the pointer moves or Escape is pressed.
- A review decision writes no line to the firm's activity log; the table keeps every decision itself.
- The source picker loads the text of up to 300 pages of a record at once. A longer record's later pages can't be linked, and a long record is slow to open; loading one page's text when it is chosen would fix both.
- Two people deciding on the same cell at the same moment both succeed; the later one stands.
- `e2e/local-records.spec.ts` leaves a record on the walled matter, which `e2e/local-review-tables.spec.ts` then counts. Run together in that order, the second fails; each passes alone.

### From M8, Slice 3 (review tables: versions and export; 2026-12-22)

- The export holds the table as it is asked now. Answers kept under a question's earlier versions are on screen ("Earlier versions…") and not in the file.
- The export doesn't say who answered each cell or when; the grid does.
- An export writes no line to the firm's activity log.
- A question can't be removed or moved, only reworded.
- A list answer (yes or no, a choice) doesn't open on the earlier version's answer; a typed one does.
- A CSV cell guarded with an apostrophe shows the apostrophe in a plain-text reader.
- An accessibility scan with a menu open reports the page behind it as hidden but focusable. That is the menu library's doing on every menu in the app, so the browser tests scan with menus closed.

### From M8, Slice 4 (review tables: acceptance; 2026-12-22)

- The "answered" count at the top of a table includes answers on excluded documents.
- The yes-or-no and choice answers in the walk are picked with the mouse; only typed answers are filled by keyboard alone.
- The browser walks run on a developer's computer in local mode, not in CI (as for D8).
- Review tables are not in search yet. When they are, add the wall check for Priya to the walk.

### From F, Slice 2 (review once, commit once; 2026-12-22)

- The review panel is reachable only at `/workflows/runs/:id`. Putting it in Chat and on the matter page needs an issue to those owners first.
- The task and note forms (M1) and the commit write the same tables by separate code. A proposed task carries a reminder only if whoever proposed it gave one; a proposed note's @mentions are whatever the proposal listed. Sharing one handler needs an `[M0 → M1]` issue.
- Only two kinds exist, and both add. A kind that changes an existing record needs the panel's "Now" line to show the record's current value.
- An edit keeps the sources of the revision before it. A person cannot add or drop a source in the panel.
- The due time is edited on the browser's clock, not the firm's.
- Nobody lists runs: a run is found by its address. A list belongs with the first workflow that makes runs.
- `SPECTOR_WORKFLOW_REVIEW` is unset in production, so the routes and page are 404 there. The three database functions exist all the same; they let a member do only what the member could already do by hand.

### From F, Slice 3 (durable events and resume; 2026-12-22)

- No product writes events yet except the review panel's commit. Each product adds its trigger (for example agreements' status change) with its first consumer; that needs an issue to the module's owner.
- Nothing runs the runner in production: there is no schedule and no consumer. The first consumer brings a schedule (a private function on a cron) and decides its lease and batch size.
- The superseded check reads a record's state for agreements, tasks and notes only. Every other kind falls back to "the newest event wins", which is wrong for an event that arrives late. A product adds its kind to `private.workflow_subject_state` in a new migration when it adds its trigger.
- Access is checked when a job is claimed and when it asks, not while a handler runs. A handler must read through the scoped readers as the job's actor, so a revocation mid-run still stops the read.
- A waiting job is cancelled at the next claim for its consumer, not at the moment access is revoked. With no worker running it stays `waiting` until one does.
- A switched-off consumer, or an old version once a new one ships, keeps its queued and waiting jobs as they are: nothing claims, exhausts or lists them. Retiring a version needs a step that ends its jobs.
- Two reports of the same topic, record, revision and state are one event. A source whose state can recur must send a revision that moves each time, or its second report is dropped.
- A job back from a person's decision is not checked against the record again; its handler must re-read before it acts.
- The cost limit counts what the handler reports. Nothing meters a model call for it yet.
- The recovery list has no link in the navigation and shows at most 200 jobs. It is reached at `/workflows/recovery`.
- `SPECTOR_WORKFLOW_EVENTS` is unset in production, so the page and routes are 404 there. The tables, triggers and functions exist all the same; with no consumer registered an event makes no job.
- The outbox has no reader until Slice 3.
- "Two tabs at once" is tested on one database connection (the test database has only one), so the proposal's row lock is never truly contended in a test. The unique keys on decisions and receipts hold either way; a two-connection test on a real Postgres would prove the lock.

### From F, Slice 1 (scoped readers; 2026-12-22)

- A repeating event or busy block is given once, with its first times, its rule, the day it stops and the occurrences cancelled or moved. Its occurrences in the window are not worked out: the caller works them out, and must not take the first times as the next ones. A guest's answer to a single occurrence is not counted in busy time taken from readable events.
- No test covers a failing busy query, an all-day event at the window's edge, or a pinned note whose client was changed after pinning (the check is in the query).
- The client reader gives name, kind, status and practice area: no email or phone. A workflow that writes to the client needs a contact reader, with its own rule on who may see what.
- A client read has no busy blocks: a client has no team to ask about.
- Tasks have no screen of their own per task, so a task's source opens the task list.
- The readers are not wired to anything yet. Slice 2 is their first caller. Until then they are only reachable with `SPECTOR_WORKFLOW_READERS=true`, which is unset in production.
- Never read against the hosted database: only local and test runs.

### From M5, Slice 1 (invoicing: list, editor, invoice page; 2026-12-22)

- ~~The firm's address, phone and logo are not on the invoice.~~ They are, from the brand the firm publishes (Slice 7a).
- ~~There is no screen for billing settings.~~ Settings, Invoicing (Slice 5d).
- The PDF uses the built-in Helvetica, so a name in a script outside Western European letters won't draw. A bundled font fixes it.
- A void invoice's stored PDF doesn't say VOID.
- The editor's preview can't be seen in the headless browser tests: they check the frame is there, and the stored PDF's bytes.
- ~~The matter record has no Create invoice button.~~ Added in Slice 2a (owner and billing roles, and attorneys).
- The list has no column chooser and no export (Slice 5).
- A matter with no lead attorney can be finalized only by an admin or the owner.
- Paid invoices in the seed have no payment rows (Slice 3), and the seeded firm's matter contacts aren't billing contacts, so new drafts start with nobody under Bill to.
- Ten drafts finalized at the same moment are not tested in the browser: the local database has one connection. The counter's row lock is what orders them on hosted Postgres.
- The browser walk runs on a developer's computer in local mode, not in CI.

### From M5, Slice 2a (time, expenses and rates; 2026-12-22)

- ~~UTBMS task and activity codes have no picker.~~ They do since Slice 5d.
- The seeded invoices' time lines aren't linked to entries: only unbilled work is seeded.
- Time that was on an invoice since voided can't be deleted: it stays on the record. Mark it non-billable instead. The message says so.
- The timer isn't shown in the tab title, and there's no reminder for a timer left running overnight.
- Expenses list the last year only, with no paging or filters; Time has no list beyond a week.
- Rates are set per timekeeper; there are no firm-wide rate tables or rate by role.
- A paralegal opens Rates by its address and sees only their own rate; the tab is hidden from them.
- A receipt is a PDF up to 4 MB, or a photo. A bigger photo is made smaller in the browser first; one the browser can't open (HEIC outside Safari) has to be saved as a JPEG. The host takes a request of 4.5 MB at most, so a longer PDF would need an upload straight to storage, as Messages' files have.
- Receipts are stored but not attached to the invoice PDF (Slice 3 may send them with the invoice).
- A timer left running on a matter its owner can no longer open (taken off the team, or the matter walled) can't be stopped into an entry, and starting another fails the same way: only Discard works. Refusing time on a matter they can't see is right, but the timer should say why and offer to keep the minutes as a note.

### From M5, Slice 2b (pre-bill review and approval; 2026-12-23)

- Write-downs and no charge are set one line at a time. There is no bulk action across lines, and no percentage write-down.
- The approver learns of a request from the invoices list ("waiting for your approval"), not from a notification or an email. Wire it to notifications when Slice 3b adds invoice email.
- A split, a move or a reprice saves the draft and reloads the editor, so the scroll position is lost.
- Repricing changes the lines, not the time entries behind them: an entry taken back off the draft keeps the rate it was recorded at.
- A draft started while the firm did not require approval reads "not required". If the firm then turns approval on, billing staff can neither ask for approval on that draft nor finalize it: an approver finalizes it, or it is duplicated.
- Finalizing adds the lines up at the firm's time increment that day. If the increment changed after a draft was approved, the total finalized can differ from the total approved, with no new approval asked.
- A split is refused off the billing increment (the two parts would round up to more than the line) and when the line's hours were edited away from the recorded time. The editor says so after the attempt, not before.
- Moving work needs the mover to be able to bill on the other matter. Someone outside that matter's team has to ask a person on it.
- If the firm's time increment changes while a draft holds a write-down larger than the line's new amount, finalizing is refused until the write-down is lowered.

### From M5, Slice 3b (send by email, reminders, receipts; 2026-12-23)

- **For the owner:** email is off in production until a mail provider is chosen and `SPECTOR_SMTP_URL`, `SPECTOR_EMAIL_FROM` (and `SPECTOR_SITE_URL`) are set in Vercel. Until then Send invoice says email isn't set up, and nothing is queued. The from-address's domain needs SPF and DKIM records at the provider, or clients' mail servers will mark invoices as spam.
- Nothing calls `/api/cron/billing` on a schedule yet (the plan leaves the schedule to go-live). Until it runs, reminders are not queued, a failed send is not retried, and a bank transfer's receipt is not sent. A card payment's receipt and Send invoice go at once and don't need it.
- With a real processor, a payment confirmed by webhook queues its receipt, and the schedule sends it. Send from the events route too once Stripe's keys arrive.
- The editor's Email and Payment-page preview tabs from the blueprint were not built: the email is previewed in the Send dialog.
- ~~Changes to the firm's reminder schedule are not in the audit log.~~ They are since Slice 5d.
- "Pause reminders" shows only to people who can read the firm's billing settings. A lead attorney who can't sees the paused notice but no button to pause.
- Email wording is fixed: a firm can add a note to an invoice email, not change the template, and reminders carry no note.
- A reminder goes to the invoice's recipients as they were when it was finalized. An address that bounces is not detected: failed means the mail server refused it.
- Delivery sends up to twenty emails a run, one at a time. A firm turning reminders on with hundreds of open invoices drains over several runs.

### From M5, Slice 4a (revising and credit notes; 2026-12-28)

- ~~Credit notes only take money off what is still owed.~~ Slice 4b issues one on a paid invoice, with a refund. Slice 4c can keep it as the client's credit instead.
- With approval on, someone who can't issue a credit note doesn't see the action, and there is no "ask for a credit note" request to the approver.
- The client sees a credit note's number and amount on the payment page but can't download its PDF there. It is attached to the email.
- A credit note is emailed to the invoice's recipients. Email is off on the hosted site until a mail provider is set (Slice 3b), so until then the firm downloads the PDF and sends it.
- A credit note, a recorded payment or a void ends a card payment left at the bank's step. With a real processor, its intent must also be cancelled there.
- "Send again" on an invoice with a bank transfer on its way still asks for the whole amount due in the email. A credit note's email takes the transfer off.
- Revising an uncollectible invoice opens an ordinary draft: finalized, it is outstanding again.

### From M5, Slice 5b (exports; 2026-12-29)

- LEDES 1998B has no field for tax, so tax goes out as an expense line, code E124. A client who needs tax fields takes LEDES 1998BI, which Spector doesn't write.
- A timekeeper's classification (partner, associate, paralegal) is left empty in a LEDES file: Spector doesn't record it. Some clients' systems ask for it.
- ~~No screen shows or edits task and activity codes.~~ The time sheet and the invoice editor do since Slice 5d.
- The LEDES file is the invoice as issued. Payments, credit notes and client credit aren't in it.

### From M5, Slice 5b (the Overview; 2026-12-28)

- Realization and collection are by the matter's lead, not by who did the work. By timekeeper needs the firm's rule for splitting one payment among the people on an invoice.
- An invoice paid into trust (an advance) counts as invoiced and collected under Realization and collection, and not in Collected by month.
- Collected in this month opens the Payments tab, which has no filter by month yet.
- The Overview reads the firm's invoices when it is opened. A firm with tens of thousands of them may want its yearly figures kept instead of added up each time.
- ~~An empty task or activity code on a draft's line is filled from its time entry when the draft is saved.~~ A line says its own codes, none included, since Slice 5d.

### From M5, Slice 5d (billing settings; 2026-12-29)

- **Changing the payment instructions tells nobody.** It is in the audit log with the old and new words. Someone in an admin's account could put their own bank details there, so a notice to the owner is worth adding with email.
- Changing the prefix changes no invoice already issued, and the count goes on: ML-2026-0151 is followed by HO-2026-0152.
- A change to the payment instructions shows on the payment pages of invoices already sent. Their stored PDFs keep the old words.
- The page has no preview of an invoice. The editor's preview shows the memo, footer and instructions.
- `billing_set_reminders` (Slice 3b) is no longer called by a page. It still works, and can be dropped in a later migration.

### From M5, Slice 5d (the firm's lists; 2026-12-29)

- An expense type has no price of its own, such as 25 cents a copy or a rate per mile. Each expense says what one cost.
- A flat fee doesn't go onto a matter's invoices by itself. Somebody picks it.
- An expense line typed into an invoice, not added from Expenses, has no type. In a LEDES file it goes out as E124, Other.
- Two admins changing the same type or flat fee at once: the second save wins. The audit log has both.

### From M5, Slice 5d (task and activity codes; 2026-12-29)

- The timer and the quick entry line take no codes. Open the entry to add them.
- The e-discovery codes and a client's own codes aren't offered.
- An issued invoice's codes can't change. Revise it, or change them on the draft before it is finalized.
- Splitting a time entry leaves its meeting on the first half.
- Flat fees have no task code, so their lines go out in a LEDES file without one.

### From M5, Slice 5d (sales tax; 2026-12-29)

- A client has no tax setting of their own, such as exempt or out of state. Somebody chooses None on each of their invoices.
- An invoice has one rate. A place that charges a state tax and a city tax apart needs one rate for both, by one name.
- There is no tax report. The invoice export has the taxable amount, the tax, its name and the tax credited, by invoice.
- A billing run's drafts are finalized with the rate they have. Only the editor says that a rate has changed since.
- A firm that takes money in as it's paid (cash basis) has to work out the tax due from the payments export itself.

### From M5, Slice 6a (the pre-bill check by code; 2026-12-29)

- **A finding can't be set aside.** A rate somebody chose on purpose is listed at each review until the draft goes out.
- Two entries for the same work in different words aren't matched. Only the same person, day, hours and words are.
- A hearing that moved to another day is found only when its old event was deleted, not when the event itself was changed.
- An agreement that isn't tied to the matter or its client in Spector isn't read, and neither is one uploaded as a file.
- "Quantity" rows in a fee table count toward its total, and aren't matched to expenses.

### From M5, Slice 6b (the agreement's written terms; 2026-12-29)

- It hasn't been run on the real model. The cases are written (`invoices-prebill`).
- The answer isn't kept: another person, or the same one tomorrow, asks again. Whoever approves the draft on its own page isn't offered it.
- A term can be missed, and the panel says so. Nothing says a draft follows its agreement.
- A role is matched only for attorneys and paralegals, which is what the firm has on file. A rate for partners or associates is one to compare yourself.
- A cap, or a flat fee, in an agreement with the client alone is never held against one matter's fees.
- The link opens the agreement, not the clause in it.

### From M5, Slice 6c (time from your day; 2026-12-29)

- **Something the person won't bill for stays in the list.** There's no way to say "not this one". It's left without hours each time, and it's gone from sight on another day.
- An entry recorded here has no task or activity code, on a matter that asks for them too. They're added on the entry.
- A document counts when the person saved it that day. Reading it, or commenting on it, leaves nothing to suggest. Messages and emails aren't read either.
- A call or a meeting written up in Clients is suggested to whoever wrote it, not to a colleague who was there.
- One day at a time, and what ran past midnight is on the day it began.

### From M5, Slice 6e (an invoice from words; 2026-12-29)

- It hasn't been run on the real model. The cases are written (`invoices-draft`, 38).
- One matter an invoice, as invoices are. "Bill Bellhaven for both matters" asks which.
- It starts a new draft and can't change one that's there. It says when the matter has a draft, with a link.
- It gives the model the first 120 pieces of unbilled work. On a matter with more, a choice by words ("leave out the travel") is made among those, and it says so. A choice by person or by days is made by code, among all of it.
- A sales tax, a trust balance or a split between clients isn't taken from the words. What it can't do is said as "Not used".
- An amount goes on only when the words before it (`certain.ts`) and every clause after it, up to the next part (`after.ts`), are ones code knows, so a good request in unusual words can be refused: "$400 for the hearing downtown", when the model takes only "the hearing", "$400 for the filing. Thanks, Dana", or "leave out the travel, and $400 for the filing", where "add $400 for the filing" is read. The page says which amount was left off and by which words, and the person adds it in the editor. The lists can grow with what lawyers really type.
- A clause after the last of several amounts is read as being about each of them only when it says so ("both", "all", "them"). "$400 for the filing and $35 for the courier, that's on us" keeps the courier off and bills the filing, and the page shows the words of each.
- "$500 each for the deposition and the hearing" bills neither and says so. It could be two lines.
- Money off that isn't a discount on the whole invoice, and a retainer, are said and not made. A credit is given on a sent invoice, and a retainer is asked for under Retainers.
- Whether a cost is on another invoice is looked for among the newest 500 costs and flat fees billed on the matter.
- An hourly amount typed for work that isn't recorded ("bill 2 hours for the call") isn't made into a time line. Record the time first.

### From M5, Slice 6d (narrative cleanup; 2026-12-29)

- It hasn't been run on the real model. The cases are written (`invoices-narratives`, 19).
- New words are kept only when every word that says something comes from the line, in its order, and none is lost. A good rewording in other words ("Conferred with" for "Call with") is refused, and the line says that Spector's words aren't shown.
- An abbreviation is written out by its letters, so code can't tell two readings of one apart ("PSA"). A small slip can stay too: one exhibit or several, "prepared deposition" for "prep for deposition". The person sees both before using one.
- Which lines are vague, or bill several things under one time, is the model's to say. Code only checks that a line said to have several has a place where one could end.
- Whether a line says what the firm thinks is the model's to find. The review of a bill doesn't warn about it by itself.
- A line used here isn't changed on its time entry, so billing that entry on another draft starts from its own words.
- What was found goes when the sheet is closed. Pressing the button again asks again.

### From M5, Slice 6c, second part (the words; 2026-12-29)

- It hasn't been run on the real model. The cases are written (`invoices-time`, 20).
- What a description leaves out (strategy, a view of the judge, a settlement position, a legal conclusion) is asked of the model and tested by the cases. Code can only check lengths of time, money, figures, days, quotations, names, a conclusion that says so ("found that"), and whether something was filed, served or signed.
- Who did something is checked for what's filed, served, sent, signed, submitted, argued, settled or finished, and not for other work ("Coldwell drafted a stipulation"). What it was done to isn't compared either: a task "Send the lease" backs "Sent the answer", if the answer is in its details.
- A name with no capital, or one that's also an ordinary word, can pass the check for other clients' names or fail it. The person reads every description before it's recorded.
- What was written isn't kept until it's recorded: closing the page loses it.
- Only what a person wrote in a document is read, by whole lines. A comment, or a line they deleted, says nothing.

### From M5, Slice 7a (the firm's letterhead on its bills; 2026-12-29)

- A PDF and an email show the firm's name when the logo is an SVG. Drawing one there needs a step that turns it into a picture.
- PDFs keep the built-in Helvetica, whatever font the brand has: no font file ships with the app.
- On a dark screen the payment page puts the logo on a white plate. The brand's logo for dark backgrounds is drawn for its color, not for a dark page.
- Some mail programs list the logo in an email as an attachment too.

### From M5, Slice 5c (retainer requests; 2026-12-29)

- **A refund or a dispute on a retainer payment isn't handled.** The simulated processor never makes one. Before Stripe keys go in, both need a screen and their events.
- **Closing a matter doesn't mention an open request.** The closing checklist (`private.closing_items`) doesn't list it.
- **Nobody at the firm is told when a client pays,** a request or an invoice. It shows on the page and in its history.
- ~~A client who pays a retainer by check or wire has to ask the firm how.~~ Settings, Invoicing has instructions for the trust account (Slice 5d). A firm that leaves them empty is asked by its client, as before.
- No reminders for a request. Send again is on its page.
- The Retainers tab shows the newest 500 requests, and its search looks through those.
- Agreements don't ask for the retainer they set. That comes with fee tables and payments there.

### From M5, Slice 5c (budgets; 2026-12-29)

- **The matters list doesn't show budgets.** A column with how much is used, and a filter for matters near or over, would find them without opening each one.
- **One amount for the whole matter.** Corporate clients often budget by phase or by year, and some cap expenses too.
- **Bill clients doesn't mention a budget.** Each draft it makes does.
- **Once told, a lead isn't told again** if an invoice is voided and the work later passes the same mark, until the budget changes.

### From M5, Slice 5a (billing runs; 2026-12-28)

- Each invoice in a run is finalized and emailed from the open page, one after another. Leaving the page stops after the one in hand; the rest stay as they were, to tick again.
- A run bills one invoice per matter. A client who wants all their matters on one bill gets one each.
- A run's invoices go out without a note. A note to one client is sent from that invoice's own page.
- A matter's rates aren't checked before a run: time recorded with no rate goes on the draft at $0.00.

### From M5, Slice 4d (disputes; 2026-12-28)

- Disputes are simulated. With a real processor, `submitEvidence` and `closeDispute` call Stripe's dispute update and close, the files go to Stripe's file upload first, and the bank's decision comes by webhook weeks later.
- A dispute on a payment into trust takes the money back from trust in Spector's records, and only its fee is from operating. With a real processor the firm has to cover it from operating, or other clients' money pays for it. Slice 5's exports should show such a payment.
- Nobody is told a second time as the last day to answer comes near. The first notice, the Payments tab and the invoice say the day.
- An invoice reads *Viewed* when anyone with the link opens its page, someone at the firm included. The drafted answer to a bank leaves it out for that reason.
- Files can be up to 4 MB in all, because the host may refuse a bigger request. A longer record has to be cut down before it is sent.
- With a real processor: `charge.dispute.created` on a payment already fully refunded is ignored and leaves no dispute, so its later updated and closed events are refused each time and the processor keeps retrying them. Record it, or accept and drop them. (Found by the merge review.)
- The Payments tab lists the newest 500 payments, and its month figures are added up from those. An older one shows only while a bank is deciding on it.

### From M5, Slice 4c (a client's credit; 2026-12-28)

- Credit from a matter with limited access is used on that matter only, and new matters start that way. A firm that wants credit to move between a client's matters opens the first matter to the firm, or refunds it.
- Credit is applied whenever there is some. There is no way to leave it unused on one invoice, or to use part of it.
- Credit only comes from a credit note on a paid invoice. A firm can't record an overpayment, or give goodwill credit nobody paid for.
- A credit kept while its matter was open to the firm stays usable on other matters only while it is. If the matter's access is limited later, so is the credit.
- Some states' rules put unearned money in trust. The sheet reminds the person issuing the credit note; Spector doesn't decide it.
- Nobody is told that a client has credit left. The Payments tab lists it, and closing its matter asks about it.
- The Payments tab lists the first 200 pieces of credit, by client. Its total counts all of them.
- The client's page and the invoice's PDF show the credit that was used, not where it came from.

### From M5, Slice 4b (refunds; 2026-12-28)

- Refunds are simulated, as payments are. With a real processor, `refund` calls `stripe.refunds.create` with Spector's refund id as the idempotency key, and the processor's own id has to be kept beside it.
- A refund out of trust is recorded, not checked against what the client has in trust: Spector keeps no trust balance (the plan leaves that ledger out).
- A refund can't be cancelled once made, even while a bank transfer is on its way.
- A failed refund shows on the invoice and the Payments tab. Nobody gets a notification of it.
- Nothing calls `/api/cron/billing` on a schedule yet (Slice 3b), so on the hosted site a bank refund wouldn't settle. The hosted site takes no online payments, so today it only records refunds the firm sends itself.
- The credit note's PDF says what was credited, not what was refunded. The refund email names the credit note.

### From M5, Slice 3a (getting paid; 2026-12-23)

- The payment processor is simulated, shaped like Stripe's PaymentIntents. Stripe Elements takes the card form, and Stripe signs the events, once test keys arrive. Until then the pay page says "Test mode" and takes only the three test cards.
- A bank transfer's settlement day skips weekends, not holidays.
- A pay link is derived from the invoice and can't be reissued or revoked on its own. Voiding the invoice closes it.
- The pay page's limits (20 attempts an hour per address, 10 per link) are counted in the sign-in attempts table, which now also takes a `link` bucket.
- On the hosted site the pay page takes no card or bank payment (`SPECTOR_BILLING_TEST_PAYMENTS` is unset): it shows the invoice, its PDF and the firm's payment instructions. Turning the flag on for a real firm would let a test card mark an invoice paid.
- Rotating the server's secret changes every pay link, but an old link's hash stays in `invoice_pay_links` until that invoice's link is copied again, so a leaked old link keeps working. A per-link version and a Revoke action fix both.
- A card payment left unfinished is ended in Spector when the next one starts. With a real processor the intent must also be cancelled there.
- The Payments tab sums its month figures from the newest 500 payments. Past that the figures are short; sum them in SQL.
- **For the owner:** an attorney who can read a matter can record a payment on its invoices, into trust included. Say if that should be owners, admins and billing staff only.
- ~~Refunds are not modelled.~~ Added in Slice 4b. Chargebacks (disputes) are Slice 4d.

### From Docs templates (M4 Slice 6a, 2026-12-22)

- Templates can't hold images yet: Save as template refuses a document with one. A template's own images, copied into each document made from it, are a follow-up.
- A firm template's text can't be edited in place. Make a document from it, change that, save it as a new template, and remove the old one.
- The fields a document's record couldn't fill are chips the writer types over, one at a time. There's no Variables panel as Agreements has, and no "ask once" for a missing value (phase-4-templates.md, Slice 3).
- Docs reads the record's values with its own copy of the queries `createAgreementOn` runs (`server/docs/templates.ts`). Move both onto one shared reader when M6 next touches it.
- A pending template's name blocks the same name for others, who can't see it ("The firm already has a template with that name").
- Spector's starters use three Terms fields of their own (`Terms.Amount`, `Terms.Days`, `Terms.Term`), named from their keys ("Amount", "Days", "Term"), not from Agreements' list.
- Remove's second click is a 4-second inline "Remove for good?". A dialog may suit it better once the gallery has more actions.

### From the clause library in Docs (M4 Slice 6b, 2026-12-25)

- Nobody approves a clause before others use it, in Docs or in Agreements. The blueprint calls them approved: that comes with Phase 4's versions and approval ([phase-4-templates.md](phases/phase-4-templates.md), Slice 2).
- A clause saved from a document can't be changed as a document. Put it in one, change it, save it as a new clause and delete the old one. Editing its text on Agreements' Clauses page works, and takes away its numbering, tables and colors (the dialog says so).
- Clauses go in the page's text only, not in a header, a footer or a footnote.
- A clause holds no images, as templates don't.
- A clause's own styles aren't kept: Heading 2 looks as the document it goes into draws Heading 2.
- Chat's clause list (in an agreement) reads every clause as agreement text, those saved from a document too.
- With the caret in a list, a clause that isn't a list of the same kind goes after the whole list, as the dialog says. In a contract that is one long numbered list, that's its end. Google Docs would put it after the item and carry the list on below it. That means splitting the list, its numbers kept, and while suggesting too.
- A numbered clause put in between two parts of a list that goes on (Continue numbering) is counted by the second part, as any list put there is. The list below then starts later than it did.
- A client's name is found as one run of text: with half of it bold, it stays as typed. What's saved is shown before it's kept.
- The preview in Insert > Clause counts from 1, also where the clause will number on from a numbered heading (1.1).

### From Docs acceptance: the side-by-side with Google Docs (M4 Slice 9, 2026-12-25)

What Google Docs has and Docs leaves out, and why. None of it is on the blueprint's Small list.

- Move a paragraph up or down (⌃⇧↑ and ⌃⇧↓): moving takes the text out and puts it back, which would drop the comments on it. Comments would have to follow a move first.
- Headings 4 to 6, small caps, columns, borders and shading of a paragraph, space before and after a paragraph set apart, bookmarks, equations, drawings, charts, and voice typing.
- Repeat the last action (⌘Y with nothing to redo), compact controls (⌃⇧F), and the zoom keys, which stay the browser's.
- Keys to go to the next or previous misspelling, comment, suggestion, footnote, header or table; the letters that work on a comment that has the keyboard (R, J, K, E, U); and the keys that resize or turn an image.
- Capitalization over several stretches makes a suggestion for each. The suggestions library can't share one between blocks safely: accepting it would join the paragraphs.
- The message "Fill in …" after a document is made from a template can be gone before a slow page has loaded.
- Loading blocks with an `aria-label` and no role, which axe reports, outside Docs: the client and matter pages' data quality, duplicates, discovery, negotiations and records.
- Undo after Capitalization: a comment that ends in the middle of a word can lose that word's other letters. Comments on whole words keep them.
- A comment on words whose capitals were changed in Suggesting loses its words when the suggestion is accepted, as with any suggested replacement: the comment is on the struck text. The comments panel still shows it.
- Rejecting a change of capitals over text a colleague had suggested takes their suggestion out with it: the suggestions library really replaces suggested text, so there's nothing of theirs left to go back to. Undo brings it back.

### From Docs, the small issues of Slice 3 (M4, 2026-12-25)

- Justified text loses its justification on the line before a page's end, when the page ends inside a paragraph.
- The space after a Title, a Subtitle, a rule or a heading can differ by a few pixels when a page ends there.
- Zoom lays out the whole document again and can shift the view.
- An edit's own pages can wait for the half-second pause when an older layout is still on its way, and typing in a block that a page starts inside measures once more a key.
- Lists pasted from Word: "Article I", "1.01" and a list that starts at "(a)" stay as typed text, and "1)" becomes "1.". Nobody has pasted from a real Word yet.
- A list dragged in from Word and dropped in the middle of a line can lose its first number: the caret is looked at, not the place it's dropped.
- Two people's suggested deletions that meet over a paragraph's end: Accept all leaves the paragraphs apart. One person's join them.
- A table column dragged very narrow, after the page was made wider, can jump wider when it's let go.

### From Docs AI, handing work on (2026-12-29)

- A card for an event has no guests, place, reminder or repeat, and one for time has no task code and is billable: they're set where it's made. A task can't be given to a client.
- A message goes in the matter's channel, or the client's when the document is on no matter. It can't go to one colleague. A matter whose channel is archived has none.
- What's brought in with @ isn't read for a card, which says so. The link and the document's name go in a task's or an event's notes, and the card doesn't show them before Confirm.
- When the last card is dismissed, the keyboard is left on the page and not back in the question box. It's so in the live chat too.
- A request that turns out to be a question is asked again as one, which uses two of the day's questions.
- The next question in the panel isn't told what was put on cards, so "make it Tuesday" is read as being about the document. The card itself can be changed.
- A day the document counts from something else ("within ten days after the payment") is left open, even where the document gives the day it counts from.
- Home's chat doesn't offer these cards yet: it changes what's there, and drafts messages. The cards and what confirms them are shared, so it needs only its own prompt to.

### From Docs AI, beside Gemini in Google Docs (2026-12-29)

Gemini has these and Docs doesn't. Most useful to a lawyer first:

- Write in the style of another document ("like our last demand letter"). Draft with AI takes the firm's template and clauses, and @ brings in a document's words, not its manner.
- A selection made into a list or a table, two paragraphs made one, or a paragraph split, on request. A change keeps the paragraphs it was given.
- Prompts a person or the firm saves and picks again.
- A thumbs up or down on an answer. Without it nobody hears of a bad one.
- Reading aloud, and dictation. The computer's own both work in the page.
- Questions about Docs itself ("how do I add a header?"). Search the menus finds the command.
- Pictures and diagrams.

Comments:

- Spector doesn't write comments of its own ("read this and comment on what's unusual"). What it finds is in the panel, with Proofread and the check against the records.
- A reply rests on the thread's own document. Someone who wants the firm's records asks in the panel.
- Make this change isn't on a phone, like every other change by Spector.
- None of it has been run on the real model.

### From S, Slice 18 (legal templates; 2026-12-23)

**For the lawyer who reads the library.** Every template is at `/legal-templates/<slug>`. All 683 law links were opened in December 2026 except Delaware's code site and one USCIS policy page, which refuse automatic checks. The Texas, Florida, California, New York and federal figures on the linked pages were read against the law's own text.

- **The 59 that were held back have been read** (Dec 24, 2026) and have their Mondays. 23 changed on the way: `job-application` now prints Massachusetts's and Maryland's own notices about lie detector tests, `rent-increase-notice` has the 2027 limits, `booth-rental` names the two states that ban it, `donor-receipt` has Florida's and Pennsylvania's words.
- **Start with these**, because an official summary or a law firm's stood in for the law's own text on one point: `layoff-notice` (New Jersey), `insurance-claim-dispute` (Texas), `injury-demand-letter` (Tennessee, Kentucky), `cease-desist-letter` (one year to sue in California, New York and Texas), `common-interest-agreement` (New York, Texas, Delaware), `business-associate-agreement` (Texas), `living-trust` (California), `horse-sale` (Kentucky), `known-donor-agreement`, `contingency-fee-agreement` (New Jersey, Connecticut), `rental-application` (New York), `activity-waiver` (Virginia), `cohost-agreement`, `aesthetic-consent` and `vehicle-payment-agreement` (Pennsylvania's 6 percent).
- **These carry a figure that changes by the year:** `rent-increase-notice` (the states announce the next limit each September), `notice-of-appeal` (the fee), `small-claims-statement` (California's limit) and `personnel-file-request` (which states).
- **These eleven were held for the same reason and confirmed on Dec 23:** `last-will`, `power-of-attorney`, `health-care-proxy`, `hipaa-authorization`, `offer-letter`, `independent-contractor-agreement`, `promissory-note`, `bill-of-sale`, `commercial-lease`, `discovery-plan` and `privilege-log`. Four were corrected on the way. `commercial-lease` had said Florida asks for witnesses on a long lease; nothing supports that, so it's gone.

**Smaller things left:**

- The library is in English only.
- A new template needs its file, a line in `library/index.ts`, a law link that opens, and `node scripts/build-site-og.mjs <site> templates templates-<shelf>` if it becomes one of a shelf's first seven.
- Law links go out of date. Nothing checks them on a schedule yet.

### From S, Slice 19 (practice pages; 2026-12-23)

**For the lawyer who reads the site:**

- **Family law.** The nights at which child support is worked out another way: Florida 73, New Jersey 104, North Carolina 123 (its 2027 worksheet, in force January 1, 2027) and Illinois 146 (`nights.ts`). Read at each state's own page in December 2026. North Carolina's changes with its worksheets, so check it again each January.
- **Estate planning.** Who has to be there to sign a will, a power of attorney, a health care proxy and a living trust in California, Florida, New York and Texas (`signing.ts`). California and New York were read on public.law, a private copy of the codes, because the states' own sites refuse automatic checks.
- **Litigation.** The dates assume a private defendant served in the United States, in federal court, with no waiver and no judge's order (`served.ts`). The page says a judge, a local rule or a waiver can change them, and that the federal government has 60 days.
- **Business law.** The ownership table treats a SAFE as post-money: the money divided by the cap, counted before the round. It leaves out an option pool made larger in the round, interest, discounts and side letters. The exact words of Y Combinator's form on the unissued pool weren't confirmed.
- **Real estate.** The deed checker reads bearings, feet, rods, chains and Texas varas. It draws a curve as the straight line across it, and the page says so. It isn't a survey.

**Smaller things left:**

- The comparison on `/for/business-law` and the one in Docs are two pieces of code. If Docs gains "changes nobody mentioned", use one.
- The five pictures on the landing page are cut from the practice pages' heroes. After changing one of those heroes, run `node scripts/build-practice-doors.mjs <site> <page>` and `node scripts/build-site-og.mjs <site> <page>`.

### From S, Slice 20 (Meetings and Messages pages; 2026-12-23)

**Messages:** what its page promises is on `main`, checked in M3's Slice 7. A change to who reads a channel, what a closed matter does to it, or how long messages are kept has to change the page too.

**Meetings:** `main` has no recording, transcripts or AI notes. The first question and the line under the consent panel both say so. Change them when that ships.

**Pictures to retake after a change:**

- Either page's hero: `node scripts/build-product-scenes.mjs <site> <page>` for the pictures other pages link with, and `node scripts/build-site-og.mjs <site> <page>` for the share picture.
- The sample firm's Meetings or Messages screen: `public/site/try-meetings.webp` and `try-messages.webp`, which the Pricing page shows.

### From S, Slice 21 (free citation checker; 2026-12-23)

- **It leans on one outside source.** Every volume comes from Harvard's Caselaw Access Project (`static.case.law`). If Harvard moves or withdraws the files, volumes already asked for can keep working from the edge's copy for a while, and every other citation becomes "We can't open this volume here" with a link to the page. Nothing watches for that.
- **The scans end about 2019.** Newer volumes can't be opened, so the page checks only that the court, the volume and the year fit. Free Law Project publishes data that would fill the gap. It's a large download and a new index to keep, so it needs the owner's yes.
- **Harvard's lists have holes and slips.** A case is missing now and then, and a few names and dates are wrong. That's why an empty page is a question and not an error, and why the page never says a case is made up. Of the regional reporters (A.3d, P.3d and the rest) it has only some of the cases, and the page says so.
- **The years are estimates.** `series-data.ts` is fitted from citations counted in Harvard's files, the year printed on each volume, and an even pace. Checked against 80 well-known cases, 74 were exact and none was off by more than a year. N.Y.S.3d has no count, so the shelf says it isn't drawn. The U.S. Reports and L. Ed. 2d are carried on at their usual pace from 2014.
- **The limit is per server.** 300 volumes a visitor in ten minutes, counted in memory, so each running copy of the site counts for itself. If someone pulls the whole library through us, move the count into the database.
- **PDFs.** The page asks people to paste the text. Reading them needs a new library.
- **The example case.** *Quill* and *Wayfair* are used because Spector's own list of overruled decisions has them (`packages/sources/data/loc-overruled.json`). Keep the example on that list.
- **Privacy** (section 2, "What we keep") says how the checker works and what we count. Change it with the code.

### From S, Slice 12 (article library and Legal AI pages; 2026-12-23)

**For the attorney who reads the library.** 140 articles state law, and none comes out until someone has read it. [content-library.md](content-library.md) has the reading order, and how to sign one off and give it a day. At two a week, 140 articles take 70 weeks. Two other pages show without it and need the same reading: the AI policy on `/ai-for-law-firms` and the table of duties on `/ai-for-lawyers`. This is the law that changed lately, or is about to:

- **AI and lawyers.** California's Senate Bill 574, from January 1, 2027 (`chatgpt-for-lawyers`, `generative-ai-for-lawyers`, `how-to-use-ai-for-contract-review`, `legal-disclaimer`, and the pages `/ai-for-lawyers` and `/ai-for-law-firms`). The New York State Bar Association's October 2026 guidelines, and the February 2026 ruling on privilege and public AI tools (`chatgpt-for-lawyers`).
- **Hiring.** The federal contractor rule from January 22, 2027, and the $2,000 threshold for Form 1099-NEC (`independent-contractor-agreement`). Washington's ban on non-competes from June 30, 2027, and Illinois's new pay limit from January 1, 2027 (`non-compete-agreement`, `employment-agreement`). The labor board's severance rule, which its general counsel asked the Board in August 2026 to overrule (`separation-agreement`, `non-disparagement`).
- **Building.** California's 5% limit on retainage, for contracts since January 1, 2026 (`construction-contract`).
- **Privacy.** The California revenue test, which rises on January 1, 2027 (`privacy-policy`).
- **Companies and courts.** Delaware's 2025 change to which records count (`board-minutes`). New York's affirmations in place of affidavits, since 2024 (`affidavit`). Florida Bar filing fees since July 2026 (`lawyer-advertising-rules`). New York's advertising rule, which dropped the "Attorney Advertising" label on June 1, 2026 (`lawyer-advertising-rules`, `legal-disclaimer`, `virtual-law-firm`); Cornell's copy of the rule still showed the old text on December 24.

**For the owner:**

- The Legal AI pages and the Privacy draft say "We don't use your work to train AI models". Confirm it against the signed Anthropic terms.
- `hipaa-compliance-for-law-firms` tells a firm to talk to us before it puts patient information into Spector. Decide whether we sign a business associate agreement, and who answers.
- Nothing counts visits, template downloads or sign-ups from an article. The blueprint asks for Vercel Analytics and Google Search Console, and without them nobody can tell which pages work. Adding them needs a yes, and a line in the Privacy draft, which says we use no analytics cookies.

**When a feature ships, these lines change.** `grep -rn "Spector doesn" apps/web/content/library` finds most of them.

- Online payment (Stripe's keys): `law-firm-credit-card-processing`, `engagement-letter-automation`, and the first question on `/product/invoices`.
- Email (`SPECTOR_SMTP_URL`): the same question on `/product/invoices`, the lines that say to send the PDF yourself (`law-firm-billing-guidelines`, `ledes-billing`, `retainer-invoice`), and the lines that say the firm sends the signing link itself (`docusign-for-lawyers`, `legal-client-onboarding`, `offer-letter`, `independent-contractor-agreement`).
- Trust accounting: `best-legal-ai`, `law-firm-billing-software`, `law-practice-management-software`, `clio-alternatives`, `mycase-alternatives`, `iolta-accounting`, `trust-account-reconciliation`, `evergreen-retainer`, `attorney-retainer-fee`, `virtual-law-firm`, `retainer-invoice`.
- Client sign-in: `client-portal-for-law-firms`. Live calendar sync: `google-workspace-for-lawyers`, `microsoft-365-vs-google-workspace-for-lawyers`.
- AI drafting or AI edits in Docs: `/features/ai-contract-drafting`, `spellbook-ai-pricing`. Chat that reads the calendar or invoices: `/features/ai-legal-assistant`.
- Single sign-on, SOC 2, retention rules: `/ai-for-law-firms`, and "Not yet" in `components/site/ai/shell.tsx`.

**Smaller things left:**

- Prices on 32 pages were checked on December 23, 2026. Nothing rechecks them, or the links to sources.
- Clio's price page refuses automated visits, so its prices and plans come from a November 2026 review by Solo Practice University. A person should open <https://www.clio.com/pricing/> and confirm them. `grep -rln "coop/clio-manage" apps/web/content/library` lists the pages.
- The blog page holds all 180 cards, so a search engine reads every one. Search and Subject narrow them in the browser. Without JavaScript, a link to a subject opens the whole list.
- A number typed into the billable hours calculator in the first moment, before the page has woken up, is lost.

### From S, Slice 23 (what comes out, and when; 2026-12-23)

- **Sign-up is closed on the live site.** What the owner does to open it is in [s-site-and-directory.md](phases/s-site-and-directory.md), "Going live with S2". People who leave an email are answered by hand.
- **Once there's a real domain,** add it to Google Search Console and send it the sitemap. Look at Page indexing each week: if "Crawled, currently not indexed" grows faster than pages come out, slow the Mondays down and improve what's there before adding more.
- **`/try` shows Invoices as they looked before M5's Slices 2b to 3b:** no Payments tab, approval request or Send invoice.
- **Invoices by email (M5, Slice 3b) will go through a mail provider.** Once the owner chooses one, name it in the Privacy policy (`components/site/legal/documents.ts`).
- **When card payment is on for real firms,** change the first question on `/product/invoices`.

### From M0, the chat box (2026-12-23)

- **A message or a letter isn't written from the matter's fact sheet or records yet.** It's written from the documents named, attached or kept (owner, 2026-12-24); the box says the fact sheet isn't read before it's sent.
- **A text can't use the checked answers above it in the chat.** Its writer sees the member's own messages, the documents and earlier texts, never a fixed-order answer. "Email Marcus about that" is written from the question and the document, not from the answer. The owner decides whether it may.
- **What a written text says isn't checked against its document, only its quotations are.** Its label says so.
- **The writer isn't told who is asking.** An email ends with "[your name]" unless the document it's written from holds the member's name. Giving it the name means a prompt change and a paid live run.
- **A written email has no Copy button of its own.** Selecting it offers Copy. A button would have to leave out the line under the text for the member ("To check before you send it").
- **"Translate the lease into Spanish" is answered in points**, as before: it's read as a question about the document. So is "Turn this into a motion".
- **The prompt changes (`2026-12-23.1`, and the writer's `2026-12-24.1`) have only run on recorded replies.** A paid live run needs the owner's yes.
- **When the first integration really connects:** put its id in `connected` in `server/composer/names.ts`, and "email" gets its logo. What Send does with it still has to be built: until then Spector writes the message and the person sends it, and an app's chip says so.
- **A kept document is read as it is when the question is sent.** If it changes between two questions, the second answer reads the new words and nothing says so.
- **"Busy then" reads the firm's calendars only,** the member's and those of colleagues in the sentence. Someone outside the firm is never shown as busy.
- **Two boxes are still plain:** the one visitors use, and the drafting panel in Agreements. The parts in `components/composer/smart/` are built to be reused there and "on every page".
- **Home can't be typed in until its scripts run.** Its first HTML is a placeholder until the page knows whether a check is open. A chat's page has the box from the start, and keeps what is typed while it loads.
- **A range of times stays words.** "Friday 2-3pm" makes no time chip; the person picks the time on the event. "Friday at 2pm" works.
- **"Bill Acme" is a question while Acme isn't a client.** Bill may be a person. "Bill" and a client's name starts an invoice.
- **A browser test leaves a record behind.** `local-records.spec.ts` adds "Diligence medical summary.pdf" to matter 2026-0003 and keeps it, so `local-review-tables.spec.ts` counts three documents where it expects two when both run in one go (seen once, in a full run on 2026-12-23). Each passes alone, and this work changes neither.

### From S, Slice 25 (the Share tab; 2026-12-24)

- **The numbers are close, not exact.** "The same visitor within half an hour" is remembered by each running server for itself, so two servers can each count one reload. An office behind one network address counts once in half an hour. A visitor whose browser runs no scripts isn't counted.
- **The print file is a picture** at 600 dpi in RGB, so it looks the same in any alphabet and typeface. A shop that asks for CMYK or live type converts it, or asks for a designer's file.
- **Nothing should be printed before the real domain.** While `SPECTOR_SITE_URL` is a temporary address, the card says so.
- **What someone changes on their card stays in their browser**, so another computer starts from the page again.

### From S, Slice 26 (lighter pages; 2026-12-24)

- **Parts far down a public page could wait to be laid out until they're near** (`content-visibility: auto`). Measured on the landing page, it takes another fifth off a slow phone's work. Left out, because a reload halfway down the page, or a link to a part of it, can land in the wrong place while the browser guesses the heights.
- **The first document someone opens on a slow connection** can show its words in a stand-in typeface for a moment, now that the real one isn't fetched ahead. The stand-in is cut to the same widths, and Docs lays its pages out again when the real one arrives.
- **`components/modules/` holds seven screens nobody can reach**, the invented layouts from before the products existed, with their tests. Each can go once its product is built. Keep `shared.tsx`: the sign-in screen uses it.

### From S, Slice 27 (the sample firm's chat; 2026-12-24)

- **Retake the pictures when the chat box, an answer or a sample document changes its look:** `node scripts/build-library-shots.mjs <site> [name…]` in `apps/web` takes the article library's five and Pricing's two (`try-ask`, `try-ask-m`). Their captions say what the screen shows, so read those too.
- **Recorded answers go stale by themselves.** When the real chat learns to read something more (the calendar, invoices), or its writing changes, the sample's 51 answers don't. `data/answers.ts` and `data/texts.ts` are read again then.
- **A button on the workspace's own pages, pressed before the page works, still does nothing.** Only Send in the chat box keeps it. The public pages, sign-in, onboarding, `/try` and a firm's intake, signing and payment pages have `KeepsEarly` (S28, `components/shell/keeps-early.tsx`), and it can go around a workspace page too, inside the `<Suspense>` that holds it.
- **The client portal's pages don't have it.** Their forms are sent without the page's scripts, words and all, so nothing typed is lost. Only Show password and the switch between signing in and joining do nothing when pressed early.

### From S, Slice 7 (advertising rules; 2026-12-24)

- **Florida's Rule 4-7.22** has requirements for anyone who publishes lawyers' listings together and gains from the referrals. A lawyer should say whether the directory is one, before Florida lawyers are listed.
- **The rules were read by us, not by a lawyer.** All 51 were read on December 24, 2026, in each state's own words. Read them again each year: California's changed in January 2026 and New York's in June.
- **It looks for common problems, not every one.** A sentence can break a rule in words the list doesn't know, and a page with no notes hasn't been approved by anyone. The screens say so.
- **A firm page's older versions aren't kept.** A lawyer's are. The firm's log says when its page changed, not what it said before. Keeping them needs a table like `member_profile_versions`.
- **There are no reviews or testimonials on a page.** If they're ever added, start with the rules: Arkansas doesn't allow testimonials, and Florida and South Dakota ask for a sentence beside each one.
- **New Jersey asks for a copy of a website every month, and Connecticut every three months.** Spector keeps every version with the days it was up instead, which shows the same thing. A lawyer should say whether that's enough.
- **Filing an advertisement with a state isn't covered.** Florida, Nevada and Mississippi don't ask for it for a website. Connecticut and Louisiana weren't checked.
- **Copies published before this have close dates, not exact ones.** Where a firm approved a copy that was later replaced, the day it was sent for approval stands in for the day it went up.
- **Spector doesn't check certifications**, and the page says so beside each one.

### From M3, Slice 1 (Messages: the frame and live channels; 2026-12-24)

- **Opening a long channel misses the plan's 300 ms on some runs.** A production build on a laptop shows the newest messages of the 10,000-message channel in 230 to 630 ms; the database's share is a few milliseconds. The browser test's gate is 900 ms (1.5 s on the dev server, three times either on CI). Measure on hosted before tightening it.
- **The offline-retry browser test only passes on a production build**, because the dev server drops the page when the browser goes offline. `e2e:messages` sets `SPECTOR_E2E_BUILD=production` for that reason.
- **A conversation you just left can stay on the page, hidden**, so a test that looks for text in "the" conversation has to ask for the visible one (the typing test does).

### From M3, Slice 2 (Messages: the composer and the message; 2026-12-24)

- **Files haven't been tried on hosted storage.** The migration makes the private `message-files` bucket, and the server uses the `SUPABASE_SECRET_KEY` it already has. The tests use Supabase's own client with made-up answers. Attach, open and delete a file on production once.
- **A message with files can't be scheduled.** The composer says so.
- **PDFs open in a new tab**, not in the preview panel the plan asks for.
- **A file's link works for 5 minutes after its message is deleted**, for someone who had just opened it.

### From M3, Slice 3 (Messages: threads, direct messages and Activity; 2026-12-25)

- **A reminder, or a message, needs a page of Spector open to notify you.** Otherwise it waits in Activity, Later and the badges. The dialog says so. Email and phone notifications come with hosting (the plan's own call).
- **Activity shows the latest 50 of each kind, and Later the latest 100 in each tab.** Neither has a "show more". Threads and conversations do.
- **A task can't be unlinked from a message.** Deleting the task takes its card away.
- **⌘N and ⌘⇧T are Chrome's in an ordinary tab.** They reach Spector only where the browser lets them (installed as an app, or in some other browsers).

### From M3, Slice 5 (Messages: search, history and holds; 2026-12-25)

- **Whatever deletes a matter's papers later has to keep those of a matter on legal hold.** Closing a matter asks about its hold (O, Slice 5), and deletes nothing.
- **A hold covers the matter's channel only.** Direct messages, documents and email aren't in it, and the dialog says so. A firm that has to keep those needs holds in Docs and in Email too.
- **A limit covers messages only.** A firm can't write rules for its documents, email, chats or checks, and the site says so (`components/site/ai/law-firms.tsx`, `components/site/ai/shell.tsx` and `components/site/product/security.tsx`).
- **An export holds up to 4 GB of files and has five minutes to finish** (`export.ts`, and `maxDuration` on its route). A bigger channel is refused with the reason. If a firm reaches that, make the ZIP in the background and send a link to it.
- **`from:` doesn't know people who have left the firm.** Their messages are found by their words, not by their name.
- **Search's Channels and People show the first 50 that match,** without a "Show more". Messages and Files have one.
- **On a phone, Back needs the browser's Navigation API to return to the list you came from.** Without it, Back goes to Home.
- **On a phone, one Back can do nothing.** That's after a reload with a thread open, or after following a link in a thread to the same conversation: the step the thread took is still in the browser's history.
- **An open page shows messages that a limit has deleted since,** until it's reloaded. Nothing can be done with them, and they're gone from the database.
- **After a reload, a message that wasn't sent can show beside its own draft.** The draft goes once the message is stored.

### From M3, Slice 4 (Messages: channels and the sidebar; 2026-12-25)

- **When a private channel's only member leaves the firm, nobody can open it.** Its messages stay in the database, and an export can't have them. Decide whether it should pass to an owner, and whether they'd be told. Someone who leaves it themselves is warned first.
- **A private channel can be left with no manager for a moment,** when its last two managers leave at the same time. An owner or admin who's in it can still manage it.
- **A tab left open from before this slice doesn't tell of reminders** until it's reloaded: the page's new code asks for them.
- **A client's or a matter's channel shows no number of members in the channel list,** because each member's access would have to be asked for. Its header and its details have it.
- **A notification can come up to 20 seconds after its message** while no tab has Messages open: one tab asks every 20 seconds. With Messages open it's told at once.
- **A command you're typing shows others that you're typing,** as any message does.
- **There's no sound,** and nothing in the menu bar or the dock but the tab's title.
- **`/remind` takes one time** ("tomorrow at 9", "in 20 minutes", "Jan 5 at 2pm"), and nothing that repeats ("every Monday").
- **Outside Messages, a connection that goes while a page is on its way still takes the page away.** Next then loads the address in the browser, which shows its own error page. Messages holds such a request until there's a connection (`holdPages` in `components/messages/connection.tsx`). It could move to the shell, for every page of Spector.
- **In other modules' lists, a search typed before the page is ready is ignored.** The field shows it and the list doesn't answer until another key is pressed. Messages' lists read the field once they're ready (`useLeftWords` in `components/messages/left.ts`).

### From M3, Slice 7 (Messages: acceptance; 2026-12-25)

- **A search for "matter", "client", "document" or "event" also finds messages that name one with @,** whoever looks: a chip's kind is part of the message's stored words.
- **In a firm with thousands of conversations, the names for search, # and @ take 0.7 seconds,** beside the page. Until they're there, `in:` and # offer nothing. Search in every conversation for a word that's in most messages takes 2 seconds.
- **A record's name isn't in the search until its chip is.** Messages from before this slice have links, and a link is found by its address only.
- **There's no Jump to date,** and nothing that says how far up you've scrolled but the date at the top. A message that comes while you're up there shows in the sidebar's Unreads, and not over the conversation itself.
- **A channel's name, completed with #, is sent as plain words.** Everyone in the conversation reads it, also when it's a walled matter's channel, whose name is the matter's. It has been so since Slice 1. Recommended: a reference like the chips for records, which only names a channel to those who may open it.
- **A mark you set on your own message is lost** when a message you scheduled goes out in that conversation, or when its client is merged into another. A mark on a colleague's message stays. `private.deliver_scheduled` and `private.merge_client_channels` would have to count `channel_prefs.unread_from`.
- **There's no time entry from a message.** The blueprint has it "with billing", and time entries are here now. The Time page would take a new entry's matter, day and words from its address, as the calendar's page does for Create event (with M5).
- **The help center has nothing on Messages.**
- **The sample firm at `/try/messages` draws a Messages of its own** (`components/try/messages.tsx`), simpler than the app's, and the picture on Pricing is of that one.
- **@Spector, Catch me up, summaries and search answers** wait for a live key (Slice 6).

### From the chat walkthrough as a lawyer (2026-12-24)

Fixed in the same change: a "case: point" list is checked point by point; a Research answer that runs out of room is written again with less thinking, and a question with no reply after 270 seconds gets one saying so; the chat's first message stays in view past six turns; an answer no longer repeats its label; event titles drop "for 30 minutes".

- **Research searches case law first (2026-12-26), with gaps.** A Research answer now runs up to two CourtListener searches before it is written and is asked to cite only the cases found (`findCases`, `searchOpinions`). Still open: (1) nothing in code stops a case named from memory, so it is caught only by the checks after the answer; (2) the first three found opinions are read for two passages each (2026-12-26); the rest carry only CourtListener's excerpt, and a holding still needs the support check or a read; the search itself can miss a leading case (the first production run missed New York's 1995 no-duty-to-mitigate decision), which the answer may now name with "not found by the search"; (3) the searches now run in the state's appellate courts, its federal courts and the US Supreme Court when the question is about one state's law, and widen to every court when those hold fewer than three cases (2026-12-27); trial courts are not searched, and a question about federal law or more than one state still searches every court; (4) the answer's label now says it came from a case search and how many cases were found, and code marks a case the search did not find (2026-12-27); the chat still shows no "searched" step while the search runs (UI, held while the redesign runs); (4a) on the dashboard, choosing Research and then writing a direct question ("Research whether, under New York law, does a landlord ... ?") switched the box back to Answer, so no search ran (seen on production 2026-12-27); fixed in the words' rules on 2026-12-27: a question written after "Research whether", "Find cases" or "Build a strategy" stays Research or Strategy; (4b) CourtListener allows this key five requests a minute and 125 a day (its own words on 2026-12-27, when the day's were used up by about 45 requests to read its courts list and a dozen production test turns), shared by the Research search and the citation checks: about twenty Research turns a day for the whole product, and once it is reached nothing is looked up and no case citation is checked against it until the next day; the answer says which limit was reached; a higher allowance from CourtListener is the owner's to arrange and is needed before real use; so a Research turn sent within a minute of an answer whose citations were checked can find the limit reached and look nothing up (seen on production 2026-12-27); (5) a Research question sent with a document is composed in the fixed order, where found cases have no source kind yet; (6) no live run yet: test on production, then record a conversation eval for it; (7) on recorded fixtures and in local mode the search-writing call has no recorded reply, so every Research turn there reads "no case law was looked up"; (8) a reader who leaves mid-search stops at the next search, not at once (each request ends within its own 15 s limit). Chat answers are written at `high` effort at most, Thorough included (`chatComposer`, 2026-12-27); no live eval covers conversation or Research answers.
- **A check run from the composer doesn't come back into the chat.** It opens its own screen and sends no chat id (`postCheck`). The checks Spector runs on its own answers do reach the next question since 2026-12-25 (`checkedOf`).
- **The support reviewer's new wording needs a live eval.** Its reason now says what the case holds first (prompt `2026-12-25.1`, rule 6 only). The recorded evals don't exercise it.
- **A source that rate-limits stalls the check** with no message until it gives up.
- **A drafted letter stays a chat message.** There is no "save as a document" on it.

### From M1, Slice 4 (shares and access requests; 2026-12-24)

- **A request can outlive its reason.** When whoever asked gets in another way (they're added to the team, or the matter opens to the firm), or the matter is deleted, the request stays waiting until somebody answers it.

### From M6, Slice 27 (after an engagement is signed; 2026-12-25)

- **A lead who's confirmed and then taken off a walled matter's team still counts as confirmed**, so the matter can open with a lead who can't read it.
- **When a checklist fails to open, only the log says so.** The signature stands. `private.agreement_onboard` runs it again; nothing on screen does. Merging two clients in the same moment one of them signs could cause it.
- **A copy of an agreement whose template was deleted isn't an engagement any more**, so signing it opens no checklist: Duplicate copies the template, not the kind of agreement. It can copy both once `20261224012460` is on the hosted database.
- **A closed matter's checklist can't be finished**, so it's hidden rather than settled. A matter closed with a conflict keeps one nobody can complete.
- **A step finished on the wrong matter still counts there.** It stays when the letter comes off, so that matter's own checklist shows it done later.
- **An attorney who neither wrote nor sent a letter isn't shown it in the queue**, though they may be the only one who can see the matter it's for. The database would let them file it.

### From M6, Slice 25 (a chat that stays with its agreement; 2026-12-25)

- **The agreement's name on a chat's page doesn't always open the panel.** When the agreement was opened earlier in the same visit, Next brings back the kept page, and `agreement-view.tsx` reads `openAi` only when it first mounts. `cameSigned` just above it shows the pattern to follow.
- **Back can show a chat without its latest questions**, when more was asked in the other place since. Refresh the page when it's shown again, from the agreement's page and not from the panel.
- **A chat deleted from the list while its panel is open** leaves the panel on a chat that can't take another question, until New chat or a reload.
- **Filing an agreement moves its old chats into Today in the lists**, since moving one counts as a change to it. Merging two clients does the same.

### From Phase 3, Slice 3 (client accounts; 2026-12-25)

- **A client can't change their password while signed in.** A new link from the firm sets a new one.
- **Nothing is emailed:** no link, no "you have something to sign", no "there's an update". It waits for the email integration, as the Agreements Outbox does.
- **A portal has no web address of the firm's own** (`portal.smith-law.com`). It's on Spector's site under the firm's name.
- **There's no second step at sign-in.** A client has an email address and a password; what they can reach is what the firm shared.
- **The firm can't see where a client is signed in, or sign one browser out.** Turning access off, or a new password, signs out all of them.
- **When a lawyer leaves, the people whose link they made see nothing until each uses a new one,** unless another lawyer whose link they used for that client is still there. Each client's record says so, but nothing lists them all, and removing someone from the firm doesn't mention it.
- **An update marked sent through Portal before this slice shows once a client has a sign-in.** It was marked as sent there, though nothing showed it then.
- **A client's record names a client as the firm does,** marks and all ("Marla Quince (web inquiry)"), and the portal shows that name. Rename the client before giving them a sign-in.

### From Meetings, R4 (the client portal; 2026-12-25)

- **Sharing a meeting without a recap doesn't count as something to see** when a client's record warns that someone would find nothing in their portal. It counts updates and agreements.
- **Times in the portal are on the firm's clock,** with the zone named. Nothing says where a client is.
- **Nothing tells a client a meeting was shared, moved or called off** until they look. It waits for the email integration, as the rest of the portal does.
- **A recap held for an attorney can't be thrown away,** only sent or left.
- **At the firm, a meeting's own page keeps its old time when its event moves,** until the meeting is opened from Calendar. The panel says so when a client is shown another time.
- **"Add to my calendar" is a copy.** If the meeting moves, the portal has the new time and their calendar doesn't, until they add it again.

### From Phase 3, Slice 4 (one missing item; 2026-12-25)

- **A file put in and never sent stays in storage** when the request ends first. The firm can't see it and nothing lists it; nothing deletes it either.
- **Someone who asked for help isn't under "Needs attention"** on the firm's waiting list until the item's review date. Whoever asked gets a notice, and the matter says "Needs help".
- **Nothing reminds the client** before a request runs out, or the firm after. It waits for the email integration.
- **Words in a photo aren't read,** so its dates can't be checked: the client is asked instead. Reading them needs a model.
- **A photo this browser can't open** (HEIC in Chrome or Firefox) is refused, with how to save it as a JPEG or PDF. An iPhone should send a JPEG by itself; nobody has tried it on one.
- **How blurred is too blurred was set on typed pages** drawn for the test. Handwriting and photos of cards weren't measured.
- **A file isn't looked at when the checker is busy** with other clients' files or the firm's own records: it answers so after 3 seconds, and nothing asks again. The client can still send it, and the firm is told it wasn't checked. Their own files go two at a time, which is what it takes at once.
- **The same file in Records that never arrived there** still counts as having it: accepting the client's copy links to that record and files nothing.
- **A record can't be deleted outright while another one repeats a page of it** (`deleteRecordForClosure`): `evidence_pages.duplicate_of` is `on delete set null`, but a page never changes, and a repeated one has to name its original. Nothing in the product calls it: taking a record off a matter only hides it. Whoever builds deleting at closing decides what becomes of the copy.
- **Reloading the page loses** words typed and not sent, answers to "Does it cover…", and taking one page of a set of photos again. The files stay.
- **A lawyer who signs in with a link they made for a client** sees the names and page counts of files not sent yet, though not what's in them. The firm's side shows them to nobody.

### From Phase 3, Slice 5 (acceptance; 2026-12-25)

- **"Just now" can differ between the server and the browser on the Agreements Outbox** when a minute passes in between, so React draws the list again (`outbox.tsx`). Other lists that say how long ago work the same way. Pass the time the page was read, as the client portal does.

### From M1, a merge moves everything (2026-12-25)

- **There's no undoing a merge.** Restoring the merged record brings it back with its own values and without what moved, as before.
- **The sheet counts what the person merging can see.** Someone who can't see billing isn't told that invoices or rates move, though they do.
- **Something saved on a matter at the very moment its client is merged can land under the merged client.** The save waits for the merge, then keeps the client it read before it. A trigger that reads the matter's client again after the wait would close it (`portal_invite` does this).

### From chat reads the firm's records, slice 1 (2026-12-27)

- **A chat reads records only for a client or matter it can tell the question is about**: the chat's own matter, one chosen in the box, or one written out by name (`server/chat/firm-context.ts`). "What's on my calendar this week" names none, so it gets nothing yet. It needs a read of the member's own week.
- **Invoices and messages aren't read**: `readScoped` has no reader for either.
- **The records go to the brain in the `named` block**, whose prompt wording is about names in the message. A block of its own is a prompt change, so it needs an eval run.
- **A name is found by its capital letters.** "reschedule with tim" finds nothing.
- **Never tested live**: the tests cover what is read and that nothing is written, not what the model answers with it.
- **Answers given before `20261228000001_shared_chat_reads` recorded nothing they read.** A chat from Dec 27 that is shared now is read under its own matter's wall alone. The hosted site had no shared chats when it went live.
- **A shared chat is hidden whole** from someone walled off from one thing it read, never shown with that answer left out. The list doesn't say why.

### From chat changes with a confirm card, slice 2: moving an event (2026-12-28)

- **Never tested live.** The call that picks the event and the new time (`propose_changes`) has no recorded reply, so local runs propose nothing. Its eval cases and live run are below.
- **The answer's own words don't know about the card.** A general answer may say Spector can't change the calendar while the card sits under it. Telling the answer is a prompt change, so it waits for that eval run.
- **A deadline is never proposed.** An all-day event and the next time of a repeating one are, since 2026-12-30 (below).
- **The card is gone after a reload**, as fact proposals are. A confirmed move stays; its Undo doesn't.
- **A move is asked for by its verb** (reschedule, move, push, postpone, shift, delay, bump). "Can we do the Tim call Friday instead" proposes nothing.
- **The card's times are on the reader's own clock**, named with its zone; the calendar draws on the member's chosen zone.
- **Document and agreement cards (2026-12-28)**: built on the same card. A document edit is saved as a tracked suggestion (one run of text, found exactly once; no Undo on the card, it is rejected in the document). An agreement change is a rename, a variable or an added passage on a draft; it has no Undo and can't replace or delete existing agreement text. Not yet done: an edit across two paragraphs or across formatting, more than three candidate texts per question, and any live-model test of either proposer (no eval cases, no recorded replies). The trigger words are broad ("set", "make", "add" with "draft" or "notice"), so some questions pay for a model call that proposes nothing.
- **Slice 3, client and matter fields (2026-12-28)**: built on the same card, with Undo. Chat can change a client's email, phone, address, website, industry and status, and a matter's jurisdiction and fee terms; the record's own save runs on Confirm and refuses when the field changed since it was read. Not built: names, the responsible lawyer and other people fields (they need a member picked, not typed), a matter's stage or status (they go through `moveMatter`), people records, and the firm's custom properties. Never run against the live model.
- **Slice 3, messages (2026-12-28; owner: build it, leave invoices to the composer)**: chat writes a message for the firm's own channel of a client or matter and offers it on the card. Confirm saves it as the member's unsent draft there (never posted; a draft they already have is never replaced); Undo removes it while it is unedited. Messages in Spector are internal only, so a request to message the client proposes nothing. Not built: a named channel, a direct message, a thread, mentions, and any message to someone outside the firm. Never run against the live model.
- **Slice 3, invoices: left to the composer (owner, 2026-12-28)**. "Bill Bellhaven" already opens a new invoice with the matter filled in, before the question reaches chat.
- **Live retests on production, done (2026-12-28, SpectorTest firm)**: all five cards worked end to end: a move (Confirm and Undo, on the member's own time zone), a document edit (tracked suggestion), an agreement variable, a client field (Confirm and Undo), and a message draft (saved, listed under Drafts, Undo removed it; refused where the member already had a draft). The test events were deleted and the test suggestion rejected. Left changed: the draft "Engagement letter · Aiden Rigali" now has its contact name filled in. The one "Spector hit a problem generating this answer" did not recur and left no error-level log.
- **Fixed after those retests (2026-12-28)**: when a card offers the change, a question back from the router ("Which document?") is replaced by a line pointing to the card, and the answer is told nothing has been changed, saved or drafted yet. Both wait for a check on production.
- **Eval cases for the five proposers (2026-12-28)**: 31 constructed cases in `packages/evals/datasets/changes.seed.jsonl` (the right proposal, or none), run live only, with `pnpm --filter @spector/evals evals:changes` (needs the owner's yes and a spend cap). They are built and confirmed by construction in `build-datasets.ts` (`-- --changes`, 2026-12-28); no gate is set on them, and there are no recorded replies, so `pnpm evals` does not replay them. Live run 2026-12-28: 31 of 31 pass ($0.0033; `packages/evals/reports/changes/latest.md`).
- **A reopened chat says where a card was (2026-12-28)**: cards are never stored, so the reply a card was shown under is marked (`changeOffered`) and a reopened chat shows one line in the card's place: if it was not confirmed, ask again. The line can't tell a confirmed card from an unconfirmed one.
- **The answer is told whether a card was found (2026-12-28)**: the answer waits up to 6 seconds for the card search, then is told a card is there, or that nothing was found, in place of "a card should appear if the record was found". Past 6 seconds it keeps the careful wording. A change request's answer therefore starts a little later. The wording goes in the `named` block. Its eval cases (2026-12-30): 10 constructed cases in `packages/evals/datasets/change-notes.seed.jsonl`, each of the five changes asked once with a card and once without, built and confirmed by construction in `build-datasets.ts` (`-- --change-notes`). They run live only, one chat turn a case, with `pnpm --filter @spector/evals evals:change-notes` (needs the owner's yes and a spend cap), and the answer's words are checked by code: nothing claimed as done, Spector never said to be unable, the card pointed to when there is one and said to be absent when there isn't. Live runs 2026-12-30 ($0.10 in all): the first got 8 of 10, and both misses were the move request ("Move Thursday's call with Marcus Hale to Friday at 2 pm"), which the router refused as out of scope ("Spector can't help with this request."), card or no card. `guardRoute` now sends a message that carries the change note to the general path in place of that refusal. The second run got 9 of 10 with both move cases right; the tenth (`note-msg-no-card`, right in the first run, on a path the fix doesn't touch) stopped at the run's spend cap before its answer, so it has not been run on the fixed code. Still open: the router calls a plain calendar request out of scope at all, and only a message the web layer reads as a change is guarded. No gate is set on them or on the proposers' cases: the owner holds that until Spector's own database fully works (2026-12-30). The words themselves moved to `changeNoteFor` in `@spector/brain`, unchanged, so the evals can read them.
- **Every way of asking reaches a card (owner, 2026-12-30: "every command given can function after confirmed"; Confirm stays)**, slice 1: the words that start a card search are wider for all five kinds. A move no longer needs a moving verb ("Can we do the Tim call Friday instead", "Make my 3 pm with Bellhaven 4 pm"): something on a calendar, a day or time and a word that changes it, outside a question and outside a request for a new event. Edits take more verbs and kinds of text, and old and new words in quotation marks whatever the text is called; fields take "Bellhaven's new email is …", "Mark Bellhaven as a former client"; messages take "give the team a heads up", "draft a note to the team". Because more messages now carry the change note, its no-card wording says to ignore the note when the message asks for no change (note `2026-12-30.1`; 10 of 10 live). A document edit whose id the model got wrong is kept when one document alone holds its words (seen live: the id came back as "e1"). Live, 2026-12-30: proposers 33 of 33, note 10 of 10, about $0.07 with the reruns. Slice 2 (2026-12-30): a move may be of an all-day event (by the day, keeping how many days it runs) and of a repeating event, which is found at its next time and moves that one time only (the calendar's own `moveEvent` with `scope: "this"`; the card says "Only this one moves"). A deadline stays on the calendar. Not yet tried on the live site: Undo of one moved time of a series. Slice 3 (2026-12-30): chat can change or take out words of a draft agreement (a fourth agreement change, `replace_text`; a new agreement action, `replace_agreement_text`): the words must be in one run of the text, once, and formatting stays. Words a variable fills in become a change to the variable, in code, when the model offers them as text. Seen live while building it: the model sometimes labels a change with a name of its own ("chg-1", "e1") or leaves the id empty; the playbooks now say which id to copy, and code takes such a label as the one thing given when there is only one and the ids given are record ids. The eval cases use short made-up ids, so that last rescue doesn't apply to them and one agreement case still misses about one run in three (25 or 26 of 26). Still not built, in order: another time of a repeating event than its next, or the whole series; removing a whole section of an agreement in chat (the action exists), and Undo for an agreement change; a record's name, a matter's stage and the responsible lawyer; a message to a named channel or a person; an edit across paragraphs or formatting; and new things asked for in chat (an event, a task, time, an agreement), which the card can already make from a document.
- **Found by live testing on production (2026-12-28)**: the document-edit card works end to end. The composer opened a new event for "Reschedule my call ..." (now sent to chat); an empty agreement variable could not be filled (fixed); the answer said Spector can't edit above the card (the answer is now told a card offers the change). The move and agreement cards still need a retest on production after those fixes deploy.

### From the case index (CourtListener's bulk data in our database; 2026-12-27)

Built: `case_index_*` tables, the loader (`pnpm --filter @spector/db case-index`), and the cite check reading the index before CourtListener's live API. See [runbooks/case-index.md](runbooks/case-index.md).

- **Research reads opinions from the Caselaw Access Project first (2026-12-27).** A found case it holds costs no CourtListener request and its passages carry printed pages; only the searches (two or three requests a turn) and cases it lacks (roughly 2019 on, and reporters it does not publish) use the live API. A search's results are kept three days. Left: the search itself has no downloaded substitute, so with the day's allowance used up Research still looks nothing up; a full-text index of our own would need the opinions file (55 GB packed). From its review (2026-12-27): fixed, a passage running from the body into a footnote, or opening across a page break, gets no page; the wait for the files ends with the turn. Left: a case the Caselaw Access Project lacks has its volume list asked for again each turn (a miss is not remembered), and its requests are not cancelled when a turn is stopped; a passage from a dissent is not told apart from the majority.
- **Loaded on the hosted database (2026-12-28):** the 2026-09-30 files, about 3.6 GB of the plan's 8 GB. A citation the index holds costs no live request.
- **A made-up citation in an older volume is settled without the live API (2026-12-28).** When the index does not hold a citation and the Caselaw Access Project read the volume with no case starting on the page: a page inside one case is looked up in the index by that case's first page, and a page no case covers is absent when the index holds the volume on both sides of it (a case on a lower page, and one on a higher page filed over a year before the snapshot). Left: a volume the Caselaw Access Project does not publish (roughly 2019 on, F.4th included) still needs the live API for a citation the index lacks, because the index has no page ranges of its own. From its review (2026-12-28): fixed, nothing is settled when the index could not answer the look-up; two records on a spanning case's first page go to the live API; with no index the live look-up still starts alongside the page-range files. Left: the page-range list skips entries whose pages are not numbers (front matter), so "no case covers the page" does not count them; with an index, the live look-up now waits for the page-range files (kept 30 days, so usually no wait).
- **Research falls back to a web search when CourtListener's search can't be run (2026-12-28).** One small call with the provider's web search (two searches at most, a cent each beside its tokens) lists case names and reporter citations; a candidate is kept only when the index holds exactly one case at that citation under that name, and its name, court, date and citations are the index's. Its opinion is then read from the Caselaw Access Project as before, so a case from roughly 2019 on is confirmed to exist but carries no passage while CourtListener is limited. Left: it runs only when no CourtListener search answered, not beside a search that found little; the first production answers have to be read for quality; a turn the provider pauses mid-search is not resumed. From its review (2026-12-28): fixed, the web call gets the database searches and the state, never the member's message; the line's year must be the index's; a government party's name must be there whole; only text after the last search's results is read; the reservation counts the prompt and results being read again on each pass. First live call (2026-12-28, one, about 2.4 cents): the search ran and was metered, but the answer was cut off at an output budget of 1,500 tokens, so the budget is now 8,000; Further live calls the same day (eight in all, about 15 cents): the list came back empty until the playbook let the model list the leading decisions it knows as well as those a page names; on three points it then listed 18 decisions, all real with the right name and year, 17 of them in the index. Records of one case held two or three times at a citation are now that case, not an ambiguity. Seen: on one point the model listed from memory without searching. Left: the searches are not limited to legal sites (`allowed_domains`), because which of them the provider's search can read is not known yet.
- **The treatment step is what a citation check waits on (2026-12-28).** It makes three or four live requests a case (the case's opinion ids, then two or three full-text searches of the opinions citing it), so three citations already pass the free allowance of five a minute. The check waits up to ten minutes and then says treatment was not checked. The citation map (which case cites which) does not replace this: finding negative treatment needs the citing opinions' words, which only the 55 GB opinions file or the live search has. What helps: a paid allowance, and the searches' one-day cache.
- Quote checks and treatment still call the Caselaw Access Project and the live API. Recommended next: the citation map (0.5 GB packed) for treatment, then opinion text for the Deep-coverage courts only.
- The name search for citations CourtListener cannot read (Westlaw and neutral cites) still uses the live API.
- The live eval (`pnpm evals:live`) reads the index when `EVALS_CASE_INDEX_URL` names a database that holds it (a copy on this computer is enough), as production does; without it the run says so and every citation goes to CourtListener. Left: its estimate of CourtListener requests does not count on the index (treatment is ten of the eleven requests a case, and the index does not settle treatment), and the index's answers are not recorded, so such a run cannot be replayed without it.
- The index is refreshed by hand each quarter. Recommended: a scheduled reminder, not an automatic load.
- **`/api/health` reports disk pressure, but nothing watches it (2026-12-27).** It answers `disk: "high"` and 503 once the database and its write-ahead log fill 80% of the disk (`SPECTOR_DB_DISK_GB`, 8 by default). Production has no SMTP settings and no `CRON_SECRET`, so the app cannot alert anyone itself. Owner: point an outside uptime monitor at `/api/health` and have it alert on a 503. Not confirmed on production: the reading needs the app's database role to be allowed `pg_ls_waldir()`; without that it stays `unknown`, which does not degrade.
- From its review (2026-12-27): fixed, a span that does not hold its citation is no longer blanked; lines ending "\r\n" read correctly across pieces; one load at a time (an advisory lock). Left: the index keeps no docket id, so the four cases whose docket names no court stay without one (the live path would have asked for the docket).

### From the opinion text store (our own copy of CourtListener's opinions; 2026-12-28)

- **A Research answer does not say its search ended at the snapshot (production, 2026-12-30)**: when the store answers, the answer's first line still reads "Spector searched CourtListener", which is the collection but not its date. A case decided after 30 September 2026 cannot be found by that search, and the reader is not told. The line is written from `packages/brain/src/conversation/prompt.ts`; changing it needs the found-cases block to carry the snapshot date and a recorded-fixture refresh.
- **A long search weighs its words (2026-12-30)**: the searches are written as five to ten words, and asking for every one lost the leading cases: "qualified immunity, clearly established law and the leading Supreme Court standard" missed Harlow v. Fitzgerald, which never says "leading". A search of four terms or more no longer asks for the ones over half of the much-cited opinions hold, each term weighs more the fewer opinions hold it, a quoted phrase (or with none the weightiest term) is one no opinion may miss, and a much-cited opinion holding 60% of the weight is still weighed. That search now puts Harlow first in 1.2 seconds; eleven real searches took 0.8 to 1.4 seconds, the short ones answering as before. Open: the weighing reads only opinions cited 500 times or more, so a state court's search still asks its less-cited opinions for every term left; not yet run through Research on production.

- **Common words, now fast, still rank loosely (2026-12-30)**: with the small indexes over much-cited opinions, "summary judgment" answers in 1.8 seconds (Anderson v. Liberty Lobby, Celotex first) where it ran past two minutes, and ten first-time searches took 0.5 to 2.2 seconds. But "adverse possession hostile claim" returns famous opinions that hold the four words apart (NAACP v. Button, Chambers v. Mississippi), not property cases. Measured 2026-12-30 among opinions cited 50 times or more: asking for the words in an opinion's first 4,000 characters finds property cases (Dickinson v. Pake, Chaplin v. Sanders, Brand v. Prince; 64 opinions where the whole text gives 3,561), and leaves "summary judgment" and "ineffective assistance of counsel" as good as now. Next: a words index over each opening (a second, smaller index; an hour or two to build), asked before the whole text. Still to measure: a smaller database size than Large.

- **Nothing is loaded.** The bulk opinions file is about 12 million opinions and 118 GB of plain text (measured from six samples). It does not fit the firm database's 8 GB disk; it goes in a second database (owner's decision, 2026-12-28: a second Supabase project), which does not exist yet. Until then the store answers nothing and Research uses CourtListener as before.
- **Fixed 2026-12-31 (`COURTS_ABOVE`), except for bankruptcy, specialty and territorial courts, state trial courts outside the list of each state's courts, the Federal Circuit's trial courts, and a state appellate court of another district (it counts only as its own court).** The treatment check's list of courts that can overrule a case is its own court and the Supreme Court only. A state's highest court overruling its appellate court is not on that list (court hierarchy is not loaded); it is still found if it is among the most cited or most recent. Found on the Supreme Court prototype (2026-12-28): with every court loaded, Chevron's newest citers would be lower-court opinions and Loper Bright was not among its 12 most cited.
- **Common-word searches rank badly** (measured on the Supreme Court prototype, 2026-12-28): "contract breach damages" returned the most cited opinions that merely hold all three words. Specific queries rank well. Since then the search starts from the 400 most cited matches and keeps the 40 whose opening uses the query's words most; on the prototype that put on-point cases first for "qualified immunity clearly established" and the automobile exception, at about 0.3 seconds more a search. "contract breach damages" improved but is still not a clean list. Untested on lower courts (no syllabus, shorter opinions) and on the full load; an index over each opening was tried and did worse.
- **Search picks its 40 candidates by citation count alone, and a store answer skips CourtListener's relevance search.** A much-cited long opinion that holds every word somewhere can crowd out the case in point. Not measured. Before the store is loaded: run the Research questions against a loaded copy, and compare a RUM index (relevance order from the index; hosted Supabase offers `rum`).
- **A common-word search may read far more text than the 40 candidates.** If the match list outgrows `work_mem`, Postgres re-reads every opinion on the affected pages. Check with `EXPLAIN (ANALYZE, BUFFERS)` on a loaded copy and set `work_mem` and a statement timeout for the store's connection. Research already stops waiting after 4 seconds, but the statement keeps running.
- **Weighing a match costs about 10 ms**, because its words are listed again from the text (measured on 54,000 real opinions: 40 candidates took 0.2 to 0.55 seconds, 200 took 0.7 to 1.8). Storing each opinion's word list would make 200 take about 0.2 seconds but adds roughly two thirds of the text's size (about 80 GB). Not done: 40 candidates fit the four-second wait. Revisit if ranking by citation count proves too coarse.
- **Small words are not searchable**, so "no duty to mitigate" and "a duty to mitigate" match the same opinions; the passages the model reads tell them apart.
- **Only the first 500,000 characters of an opinion are searchable**; a longer one is still read whole.
- **Up to eight opinions are read from the store in one turn**, each of any length, where three were read from the live API. Passages sent to the model are capped as before.
- **The treatment check still makes one live request a case** (down from three or four, once the store is loaded): the search for citing opinions filed after the snapshot. A daily top-up of new opinions into the store would remove it. Its date clause, `dateFiled:[<date>T00:00:00Z TO *]` inside the search's `q`, was confirmed against the live API on 2026-12-28 (a word search with the clause, oldest first, began on the clause's date). It has not been sent together with `cites:(…)` for a case known to have later citing opinions; check that in the first production cite check after the load. The search reaches back 120 days before the snapshot date, because the file's date is when it was made and an opinion can be added to CourtListener well after it was filed; an opinion added later than that is missed until the next reload.
- **The quote check reads opinion text from the store first** (since 2027-01-02), and from the live API only for a case the store lacks. The store's text is converted from the same markup by our own code, so a quote could match one and not the other: `packages/evals/scripts/compare-own-text.ts` ran every cite-check case on both (813 cases, 74 opinions read from the store) and no quote, pin cite, existence or metadata result differed. Run it again after a reload of the text or a change to the loader's conversion. The Caselaw Access Project is still read first where it holds the case: it alone gives page numbers, and it is a static file, not CourtListener's API.
- **A slip opinion's text keeps its printed page's line ends and running heads** (seen 2027-01-02: Dobbs has 1,654 words broken over two lines, and "Cite as: 597 U. S. ____ (2022) 3 / Syllabus" stands in the middle of sentences). The quote check and the support check's proof now read a word broken with a hyphen (`lineReadings`, `sourceWords`). A quotation that runs across a running head is still not found; cleaning the heads out belongs in the loader's conversion, with a reload.
- **Counts only grow on a reload of the citation map**: a case the new map no longer shows as cited keeps its old count. Reload the text first, as the runbook says, and the counts start from zero.

### From O, Slice 5 (closing a matter; 2026-12-25)

- **Money held for the client is a question, not a reading,** until Invoicing keeps trust balances. Then it belongs in `private.closing_items`, and the question goes.
- **Suggested tasks nobody has accepted or skipped aren't on the list.** They're offers, not promises, so a matter closes with them (`workflow_proposals`).
- **Nobody can open a walled matter once everyone on its team has left the firm,** or put someone on its team. A task or a promise about its client's contact, on another matter, can't be finished or deleted then either. It doesn't hold up that matter's closing: a lawyer can leave it open, under a label that says nobody can open it. Joining the firm again doesn't put somebody back on its team either. A team left with members but no lead, owner or admin can be read, but nobody can be added to it. The owner decides who may put somebody on the team of a matter like these; settle it before somebody with an account can be invited back.

### From Firm setup, Slice 5 (documents and search; 2026-12-25)

- **Words that stand partly on a page and partly in what the file holds beside it aren't found together** ("rent deposit", when only a deleted clause says "deposit"). Each of them finds the page by itself.
- **A word inside a Chinese or Japanese sentence isn't found,** since nothing stands between the words there. Every character could be kept as a word of its own.
- **A quote with "the" or "of" in it reads the text of long pages,** those that say the word over 255 times (about 15,000 characters, the most a page of a Word file holds). A hundred of them take about a second, so a matter with some 500 reaches the five-second limit. Keeping such a page's words in parts would settle them by the index.
- **A page of over about 100,000 characters can be too much for the index** when nearly every word on it is different and long, as in a page of Chinese or Japanese lines that each end in a number. Postgres refuses to keep it, and the record fails.
- **An iPhone's HEIC photo is refused,** with how to save it as a JPEG. The file chooser asks for JPEGs, so an iPhone should make them by itself; nobody has tried it on one. `pi-heif` in `services/verify` would read HEIC.
- **Several photos of one document are several records.** Nothing joins them into one.
- **A very wide picture is shrunk to 2,576 dots across,** the most the page reader takes as it is, so the small print of a wide spreadsheet's picture may be lost. A long one is cut into pages instead; a wide one isn't.
- **A scan that shows fewer than 20 letters counts as a page nobody could read** (`MIN_OCR_CHARS` in `packages/brain/src/evidence/ingest.ts`): a photo of an exhibit sticker, a sheet with only a stamped number. Its page is flagged, and a search counts it among the pages it couldn't look at, until somebody types in what it says.
- **The Word reader was checked against the file format's rules, not against Word.** Numbers of lists, page breaks and which page has which header haven't been compared with Word's own printout. A number only Word can work out is marked "[Number]" and flags its page.
- **A shape drawn over words doesn't take them out of a Word page's text.** Where a shape lies isn't worked out, so the words under a black box are read, with "[Drawing]" next to them. Words in the color of their highlight, their shading or the paper are told beside the page. White words stay in the text when something wide and colored is drawn behind their page, since they may stand on it.
- **A Word page has no picture beside its text.** Whoever has to see the layout opens the original.
- **Chat doesn't read a Word page's deletions and comments,** so it can't answer "what did they take out of the lease?". They're shown beside the page and found by the search.
- **Words in a photo or a scan are found only when a model has transcribed them.** Until then its page says it couldn't be read, and every search counts it.
- **Old Word files (.doc), .rtf, spreadsheets and emails can't be records.** They have to be saved as PDFs first.
- **Search knows English endings only** ("sprained" finds "sprain"). In another language a word is found as it's written, or by its start.

### From M1, other names in conflict searches (2026-12-25)

- **A new name for someone on a cleared matter doesn't ask the conflicts reviewer.** The matter stays Cleared and says to search again. Only a new party puts it on hold.
- **A matter's last search lists all of a hit's other names,** not only the one that matched. What's kept of a search is ids, so nothing leaks past a wall.
- **A client who's a person has two records,** the client and the contact. A name added to the contact isn't asked about in that client's matters. One added to the client is.
- **A record that was merged into another is still listed beside it** where a name is searched before there's a matter (a new client, an inquiry), marked as deleted. A matter's own search leaves it out when it went into the matter's client or a party.
- **Each other name of a client or party is one more search** when a matter is searched.
- **Two people who add a party to the same matter in the same instant can deadlock,** and one of them has to add it again. `private.reopen_conflicts` takes the matter `for update` when both hold it `for key share` already; `for no key update` wouldn't wait there.

### From the Docs assistant (M4 Slice 8, 2026-12-28)

- **On for the live site since 2026-12-29, without a live eval (owner).** `docs-read`, `docs-rewrite`, `docs-write` and `docs-draft` have only run on recorded replies. If an answer turns out poor there, `pnpm --filter @spector/evals evals:features <name>` measures that feature (44, 29, 18 and 22 cases), with the owner's yes. To turn one off, take its name out of `SPECTOR_AI_FEATURES` in Vercel and deploy again.
- A client or matter is found by its name only when it's written with capitals ("What does Ridgeway owe?"). In small letters it isn't, and the answer is about the document's own client. Choosing one with @ settles it.
- The records are up to 28,000 characters: the latest of each kind, and the parts of long texts that bear on the question. What was left out is said. A search over all of a matter's documents is the chat's.
- What's read of the calendar runs to about two months ahead.
- The chat has its own reader (`server/chat/firm-context.ts`): it gives a repeating event by its first date and says so, where `server/ai/records.ts` gives the next ones. Moving the chat onto the shared reader is a slice of its own.
- Headers and footers aren't read, so "The document doesn't say" can miss a term that's only there. Read them, or say they weren't.
- A small count in words ("three ways to end it") isn't checked against the text unless a unit follows it ("three days"): it's as often the answer's own count.
- An answer arrives whole, not word by word: its points are checked against the text before any is shown.
- A question counts toward the person's daily limit for the chat. There's one limit for both.
- The panel's questions are gone once the document is closed.
- Help me write puts in paragraphs, headings and list items. It doesn't write a table, and what it writes has no bold or italic of its own.
- A blank Help me write leaves is plain text in the document. Nothing lists the ones still there before a document is shared or sent.
- On a phone, Help me write and changes asked for in the panel aren't offered: editing there is text only.
- What's asked for in the panel is read twice: once to see what it is and where it goes, once to write it. That's about a cent each time.
- A change to more than 20 paragraphs ("give notice in writing, throughout") is refused with the most it takes. It could be made in parts.
- A new list item that's still a suggestion (typed while suggesting, or from Help me write) stands in its list inside an `<ins>`, which axe's list rule reports: a screen reader may not count it as part of the list until it's accepted. It has been so since Slice 7. The mark would have to go inside the item.
- The menus and the floating buttons can open Help me write over an open rewrite, or the other way round: the two cards then overlap. The panel puts one away for the other.
- What's asked for in the panel takes the place of a Help me write request that was typed and closed.
- Words selected and moved since are found again by the server at the nearest paragraph that has them (`selectedRuns`). A single common word can be found in the wrong one.
- **Open it again** in the panel asks for the text again. It doesn't bring back the draft that was closed.
- **Draft with AI** keeps what's on its way (the request, the outline, how far it got) in the tab. Closed before it's finished, the document stays with what was written, and the outline is gone.
- Draft with AI doesn't write tables, bold or italic, as Help me write doesn't. A fee schedule comes as a list.
- A section is written from the outline and the sections before it, so a later one that changes a defined term doesn't go back and change the earlier ones.
- One whole paragraph Spector wrote, copied and pasted on an empty line, comes in without its mark, as a line's words do in any paste. Several paragraphs keep theirs.
- That a draft isn't finished is known in the tab it was started in. Somebody else sees which paragraphs nobody has read, and not that more were to come.
- Draft with AI chooses from up to 40 clauses and 30 templates, the firm's own first and then by name. A firm that keeps more than that has some it can't choose.
- The outline shows a clause's title and not its words. They're read in the document, or in Insert > Clause.
- Proofread doesn't read footnotes, headers and footers, or block quotations. It says so for footnotes and quotations when the document has them.
- Proofread lists a misspelled word that starts with a capital under "Look at these first", even at the start of a sentence: it may be a name.
- "too" typed for "two", and "to" for "two", aren't offered: code won't let a fix put a number in.
- A document proofread again finds the slips that were left as they are. Nothing remembers them, as Ignore does for the spelling check.
- Proofread's list is this visit's, as the panel's answers are.
- Findings in a document read its text and footnotes, not headers and footers.
- A date with no year ("March 3"), or one that has to be worked out ("thirty days after closing"), is listed with no Add to calendar.
- What changed doesn't check which way a change went: "from $5,000 to $7,500" has both numbers whichever came first. The words before and after are a click away.
- A defined term is found by the ways contracts usually define one. One defined another way is left out of the list, and counted as left out.
- "Lease Year" counts as a use of "Lease" where the document defines neither it nor uses it as a term of its own.
- Add to calendar doesn't know whether the date is on the calendar already. The checks against the records are to say so.
- Check the records shows what differs and changes nothing. Smart fill puts a record's value in a blank only, not in place of words that are there.
- Smart fill goes through a document's text. Blanks in footnotes are said to be left, and those in headers and footers aren't looked for.
- Smart fill takes a value as a record states it. It doesn't work one out: a total of two invoices, or a date thirty days after another.
- "[Date]" by itself goes to the records, not to today's date: only the text says which day it means. A date merge field is filled with today's date, as in a new document.
- Smart fill's list is this visit's, as the panel's answers are.
- Smart fill takes "[Contact name]" under two parties as one blank, since it nearly always means the client's contact. The list shows every place it goes.
- A line to write on with no words beside it is left as a signer's. A person fills it by hand.
- Translate document has no language that's read from right to left (Arabic, Hebrew, Persian, Urdu): the editor, the PDF and the Word file lay out from left to right only.
- A PDF can't show Armenian, Chinese, Hindi, Japanese, Korean, Polish, Russian, Ukrainian or Vietnamese: its fonts don't have the letters. The dialog says to download those as Word.
- In a translated document, what Docs writes itself stays in English: a merge field that isn't filled, a date it puts in, "Page 1 of 3".
- Docs has no spell check in another language. In a translated document the browser's is off too, and Proofread has every respelled word looked at.
- Each part of a translation counts as one of the person's questions for the day. A document of 120,000 characters is about 15.
- A translation isn't kept up with its original: a change there isn't carried over.
- A translation compares its dates by month and by figure. Two dates in one paragraph that swapped months aren't caught, nor is an amount that swapped places with another.
- What's still to be checked in a draft isn't carried to its translation. The dialog says to check it first.
- If the reply is lost as the new document is made, trying again can make a second one. The dialog says to look for it first.
- The translation cases check terms, figures, tags and what was kept. How well one reads needs somebody who knows the language.
- Check the records reads a long agreement where it talks of the document's figures, and names it as read in part. It goes by the first 200 different words around them, so a very long document's later figures count for less.
- Check the records leaves a time with no time zone to the person when the other side names one. The calendar's own times are in the firm's zone, and it doesn't say so to Spector.
- Check the records doesn't compare an amount with a sum of others, or a date with one that has to be worked out.
- What changed compares with the last 15 versions and every named one. An older one without a name is in Version history.
- The word before a document goes out can't hold the browser's own File > Print, and doesn't count a blank in a header or a footer.
- Ask Spector (⌘J) is in Docs' own list of shortcuts (⌘/), not in the app's (?), which can't tell where a feature is off. Add it there once the switch is on everywhere.

### From M1, whoever something waits on is told (2026-12-25)

- **A task's reminder still tells no one.** It needs a scheduled job.

### From M1, somebody else's access (2026-12-25)

- **What someone was given stays in their name when their cover or share ends:** they're still a guest of the matter's events and meetings, and its discovery items are still theirs, though they can't open any of it. Only tasks go back to whoever had them. It's the same for somebody taken off a matter's team. A copy leaves them out: one date of a repeating event that's changed on its own, and a meeting's follow-up. Saving the event itself with them still on its guest list is refused, by name.

### From M1, names and numbers (2026-12-25)

- **Create matter can still offer a number that's taken by a matter the person can't open.** It goes by the matters they can see, so it hints at nothing behind a wall. The number is refused when they create the matter, as a typed one is.
- **A number that ends in letters ("2026-0041-JD") is never offered,** and neither is one for a new client in a firm that numbers by client: only a person knows what comes next there. The field stays blank and says so.
- **Nothing records who added an other name or took one off.** The page's other properties have a history; this needs a trigger on `public.name_aliases` that writes to the audit log.
- **Removing a stage moves its matters even where the new stage requires something they don't have** (`public.save_pipeline`).

### From M1, whoever leads a matter can open it (2026-12-25)

- **Taking a matter's lead attorney off its team asks nothing.** They stay named as its lead, and the matter's page says they can't open it. The same when a matter is walled and its lead isn't on the team.
- **A lead who opens the matter through a cover or a share can't once it ends.** The page says so then.
- **Whoever led before stays on the team as a lead** until someone takes them off.
- **A client's responsible attorney isn't given anything to open.** One who's on none of the client's matters can't open the client while all of them are kept to their teams.

### From M1, whoever is given a share or a cover is told (2026-12-25)

- **Moving a task to whoever covers waits until a supervisor looks in Settings → Cover.** Nobody is told that a move waits on them, or that a task was flagged when the cover ended.
- **Nobody hears that a share or a cover has ended.** The notice said until when. One that's ended early says nothing either. A share that has run out keeps its notice, unread, for somebody who can open the matter or client some other way.
- **After a merge, somebody who hadn't read of a client's share hears of each matter that moved and is kept to its team:** one notice a matter, however many there are.
- **Shares and covers that stood before tell nobody.**

### From M1, the Viewer level, first part (2026-12-28)

- **A change to many that meets a share narrowed that same moment is refused whole,** with "Couldn't change them. Try again." The next try leaves that record out.
- **An import that would change a client somebody only views refuses that row** and does the rest, as for any other refused row.
- **On the matters board a viewer can still pick up a card.** It goes back, and says they can view the matter, not change it.

### From M1, the Viewer level, documents and records (2026-12-28)

- **Make a copy stays in a viewer's menus** (the Docs home's and the editor's File menu). A copy is filed where the document is, so on a matter they only view it's refused, and the notice says why. For a document shared with them as a viewer on a matter they work on, it makes the copy.
- **Somebody can be offered in a comment's Assign list who can only view the matter.** Choosing them says so and saves nothing.

### From M1, the Viewer level, dates and the case (2026-12-28)

- **The calendar still offers a viewer an event's controls when it's theirs to run** (they organized it, or were made responsible, before their share was narrowed), and an attorney who views a matter is offered Confirm on its deadlines. Pressing one says they can view the matter, and changes nothing.
- **An event with no meeting page yet has none for a viewer.** Opening it says to ask somebody who works on the matter to open it first.

### From M1, the Viewer level, messages and chat (2026-12-29)

- **Add to matter still lists matters they only view.** A chat nobody else reads goes on one. One they've shared is refused, and says why.
- **In a chat started on Home, facts are still offered under the first answers** on a matter they only view. Add says they can view the matter, and changes nothing. Opened again, the chat doesn't offer them.

### From M1, the Viewer level, turned on (2026-12-29)

- **Deadlines somebody is responsible for are listed when their share is narrowed, not given on there.** Each opens in the calendar, where somebody else is made responsible for it. Tasks are given on from the list.
- **All of somebody's open tasks on it go to one person.** To split them, change who has a task on the matter's Overview first.
- **What's left with somebody is shown where the share is,** on the matter's file and in Settings → Access. Nobody is reminded of it.
- **A share that runs out lists nothing.** Their open tasks stay theirs, as before there were levels, though they can't open the matter.

### From M1, the Spector brief (2026-12-29)

- An invoice doesn't say when it was paid, nor an agreement when it was opened or declined, so the brief can't tell whether that was before the last contact. It lets such a sentence through, and the record it links to shows the day.
- A client update or a promise about the whole client, on no matter, has no place on the client's page (Slice 8 left that card for later). The brief links the promise to the waiting list, and the update to the client's page.
- A brief on a client reads its three latest open matters, as every AI feature does, and says when there are more.

### From M1, Log from notes (2026-12-29)

- Notes are read as they're logged. A call that's on the record already can't be tidied, and neither can a plain note.
- The notes that aren't showing when the call is logged aren't kept: the record has the tidied ones or the typed ones, not both.
- A change to one of the firm's own properties whose old value is an archived option shows that option's key, not its name.

### From M1, large imports (2026-12-29)

- An import takes up to 10,000 rows, but about 5,000 new clients is what fits in the database's two minutes, and fewer in a firm with many more than 4,000 names. Past that nothing is saved and the import says to split the file. What's left is spread evenly over comparing the names, checking who may open what matches, reading it and saving the client. An index on parts of names (`pg_trgm`) would take the first of those away.
- Importing into an empty firm is slower than into one with 4,000 names: 2,000 new clients took 36.5 s against 17.4 s, and 4,000 took 106.1 s against 39.6 s. Not looked into yet. It may be that Postgres keeps plans it chose for an empty table until the import ends.

### From M1, Smart fill (2026-12-29)

- Only text can be pasted. A letterhead that's a picture, a PDF or a Word file can't be read in the form.
- Import from pasted text brings in 50 clients or people at once, and doesn't put a person at a client. A client's page does.
- A client who declined AI use is found in a text by name, website or email. A name of one word without its ending ("Northwind" for Northwind LLC) counts only on a line of its own. One mentioned only by a nickname, or by a contact's name alone, isn't found.

### From M1, a follow-up email and the next step (2026-12-29)

- A follow-up is drafted from calls, meetings and notes on the record. Notes kept in Meetings aren't read for one: Meetings has its own recap.
- There's no Email on a matter's page, so a follow-up starts from the client's or the person's.
- A call saved on a contact with no client and no matter can be the latest one after they change clients: nothing on the call says which client it was about.
- The draft goes to the person's own mail app, so the record doesn't show that it was sent. Sending from Spector waits for a mail provider.
- A message longer than about 1,900 characters is copied, to be pasted, since some mail apps cut a longer link.
- Whoever asks for a next step sees it, and nobody else does. A task that comes of it shows to whoever can open the matter.

### From M1, Filters in words and Cleanup (2026-12-29)

- Filters in words says what the list shows, not how it's sorted or grouped: "biggest first" is said to be left out.
- It names up to five parts of a request that it didn't use. A sixth isn't mentioned; "and more" at the end would say so.
- On a phone the filters it makes are in the row that scrolls sideways, past the first ones. The line under them says what they were made from, and not each filter.
- Cleanup finds two records by how their names look. A client on file under two unlike names, with nothing else in common, isn't found.
- Two people of one last name whose first names look nothing alike ("Bob" and "Robert") are read together only at the same client.
- Cleanup reads the first 5,000 clients and the first 5,000 people by name.
- What Cleanup found is kept while the page is open, and is gone on a reload. What was accepted or dismissed stays.

### From Case Review, the passage on the page's image (2026-12-29)

- A scan's passage is marked only in its text. Marking it on the image needs a reader that says where each word is, and a measured set of scans to trust it by.
- Where a page's words stand is read from the original each time a page with its own text is opened, and isn't stored, so it works for records added before this too. The verify service downloads the whole original for it, so on a very large record the marks can come well after the page. It uses the same few places as reading records does; when they're taken, the caption says the passage couldn't be marked.
- `evidence_spans` still has `image_region`, `printed_page`, `line_from` and `line_to`, and nothing fills them. They'd be needed only to keep a place without its original.
- A printed number is given only when it's certain. Roman numerals, a number up the side of a page, and one in a line with other words ("Smith deposition 12") aren't recognized. A production number needs the page before or after to go on counting, so a one-page record's isn't given.
- A page whose text was corrected has no marks on its image: the places are in the text it had.
- A mark darkens what's under it, so on white letters in a black box, such as a table's heading, it can't be seen.
- A word that a line breaks in two keeps a soft hyphen in the page's text, which a screen shows only at a line's end. Beside a digit it's shown and copied as a hyphen ("CLM-00123"). Between two letters nothing says whether the word has a hyphen of its own, so it stays hidden there.
- A quote without the hyphen isn't found where a line breaks its word after one or two letters, or after a prefix such as "pre" or "under" ("de-" and "fendant" on two lines): the hyphen may be the word's own. Broken after "re", a word isn't found with the hyphen either, since "resigned" isn't "re-signed". The citation is dropped, as before. A list of English words would tell most of them apart.

### From Case Review, what's kept and a second reading (2026-12-29)

- The Records tab's notice says removing a record and closing the matter delete nothing, because that's what the code does. Its wording changes with the slice that deletes a closed matter's records for good (part 3 in cr-case-review.md §3), and has to change in the same PR.
- Only pages left unread because the client declined AI use are offered a second reading. A page Spector tried and couldn't read can be typed in.
- Whether a failed record offers "Try again" is decided by its stored reason (`apps/web/src/lib/record-reasons.ts`). A new reason that may pass has to be added to that list, or the button isn't there.
- A second reading asks before it starts because scanned pages are a paid reading, but it can't say how many a failed record has left: that's only known once the file is opened.
- While a ready record's unread pages are being read, its status is "processing", so search, chat and the reviews leave the whole record out until it's done. The dialog says so. Keeping its other pages in use meanwhile needs a state of its own.
- The database tests for two second readings at once run on one connection, so they check the outcome and not the lock.

### From Case Review, typing in a page (2026-12-29)

- A page Spector took for blank can't be typed in, only one it couldn't read. A faint page may have been taken for blank.
- A page can be typed in once its record is ready. While the record is being read again, the page doesn't offer it.
- A typed page needs review wherever it's quoted, until somebody compares it with the page's image. The person who typed it can be the one who says it matches.
- The model is told that a typed page needs review, and not that a person typed it. The mark beside the citation comes from code.
- A review of the records that had begun before a page was typed in leaves that page out, and then says that the text of a page has changed. "Refresh" reads it.
- The list of records counts a typed page among its flagged pages, as it did before the page was typed in.

### From Case Review, the printed page number (2026-12-29)

- A page read before 20261228001587 has no number until somebody opens it. Until then its citations give the file's page only.
- A scan with a number stamped on it as text gets the number as it's read. One read before then doesn't get it by being opened, since a page without text of its own has no places to read. Removing the record and adding the file again does.
- Reading the numbers of 50 pages stops after 10 seconds, so as not to hold up the pages. Ordinary and dense pages take one or two; a transcript printed four to a page can take twenty, and the pages it didn't get to have their number once they're opened.
- The number is kept once. If the page reader learns to read more numbers, pages that have one keep it.
- The model isn't told the number, and neither is a connected AI app, so a question that gives a number finds the page only when the number is in the page's text.
- The list of pages to link a review table's source to names the file's pages only.
- `PRINTED_PAGE` in `packages/db/src/repo/evidence.ts` reads the column through `to_jsonb`, and `writeRecordPages` writes without it when it isn't there, for the minutes before the migration is pushed. The next slice on records takes both out.

### From M6, Improve it and Fill in the blanks (2026-12-29)

- Improve it takes away a change once what it was copied from has changed. A variable somebody else changes is known here only once the page has refreshed: until then the old value is still offered, for a person to press, and undo takes it back.
- Fill in the blanks takes the lead lawyer's hourly rate, and leaves a partner's, an associate's and a paralegal's to the records: the firm's rates don't say who is which.
- A blank typed in the text is undone with the editor's undo, and a variable from its own row.

### From Case Review, record reading and the client's AI choice (2026-12-29)

- The connector doesn't open a matter whose client declined, so its citations can't be checked together with that matter's facts. The citations alone can be, if the text doesn't name the client.

### From Calendar's AI, Create in words (2026-12-29)

- It hasn't been run on the real model. The cases are written (`calendar-create`, 25).
- **The treatment check's passages from a later opinion do not say when they come from its dissent** (found in review of the read fix, 2026-12-31): our own copy now labels each separate opinion, and Research passages carry the label, but `scanForTreatment` (`packages/brain/src/citecheck/checks/treatment.ts`) cuts its passages without it.
- A seven without AM or PM is taken as the evening, as everywhere times are typed, and it says so. An eight is the morning, and that isn't said: the preview shows it.
- "Next week" from a Sunday, and a Sunday "next week", take no day: people count them both ways.
- "Tonight" and "the evening" begin at four. "Friday evening at 3" has no hour taken from it.
- An hour the clocks skip in March (2:30 AM on the 14th) is saved as the one after it, without a word.
- Tasks and time handed on from a document or the chat still read hours the older way (`packages/core/src/docs/hand-on.ts`): "tonight 8:30" is the morning there. They're shown on a card before anything is made. Recommended: move them to `hours-in-words.ts` too.

### From the federal court rules (2027-01-01)

- Of "Fed. R. Civ. P. 12 and 56" and "12(b)(1), (6)" only the first rule or level is read. "Fed. Rule Civ. Proc. 56" and a bare "Rule 12(b)(6)" are not read at all, and stay unchecked.
- A lettered rule ("Fed. R. Civ. P. 71A", the admiralty rules A to G) and the supplemental rules are not in our copy, and a citation to one is not read.
- A footnote mark run into a rule number ("Fed. R. Civ. P. 56.3 The court") reads as Rule 56.3, which fails.
- A level is looked for before the line that opens the next level beside it. Below a level whose neighbour may be a roman numeral ("(h)" then "(i)"), a level anywhere later in the text still passes.

### From California's codes (2027-01-01)

- Of "Gov. Code, §§ 815, 815.2" and "subds. (a), (b)" only the first section or subdivision is read.
- A code named in full without the state ("Penal Code section 187", "Civil Code, § 51") is not read: other states have codes by the same names.
- A section's texts are put in order by the day its history says it is operative. A text that stops applying on a date ("repealed as of") is not told from one that goes on.
- The California Constitution, the Rules of Court and the Code of Regulations are not loaded, and citations to them stay unchecked.

### From Texas's codes (2027-01-01)

- A Texas code named without the state ("Penal Code § 19.02", as Texas courts often write inside an opinion) is not read.
- The Texas Constitution, the rules of procedure and evidence, uncodified laws and Vernon's Civil Statutes are not loaded.
- A Texas section's status ("not yet in effect", a repeal on a later day) is worked out on the day of the load and does not turn over until the next load.
- Of "Texas Penal Code sections 19.02 and 19.03" only the first is read.

### From New York's laws (2027-01-02)

- Initials that mean something else elsewhere are not read without the state: "FCA § 1012" (the False Claims Act's too), "MDL", "SSL", "UCC § 2-314" (no state's law by itself), "State Law § 130".
- "CPLR article 78" names an article, not a section, and is not read. Of "Labor Law §§ 200, 240 (1) and 241 (6)" only the first is read.
- A law's name without a mark is read only before a number with a point, a hyphen or a level ("Penal Law 120.05", "Labor Law 240(1)"), so "Labor Law 240" alone is not. Initials before a bare year ("ECL 2020") are not read, except the C.P.L.R.'s and the S.C.P.A.'s, whose sections are numbered so.
- A cited level is matched to the first place it could stand, trying each way New York prints a level ("5.", "(5)", "PART B"). A made-up level can pass where a nested label by the same name stands under a different parent printed another way.
- "VTL § 1192.2" is read as section 1192, subdivision 2, when the law has no section 1192.2. A made-up "§ 125.99" in a law with a section 125 is then reported as a missing subdivision, not a missing section.
- California's guard against another state's code before a code named without its state is case-blind, so "or Pen. Code, § 187" is dropped as if "or" were Oregon (found in the New York review, 2027-01-02; New York's own guard reads the case).
- A table inside a section (the tax tables) loses its columns: each printed line runs on into its paragraph.
- A section that is one sentence with no heading keeps the sentence as its words; a few very long headings (about 80) may be a first sentence read as the heading.
- Unconsolidated laws (session laws, the New York City Administrative Code, rent laws), the Constitution, the court rules (22 NYCRR) and the regulations (NYCRR) are not loaded.
- A New York section's status is worked out on the day of the load and does not turn over until the next load. Nothing reloads New York on a schedule yet.
- Chat shows a cited New York subdivision from where it starts, without the opening words of the level above it (the federal scheme's reader does not know New York's "1." / "(a)" / "(i)" order).

### From the Florida Statutes (2027-01-02)

- A bare "section 768.28" with no "Florida Statutes" near it is not read (Florida's courts write it so after the first citation). Of a list ("ss. 768.16-768.26, Fla. Stat.") only the first is read.
- "Chapter 768, Florida Statutes" names a chapter and is not read. The Florida Constitution, the court rules (Fla. R. Civ. P.) and the Administrative Code are not loaded.
- A note that sets out words to come ("added subsection (3), effective July 1, 2027, to read: …") is kept whole in the credit and only its first 240 characters are quoted in a caution; the words to come are not a text of their own.
- A raised note mark inside a sentence is left out, so the result does not show which words a note is on.
- A table inside a section loses its columns: a row becomes a line with its cells a space apart.
- The pin-cite result writes a subparagraph "(4)(a)(1)" where Florida writes "(4)(a)1.".
- An interstate compact printed inside a section numbers each article afresh, so its levels do not follow Florida's order: in 19 sections (491.017, 490.0075, 486.112, 468.1335 and others) a cited level may be reported missing or found in another article (578 of 236,034 real level paths, checked 2027-01-02).
- A citation deeper than five levels is reported as a missing level. Several numbered notes on one section are joined without their numbers.
- Nothing reloads Florida on a schedule; the permission is as the owner reported it, and nothing in the repo records its terms.

### From the federal dockets (2027-01-01)

- Chat looks up a docket number written in a message (`findDockets`, 2027-01-01). A case asked for by name only ("the Google antitrust case") is not looked up, and no screen searches the list.
- A case's filings, parties and lawyers are not in the bulk files. Each result links to CourtListener's free copy and to PACER. About 2 in 100 dockets also have a copy at the Internet Archive (`archiveUrl`); reading a case's history from it on request is not built.
- A name thousands of cases carry ("United States v. Smith") is weighed over 3,000 of them in no set order, and the answer says `more`: a court or a year is needed to find the one meant. The court and year are not in the name index, so a very common single word with a court can be slow.
- "MDL No. 2885" and "MDL 2885" are keyed differently; a multidistrict case is best found by name.
- A Supreme Court application ("22A123") shares its key with petition 22-123; the one typed is shown first.
- The PACER link uses CourtListener's court id as the site's name, with Arizona's and Nebraska's bankruptcy courts corrected from memory; appeals get no PACER link.
- The Judicial Center's case data (disposition, judgment, party counts) and the originating-court file are downloaded by nobody and not loaded.
- The list is a quarter old at worst: nothing tops it up between bulk files.
