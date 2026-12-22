# S. Site, lawyer directory and claim onboarding

Owner's direction, Dec 21, 2026. This takes over track S in [PLAN.md](../PLAN.md) (the marketing site and SEO engine). None of it needs a live AI model.

## What it is

Spector gets a public face. It has three parts:

- **A landing page** at `/` for anyone who isn't signed in.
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
- **`/` depends on who's asking.** A visitor sees the landing page. A signed-in person sees their workspace.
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

## Site design (owner, Dec 22)

The first build of the landing page and `/claim` was rejected. The owner kept the hero and chose the direction called "Open Matter". These notes cover S1's files under `apps/web/src/components/site/`.

- **Show the product, not illustrations.** Every section is a real screen drawn with the app's tokens, in the frames from `frame.tsx`.
- **One sample matter through the page.** The fictional Ellis lease dispute runs through Verify, the matter screen, the client portal and the activity record. Each sample says it's fictional.
- **Type.** Headings are plain, left-aligned and large (`H2` and `SectionHeading` in `heading.tsx`). The serif is only for words from documents and people, plus the hero and the closing.
- **The top bar.** Solution, Use cases, Pricing and Resources, then Sign in and "Get started free". Each menu opens into a panel, the pattern tryprofound.com uses. Solution shows each product by its logo from `components/brand/logos.tsx`. The menus' links are in `site-nav-menus.tsx` and only point to pages that exist.
- **`/claim`.** The words sit on the left and the profile on the right. Below them are four rows, each with a picture:
  - a search result, with the structured data behind it
  - an AI assistant's answer that cites the profile
  - the consultation request in Clients
  - a firm searching the directory
- **Claims stay true.** The site promises no rankings and shows no customer logos, prices or certifications we don't have. The AI picture says assistants decide what they show.
- **Plans are decided at launch** (owner, Dec 22). Until then the site shows Free, and Firm as "Talk to us", with no prices. That replaces the three plans in the Dec 21 decision above.
- **Speed.** The sky photo is served as pre-sized AVIF and WebP in a `<picture>`, because `next/image` is lint-banned here. The demo's heavier screens load when the browser is idle. Fonts load without their unused axes: S1 changes the shared `app/(paper)/layout.tsx` so every page preloads 133 KB of fonts instead of 282 KB.

## Decided on Dec 22: `/dashboard`, a demo without an account, and new sign-in screens

The owner changed the front door. These changes land with S1, S2 and a new slice, S8, before anything goes live. There are no real users yet, so nothing has to keep the old addresses working.

- **`/` is always the landing page.**
  - The workspace home moves from `/` to `/dashboard`, and the rule in `proxy.ts` that swapped `/` between the two goes away.
  - A signed-in person who opens `/` is sent to `/dashboard`.
  - Sign-in, onboarding and claim all end at `/dashboard`.
  - Only the home page moves: `/docs`, `/clients` and the other products keep their addresses.
  - The existing links and redirects to `/` (the rail, the page frame, guided setup and sign-in) change with S1. No browser test opens `/` directly.
- **S8. Try without an account (`/try`).** "Open dashboard" on the landing page takes a visitor to a demo dashboard, where they can ask Spector questions without an account.
  - It's prefilled with a detailed, fictional demo document, so visitors can test how capable Spector is.
  - Uploads are refused on the server. Docs and the other products show as locked, with a prompt to create an account.
  - Nothing is stored: no account and no database rows. The conversation lives in the browser tab and carries into the new workspace after sign-up.
  - It's its own page, separate from `/dashboard`, and never uses the workspace's data code, so a mistake can't show a visitor a firm's data.
  - Every question is a real, paid model call, so it has:
    - a cap on questions per visitor
    - a rate limit on Vercel's firewall
    - a bot check
    - a daily spending cap with an off switch
    - length limits on questions and answers
  - It shows a "Spector isn't a law firm and doesn't give legal advice" notice. Terms and Privacy pages must exist before it launches.
  - It's built and tested locally on recorded answers. Trying it on the live model needs the owner's yes, because it costs money.
