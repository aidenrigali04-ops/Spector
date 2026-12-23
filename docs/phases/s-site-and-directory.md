# S. Site, lawyer directory and claim onboarding

Owner's direction, Dec 21, 2026. This takes over track S in [PLAN.md](../PLAN.md) (the marketing site and SEO engine). None of it needs a live AI model.

## What it is

Spector gets a public face. It has three parts:

- **A landing page** at `/`. Someone signed in who opens it is sent to their workspace at `/dashboard`.
- **A public directory of lawyers.** Each lawyer gets a profile that works like a portfolio, so clients can find them on Google. Firms get pages too.
- **Self-serve sign-up and onboarding.** Every new account goes through onboarding, and onboarding also sets up Spector for that person.

There are two ways in, and both end in the workspace:

```
Landing page   → Sign up → Onboarding               → Dashboard
Claim profile  → Sign up → Onboarding (claim mode)  → Dashboard
```

Claim mode adds the profile and bar-admission steps. People who already have an account can opt in later and edit their profile from Settings.

## Decisions (owner, Dec 21)

- **Nothing goes live until the owner says "Go live".** The work is built and tried locally first. Then it goes to `main` as one pull request per slice, through the Merge desk.
- **`/` is only the landing page (owner, Dec 22).** The workspace's home is `/dashboard`: signing in and finishing onboarding go there, and so does a signed-in person who opens `/`. Links inside the app use `HOME_PATH` from `lib/site-routing.ts`; a test fails on one that points at `/`. Old `/?client=` and `/?matter=` links redirect.
- **Sign-up is open.** Until now only a firm's owner or an admin could create accounts. Self-serve sign-up replaces that rule for new firms. Invites still work the same way.
- **No prices on the site yet.** There are three plans. Free (the workspace plus a free profile) is real today. Practice and Firm say "Talk to us", and those requests are saved for the owner. The plan calculator stays in the code, switched off.
- **Profiles are free for every lawyer.** Spector never charges per lead or takes a share of fees, because ABA Rules 7.2(b) and 5.4 forbid paying for referrals and sharing fees.
- **"Claim" means making your own profile.** Spector doesn't create profiles in advance from bar records.
- **The lawyer owns the profile; the firm owns the affiliation.** A lawyer who leaves keeps their profile, and the firm link ends.
- **Three visibility levels.** *Firm only*, *Link only* (anyone with the link can open it, and search engines are kept out) and *Public* (listed in the directory). Each field can also be hidden.
- **Only bar-verified lawyers are listed publicly.** Anyone can sign up, so until a lawyer is verified their profile works as *Link only* and says "Verification pending". Verification starts as a manual queue checked against each state bar's lookup site.
- **Staff who aren't lawyers get an internal profile only.** That way nobody is presented as a lawyer when they aren't.
- **Search engines stay out until there's a real domain.** Every URL, the sitemap and share image comes from `SPECTOR_SITE_URL`. While it's unset or on `vercel.app`, robots.txt disallows everything and pages say `noindex`.
- **The design follows the app's tokens** in `apps/web/src/app/(paper)/globals.css`. From the old landing page we keep only the hero (`sky.webp`, the headline and the workspace demo that plays through) and a few components (the Verify card and the feature list). The old landing page is a separate Codex build kept on the owner's computer. Its product sub-pages, integration logos, sample prices and sign-in are not carried over.

## Slices