- **New sign-in and sign-up screens (in S2).** The screen splits in two: the form on one side, a motion visual on the other.
  - The steps don't change: password and emailed code, invites, and password reset.
  - The visual loads after the form, and holds still for people who turn motion off.
- **The flows:**
  - A visitor: `/` → Open dashboard → `/try` → Create account → sign-up → onboarding → `/dashboard`
  - A lawyer: `/claim` → sign-up → onboarding in claim mode → `/dashboard`
- **Order:** S3, S5 and S4 first, which finish the claim flow, then S8.
- **Still open for the owner:** the demo's daily spending cap, and whether to move from `spector-zeta.vercel.app` to `spector.vercel.app`. Changing the address means updating `SPECTOR_SITE_URL` (production reports itself unhealthy without it) and Supabase's site address and redirect list.

## Slices

| Slice | What a person can try | Notes |
| --- | --- | --- |
| **S1. Landing page** | A visitor opens `/` and sees the hero with the playing demo, workflows, Verify, the client portal, "Claim your profile", security, plans, FAQ and a closing question box. A signed-in person still gets their workspace at `/`. "Talk to us" saves a request. | `proxy.ts` sends visitors at `/` to the landing page. Adds `robots.ts`, `sitemap.ts` and share images. One small table for "Talk to us" requests. |
| **S2. Sign-up and onboarding** | Start free → sign up → onboarding (name, role, solo or firm, practice areas, state, how you like answers) → the dashboard, set up for you. A question typed on the landing page is waiting in the composer. | Real sign-up uses Supabase Auth with an emailed code. Local sign-up writes to PGlite. Onboarding creates the firm (with you as owner) or asks to join an existing one. It fills in the firm profile so guided setup doesn't ask again. |
| **S3. Profiles inside the firm** | Settings → Your profile, with a live preview. Team becomes a people directory. Pick a visibility level. Publishing saves an approved copy, and a firm can require approval first. | New tables need RLS and tests. Public pages read only published copies. |
| **S4. Public directory** | `/lawyers`: search and filter. Profile pages with "Request a consultation" and "Save contact". Firm pages. A verification queue on Spector's internal pages. | Structured data Google reads, a share image per profile, sitemap entries. Fictional lawyers in the local seed. |
| **S5. Claim your profile** | Claim profile → sign up → onboarding with profile and bar steps → dashboard. Existing members see a one-time "claim your profile" card and can opt in from Settings. | Same onboarding as S2, in claim mode. An email that already has an account signs in; it never creates a duplicate. |
| **S6. Consults and stats** | "Request a consultation" becomes a lead in Clients with a conflict check, and the lawyer is notified. Lawyers see views, consult clicks and bookings. | Uses M1's intake form. Coordinate with the M1 owner. |
| **S7. Ad-rule checks and sharing** | "Specialist" is blocked without a certification on file. A past-results disclaimer and responsible lawyer are added, plus state labels. Every published version is kept. A website widget, QR business card and email signature. | |

Later: state and practice-area pages (only once there are enough profiles), reviews from verified clients, custom domains, and AI bio drafting and lawyer matching (needs live AI).

## Files other owners hold

These slices change a few shared files. Tell the S owner before changing them, and the S owner says so in each PR.

- `apps/web/src/proxy.ts`: the `/` routing (S1).
- `(auth)/sign-up` and the sign-in screens: open sign-up (S2).
- Guided setup's first-visit redirect, and the firm profile: M1 (S2).
- Settings → Team: M1 (S3).
- The intake form: M1 (S6).
- The home page and the composer: M0. Onboarding's question waits in the composer (S2).

## Migrations

Code `90`, after the newest version on `main` (see [handoff.md](handoff.md#migrations)). Every new table needs RLS and a test in `packages/db/test/`.