| Slice | What a person can try | Notes |
| --- | --- | --- |
| **S1. Landing page** | A visitor opens `/` and sees the hero with the playing demo, workflows, Verify, the client portal, "Claim your profile", security, plans, FAQ and a closing question box. A signed-in person's workspace is at `/dashboard`. "Talk to us" saves a request. | `/` is a static page; the proxy sends anyone with a session cookie on to `/dashboard`. Adds `robots.ts`, `sitemap.ts` and share images. One small table for "Talk to us" requests. |
| **S2. Sign-up and onboarding** | Start free → sign up → onboarding (name, role, solo or firm, practice areas, state, how you like answers) → the dashboard, set up for you. A question typed on the landing page is waiting in the composer. | Real sign-up is the set-a-password flow with the account made on the way: name and email, then the emailed code with a new password (same limits as resetting a password). Local sign-up writes to PGlite with no email or password. Onboarding makes the firm with you as owner, fills in the firm profile and marks guided setup started, so Home doesn't send you back through the profile. "My firm already uses Spector" makes nothing and says the owner adds you from Settings → Team: no list of firms is shown to strangers. No new table. The sign-in and sign-up screens are split: the form on the left, a picture on the right that follows what the person came for (a brief being checked, a page coming together, a morning in Spector). `AuthSplit` in `components/auth/` draws it. The picture has no script, plays once in under five seconds, holds still for people who turn motion off, and is hidden below 1024px. Onboarding keeps the split: the questions on the left, and on the right the person's own page filling in as they answer (`components/onboarding/live-page.tsx`), or a sample answer in the length and citation style they pick. On a phone the page is behind a bar at the bottom. |
| **S3. Profiles inside the firm** | Settings → Your profile: photo, headline, about, practice areas, languages and place, with a live preview as colleagues see it or as it would be published. Settings → Team opens on People, a directory of tiles you can search by name or practice area; each opens the colleague's whole profile, and the role table moves to a Roles tab. Pick a visibility level (firm only, link only, public; only a practicing lawyer's profile leaves the firm) and which fields to leave out of what's published. Publishing saves a copy; a firm can require an owner or admin to approve it, and a turned-down copy carries a note back to the lawyer. | Tables `member_profiles`, `member_profile_versions`, `member_photos`, with RLS and tests. A photo is cropped square and shrunk to a 512-pixel JPEG in the browser, checked again by its bytes on the server, at most 1 MB, and served only to the person and their colleagues (`/api/profile/photos/[id]`); a published copy names its photo, and S4 serves those to the public. Public pages read only published copies. |
| **S4. Public directory and student profiles** | `/lawyers`: say what happened in your own words ("my landlord won't return my deposit") and where; the page says how it read that and offers the exact words instead. Filters for a free first consultation, how you'd meet, how they charge and language. Each lawyer's page has "Request a consultation" and "Save contact". `/interns`: the same for law students, listed only to people signed in at a firm, who can invite one to interview and offer times. Settings → Your profile gains the student fields, bar admissions and a Requests tab. `/claim/interns` starts sign-up as a student, and claiming ends in the profile editor. | Tables `bar_admissions`, `profile_requests`, and student columns on `member_profiles` (`20261224005290`); first-consultation fee and length, fee types and ways to meet (`20261224005490`). The words are read by a fixed list in `packages/core/src/firm/legal-needs.ts`, with no AI and nothing stored; signs of danger show hotlines first. The state filter means a checked admission in that state, not an office address. The order changes daily and nobody can pay for a place. Spector's staff check admissions by hand at `/internal/bar-admissions`; a check holds only for the name it was made under, and one bar number belongs to one person. A school is never checked, and the page says so. Structured data, share images and sitemap entries for listed lawyers; student pages are never indexed. Ten invented people in the local seed. Not built: firm pages. |
| **S5. Claim your profile** | Done. A lawyer claiming a page gets a fourth onboarding step for bar admissions (or adds them later), then says what clients ask first (a headline started from their practice areas, the first consultation, how they meet), and the profile starts set to publish; how Spector answers starts from the usual choice and is changed in Settings, so claiming stays at four steps; nothing is public until they press Publish. Settings → Your profile lists what is left. Someone who already has an account signs in from the claim page and lands there too. Lawyers and students already on Spector see one card on Home, after the setup checklist is done or hidden, and closing it is for good. | Same onboarding as S2, in claim mode. An email that already has an account signs in; it never creates a duplicate. `20261224005590` adds `profiles.claim_prompt_closed_at`. The card is rendered from `components/setup/home-setup.tsx` (M1). |
| **S6. Consults and stats** | Done: a request, an answer to an interview invite and a finished bar check each reach the person in Notifications, with a switch in Settings. "Add to Clients" on a request makes a lead and an intake inquiry and runs the conflict search, including the other people named. Left: email notices (the repo has no mail service yet), and views, consult clicks and bookings for lawyers. | `20261224005390`. Uses M1's intake inquiries (`source` is `form` or `profile`) and the shared notifications. The internal bar-check page links to each state's own lookup (`apps/web/src/lib/bar-lookup.ts`). |
| **S7. Ad-rule checks and sharing** | "Specialist" is blocked without a certification on file. A past-results disclaimer and responsible lawyer are added, plus state labels. Every published version is kept. A website widget, QR business card and email signature. | |
| **S8. Try Spector** | Done, with recorded answers. "Open dashboard" on the landing page opens `/try`: a whole sample firm, no account. A new chat holds a case (a motion to dismiss, as a PDF) and a question, ready to send. Every product is open and full: clients, matters, documents with suggested edits and comments, templates, clauses, agreements to send and sign, invoices, a calendar, meetings and messages. Reaching for their own work (a client, a matter, a file, a date, a team) asks them to create an account, and the new workspace opens on that page. | No table, no server route and no model call; see "How `/try` works". |
| **S9. Product pages** | Done, twelve pages. `/product/`: verify, docs, agreements, clients, calendar, invoices, matters, client-portal and security. `/for/`: solo-lawyers, small-firms and large-firms. Each opens on its own scene and has parts a visitor can use without an account. The menus, footer and sitemap link to them. | No table and no server route; see "How the product pages work". |
| **S10. Terms and Privacy** | Drafted, not in effect. `/terms` and `/privacy` render from `components/site/legal/documents.ts`. What only the owner and their lawyer can supply (company name, address, email, state, liability cap, courts or arbitration, database region, the AI provider's training and retention terms) shows as a marked blank. Setting `EFFECTIVE` in `legal/facts.ts` puts them in force: the draft notice goes, search engines may read them, and sign-up asks people to agree. A test refuses that while a blank is left, and another refuses an AI provider the Privacy policy doesn't name. **Anyone who changes what Spector collects, keeps, sends out or stores in the browser updates the Privacy policy in the same PR.** |
| **S11. Firm pages** | Built. `/firms/[slug]` shows a firm's name, color, logo, what it does and every listed lawyer who works there. An owner or admin writes and publishes it at Settings, Firm, Public page; it's off until they do. A lawyer appears only if their own profile is in the directory, so a firm page never lists someone unchecked. Data: `firm_pages` (`20261224005690_firm_pages.sql`, renumbered at Go live), read through `packages/db/src/repo/firm-pages.ts`. Lawyer profiles link to their firm's page while it's public. |
| **S12. Blog** | Built, with one post. `/blog` and `/blog/[slug]` render from `components/site/blog/posts.ts` (what the index, sitemap and search engines need) and one component per post, listed in `post-page.tsx`. Every fact carries a numbered source, set in the margin, and is read in that source before it's published. Words from a court are in the serif. A new post needs a cover in `public/site/blog` and a share picture from `scripts/build-site-og.mjs`. |
| **S13. Finding your way** | Built, after the owner found the site hard to navigate (2026-12-23). The site has two sides with a bar each (`site-nav-menus.tsx`): lawyers choosing software get Product, Who it's for, Lawyer profiles and Pricing; people who need a lawyer (`/lawyers`, a lawyer's page, a firm's page) get only the directory and "I'm a lawyer". Each place is linked once in the bar, and a page passes `at` so the bar marks it. **A new public page picks its side, passes `at`, and joins an existing menu or the footer; it doesn't add a menu.** The landing page's cards lead to their product pages, and its by-practice tabs move to the practice pages. |

Later: state and practice-area pages (only once there are enough profiles), reviews from verified clients, custom domains, and AI bio drafting and lawyer matching (needs live AI).

## How `/try` works

- **It runs in the visitor's tab.** `components/try/` holds the sample and its screens; what they change is kept in `sessionStorage` until the tab closes, and "Start over" resets it. Nothing they type or drop is sent anywhere, and files aren't read. `try-isolation.test.ts` fails if anything it imports reaches the database, a model or a server action.
- **The sample is dated from the visitor's own today** (`buildDemo(today)`), and no deadline or hearing falls on a weekend or a federal holiday. Raise `DEMO_VERSION` when its shape changes.
- **Answers are recorded** (`answers.ts`), and the page says so. `answers.test.ts` checks that every quote is in its document. Lists such as "Who hasn't paid us?" are worked out from the sample as the visitor has changed it. A question it has no answer for offers an account and goes with them to sign-up.
- **The case PDF** in `public/try` is made from the same text the chat quotes: run `node scripts/build-try-pdf.mjs` in `apps/web` after changing `data/case-file.ts`.
- **Into an account:** `own-work.tsx` holds each prompt. `FIRST_STEPS` in `components/site/links.ts` lists the page each one leads to, and `FirstQuestion` opens it once after onboarding. Drafts made in the demo don't carry over.
- **Live answers** need the owner's yes first, with a question limit, a rate limit, a bot check, a daily spending cap and an off switch.
- **Before it goes live (owner, Dec 22):** `/try` stays in, and the site waits until everything is complete. The demo shows Messages, and fuller Invoices and Meetings than the product has today, so those ship first. As a product changes, its demo screens are updated to match. Add the Terms and Privacy pages.

## How the product pages work

- **One list.** `components/site/product/pages.ts` holds each page's name, address, search title, description and structured data. The menus, footer, sitemap and "More of Spector" read it. To add a page: an entry there, a component, a route under `(site)/product/` or `(site)/for/`, a scene, a share picture and a line in `e2e/local-product-pages.spec.ts`.
- **No shared template.** `shell.tsx` gives a page its bar, footer and structured data, and nothing in between. Each page's hero and sections come from what that product does, so don't turn them into one layout with the words swapped.
- **Claims match the product.** They were checked against `main` on Dec 22 (the six checks, the certificate, numbering styles, the rule that a matter opens only when cleared and signed). If you change one of these, tell the S owner. Verify says plainly that Spector isn't a citator; keep that.
- **Say what isn't there yet.** These pages name what's missing: online payment, sending invoices and reminders (Invoices); court rules, court holidays, email reminders and live sync (Calendar); client sign-in (Client portal); SOC 2, SSO, authenticator apps and retention rules (Security, Larger firms). When one ships, tell the S owner so the page can change. Docs has one editor at a time, so no page may say two people type together.
- **No device mock-ups** (owner, Dec 22). Client portal shows the screens alone, rounded, with no phone around them.
- **Scenes** are in `public/site/scenes` (AVIF at three widths, one WebP), made for Spector with an image generator and graded to the landing page's blue. They hold no text.
- **Share pictures** are the heroes themselves. After changing a hero, run `node scripts/build-site-og.mjs <address of a running site>` in `apps/web`.
- **What a visitor types stays on the page.** The signature, the name and the conflict search are never sent or stored.

## Going live with S2

Merging S2 doesn't open sign-up on the live site. With real sign-in it stays closed (no "Create account", `/sign-up` not found) until the owner does both:

1. In Supabase Auth, turn on "Allow new users to sign up". The emailed code comes from the Magic Link template, which already shows `{{ .Token }}`. If email confirmations are on in the hosted project, the "Confirm signup" template must show `{{ .Token }}` too.
2. In Vercel, set `SPECTOR_SIGN_UP=open` for the `web` service.

Before then, add Terms and Privacy pages and link them under the sign-up form.

## Going live with S4

Before `/lawyers` opens, set `SPECTOR_STAFF_EMAILS` in Vercel to the people who check bar admissions, and decide who does it: nobody is listed until someone has.

## Files other owners hold

These slices change a few shared files. Tell the S owner before changing them, and the S owner says so in each PR.

- `apps/web/src/proxy.ts`: `/` skips the session refresh, and sends a signed-in person to `/dashboard` (S1).
- The shell's Home links, `chat-scope.ts`, `use-check-session.ts` and guided setup's "Go to Home" (M0, M1): they go to `/dashboard` (S1).
- `(auth)/layout.tsx`, `(auth)/sign-up`, `(auth)/no-firm` and the sign-in screens: open sign-up and the split screen (S2). The layout no longer draws the page; `AuthPage` in `sign-in/screens.tsx` does. A signed-in person with no firm now goes to `/onboarding` instead of the "ask your owner" note, and local "Sign in as" also lists people who signed up on this computer.
- Guided setup's first-visit redirect, and the firm profile: M1 (S2). Onboarding sets `setup_started_at`; `StatesField` and `ToggleGroup` in `firm-profile-form.tsx` are now exported for onboarding, and `StatesField` takes an optional `hint`.
- Settings → Team: M1 (S3). The page now opens on People (the directory) with the existing table under a Roles tab (`?view=roles`); `team-table.tsx` is unchanged. Colleague pages live at `/settings/members/[userId]`, and Settings gains "Your profile".
- Intake inquiries and the inquiry panel: M1 (S6). An inquiry can now come from a profile request.
- Notifications and their settings (S6): three new kinds and a "Requests from your page" switch.
- The home page and the composer: M0. Onboarding's question waits in the composer (S2): Home renders `FirstQuestion`, which hands the landing page's question to the shell's `startChat` once, or opens the page a visitor of `/try` was heading for (S8). `signUpOn` in `components/shell/signed-in.tsx` now follows `signUpOpen`.

## Migrations

Code `90`, after the newest version on `main` (see [handoff.md](handoff.md#migrations)). Every new table needs RLS and a test in `packages/db/test/`.
