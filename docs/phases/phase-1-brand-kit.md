# Phase 1, Slice 2: the brand kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An owner or admin sets the firm's brand once: light and dark logos, one brand colour (shades derived, failing contrast refused), a font from a short list, the portal address, the email sender and the footer. They compare the portal, an email and an invoice side by side, then publish.

**Architecture:**
- **Rules (core).** The brand's rules live in `@spector/core` (`packages/core/src/brand`), browser-safe: colour maths, the font list, portal address rules, validation, and the theme variables a branded surface reads.
- **Storage (database).** The kit is two rows per firm in `public.brand_kits`: the draft being edited and the published kit clients will see. Logos are immutable rows in `public.brand_assets`.
- **Access.** Owners and admins write under row-level security; everyone at the firm reads. Publishing copies the draft into the published row, and a trigger logs it.
- **The page.** Settings → Brand is the form beside a live preview of three surfaces, themed only through CSS variables. The portal (a later phase) will reuse the same `brandTheme()`.

**Tech stack:** Next 16 (cache components), React 19, Tailwind 4, Radix, `next/font/google`, Postgres 17 (PGlite locally), Vitest, Playwright with axe.

**Spec:** "The brand kit", "Firm themes" and the guided setup's brand step in the [Product Development Plan](https://claude.ai/artifact/Gb4aBD4Z4PviBLHRT3XzbL) (Tab 1). The roles table: owners and admins manage the brand kit.

## Global constraints

- Phase 1's constraints hold (`docs/phases/phase-1-firm-setup.md` once Slice 1 merges): white and blue, black only for text, corners 2 to 6px; synthetic data only; no live AI; axe clean; keyboard only works everywhere; sentence-case copy with one name per action ("Publish brand" → "Brand published").
- The migration is `20261224000700_brand_kit.sql`. It sorts after main's newest (`20261224000200`) and after Slice 1's `20261224000600`, so this PR merges after Slice 1's. If main gains a newer migration first, rename it after main's newest.
- Spacing, radius, layout and status colours never change with a brand. Only the colour, font and logo do ("Firms choose their identity; Specter keeps the quality").

## Review focus

1. **A hostile SVG:** a `<script>`, an `onload=`, a `javascript:` link, `<foreignObject>`, an external `href` or an `<!ENTITY>`. Refused on upload, and the asset route serves every logo with `Content-Security-Policy: sandbox` and `nosniff`. Pinned in Task 3.
2. **A colour too light to read** (`#ffd400`, `#a3c4ff`, white): refused with a darker suggestion that passes 4.5:1 on white, offered in one click. Pinned in Tasks 1 and 4.
3. **Two firms want one portal address,** at the same moment or one draft against another's published address. The second gets "That portal address is taken", and a reserved word (`www`, `api`, `spector`) is refused. Pinned in Tasks 1 and 2.
4. **An attorney posts the save, upload or publish action by hand.** The database refuses all three, and the page says who can change the brand. Pinned in Tasks 2 and 3.
5. **Publishing an unchanged draft, or before any draft exists.** The first publishes the firm's defaults. The second is a no-op with no audit line. Pinned in Task 3.

---

## Calls made where the plan is silent

- **A draft and a published kit.** The spec has the firm preview "before the firm publishes its brand", so edits land in a draft that nobody outside Settings sees. Draft saves aren't logged; each publish is one audit line naming what changed.
- **Logos live in the database for now** (PNG or SVG, at most 512 KB each), behind the same row-level security as everything else. They move to storage when the portal goes public and emails need public image URLs.
- **The brand colour must reach 4.5:1 against white,** because it is both a button fill under white text and link text on white. A lighter colour is refused with the nearest darker shade that passes.
- **The font list is six families:** Instrument Sans (Spector's own, the default), Inter, IBM Plex Sans, Source Serif 4, Libre Baskerville and EB Garamond. The firm's own licensed web font comes later; it needs a font upload and a licence check.
- **The portal address is reserved now and served later.** It shows as `smith-law.localhost:3000`, but no portal answers there until the portal phase.
- **The email sender is stored, not used.** Nothing sends email until go-live.
- **Before the first save, the draft is the firm's defaults:**
  - name, sender name: the firm's name
  - colour: Spector blue (`#2457f5`, `--cta` in `globals.css`)
  - font: Instrument Sans
  - portal address: suggested from the firm's name
  - logos: none, so previews show the firm's name in type

---

### Task 1: the brand's rules (core)

**Files:** Create `packages/core/src/brand/brand.ts`, `packages/core/src/brand/brand.test.ts`, `packages/core/src/brand/index.ts`; Modify `packages/core/src/index.ts` (a line away from Slice 1's, so the two branches merge cleanly).

**Produces:**
- `BRAND_FONTS: readonly { id: BrandFontId; label: string; kind: "sans" | "serif" }[]`: ids `instrument_sans`, `inter`, `ibm_plex_sans`, `source_serif`, `libre_baskerville`, `eb_garamond`.
- `contrast(a: string, b: string): number` (WCAG 2.x relative luminance, hex in).
- `brandShades(hex)` returns `{ base, hover, soft, softText, on }`:
  - `hover` is darker than `base`.
  - `soft` is a light tint for backgrounds.
  - `softText` reaches 4.5:1 on `soft`.
  - `on` is `#ffffff` for text on `base`.
- `readableShade(hex): string`: `hex` itself when it reaches 4.5:1 on white, otherwise the lightest darker shade of the same hue that does.
- `suggestPortalAddress(firmName): string`.
- `portalAddressError(addr): string | null`:
  - 3 to 40 characters: lowercase letters, digits and single hyphens, with no hyphen at either end.
  - Not in `RESERVED_ADDRESSES` (www, app, api, admin, portal, mail, email, help, support, status, docs, blog, spector, specter, login, auth, static, assets, cdn).
- `parseBrandKit(raw)` returns `{ ok, kit } | { ok: false, errors }` for the fields:
  - `color`: `#rrggbb`, lowercased
  - `font`
  - `portalAddress`
  - `senderName`: 1–80 characters
  - `replyTo`: an email, or empty
  - `footerContact`: at most 300 characters and 4 lines
  - `privacyUrl`: https, or empty
  - `logoLight` and `logoDark`: an asset uuid or null
- `brandTheme(kit): Record<"--brand" | "--brand-hover" | "--brand-soft" | "--brand-soft-text" | "--brand-on" | "--brand-font", string>`.

**Tests:**
- Contrast: `contrast("#ffffff", "#000000")` is 21; `contrast("#2563eb", "#ffffff") >= 4.5`.
- Shades:
  - `brandShades("#1d4ed8")` passes every pair at 4.5.
  - `readableShade("#ffd400")` differs from its input and reaches 4.5 on white.
  - `readableShade("#1d4ed8")` is unchanged.
- Validation:
  - "Use a colour that reads on white" for `#ffd400` (the error carries the suggestion).
  - Portal address cases: `smith-law` ok; `Smith Law`, `-smith`, `smith--law`, `ab`, `api` refused, each with its own message.
  - `suggestPortalAddress("Marrow & Lisle LLP")` is `marrow-lisle`.
  - `parseBrandKit` returns every field's error at once.

### Task 2: the brand kit in the database

**Files:** Create `supabase/migrations/20261224000700_brand_kit.sql`, `packages/db/test/brand-kit.test.ts`.

- **`public.brand_assets`:**
  - columns: `id`, `workspace_id`, `content_type in ('image/png','image/svg+xml')`, `bytes bytea` (1 to 524288), `sha256`, `width`, `height`, `created_by`, `created_at`
  - no update or delete grant
  - members of the firm select; owners and admins insert
- **`public.brand_kits`:**
  - columns: `(workspace_id, stage in ('draft','published'))` primary key, the Task 1 fields with matching checks (colour shape, font list, address shape and reserved words, lengths), `logo_light` and `logo_dark` referencing a `brand_assets` row of the same firm, `updated_by`, `updated_at`
  - members select; owners and admins insert and update
  - org workspaces only
- **The portal address check:** a `security definer` before-trigger takes `pg_advisory_xact_lock(hashtext(portal_address))`. It raises `23505` with message `portal address taken` when another firm's row (either stage) holds the address.
- **Audit:** an after-trigger on the published row writes `brand.published` with "Published the brand kit" and detail `{changed: [...fields]}` when published values change; a no-op publish writes nothing.

**Tests:**
- An admin's draft round-trips.
- An attorney's insert or update is refused (42501, or 0 rows under RLS).
- Each check refuses its bad value (`/violates/`).
- Another firm's draft and published address both block it.
- A logo from another firm is refused.
- Assets can't be updated or deleted.
- Publishing writes one audit line naming changed fields; publishing again unchanged writes none.
- A personal workspace can't have a kit.

### Task 3: reading, saving, uploading and publishing (server)

**Files:**
- Create:
  - `apps/web/src/server/brand-kit.ts`
  - `apps/web/src/lib/brand-logo.ts` (`checkLogo(bytes, type)`)
  - `apps/web/src/app/(paper)/(app)/settings/brand/actions.ts`
  - `apps/web/src/app/api/brand/assets/[id]/route.ts`
- Tests:
  - `apps/web/src/lib/brand-logo.test.ts`
  - `apps/web/src/app/(paper)/(app)/settings/brand/brand-kit.test.ts` (PGlite)

**Produces:**
- `brandKit()` (cached) returns `{ draft, published, canEdit, roleLabel, publishedAt, publishedBy }`. The draft falls back to the published kit, then to the firm's defaults.
- `saveBrandDraft({ kit, seen })` writes only the fields that changed against `seen`, as Slice 1's save does. It returns `"invalid"`, `"forbidden"`, `"taken"` or `"failed"` with a message.
- `uploadBrandLogo(formData)` (`variant` light|dark, `file`):
  - Refuses, each with its own message: over 512 KB, a type other than PNG or SVG (checked by magic bytes, not the name), an unsafe SVG (Review focus 1).
  - Stores the asset and points the draft at it.
- `publishBrandKit()`: upserts the published row from the draft, then `refresh()`.
- `GET /api/brand/assets/[id]`:
  - Reads under the viewer's RLS, so another firm's id is a 404.
  - Headers: `Content-Type`, `Cache-Control: private, max-age=31536000, immutable`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`.

**Tests:**
- Each hostile SVG is refused; a plain SVG and a PNG pass, with the PNG's size read from its header.
- The owner saves, uploads and publishes; the audit line appears.
- An attorney is told "Only owners and admins can change the brand." on all three.
- A taken address returns "That portal address is taken. Try another." under the field.
- Publishing with no draft publishes the defaults.

### Task 4: Settings → Brand

**Files:**
- Create:
  - `apps/web/src/app/(paper)/(app)/settings/brand/page.tsx`
  - `apps/web/src/components/settings/brand-kit-form.tsx`
  - `apps/web/src/components/settings/brand-preview.tsx`
  - `apps/web/src/lib/brand-fonts.ts` (`next/font/google`, `preload: false`, imported only by the preview)
- Modify: `settings-nav.tsx` (adds "Brand" after "Firm").
- Test: `apps/web/src/components/settings/brand-kit-form.test.tsx`.

**Form sections:**
- **Logo:** light and dark drop zones, each also a button that opens the file picker, with Replace and Remove.
- **Colour:** a hex field beside a native picker. Swatches show base, hover and soft. A too-light colour shows the refusal with "Use #xxxxxx", which applies it.
- **Font:** six radio cards, each set in its own face.
- **Portal address:** the field with a `.localhost:3000` suffix.
- **Email:** sender name and reply-to.
- **Footer:** contact text and a privacy notice link.

**Previews:** three side by side at 1280px and stacked below 1024px:
- the portal's home: logo, a matter card, a primary button
- an email: logo header, a short notice, a button, the footer
- an invoice: logo, the firm's name, a line items table, a total, the footer

Each card carries a "Powered by Spector" mark. Only `brandTheme()` variables style them. The dark logo shows on the portal's dark header and the light logo everywhere else.

**Publish bar:**
- Before publishing: "Unpublished changes" plus "Publish brand" (primary); a toast says "Brand published".
- After: "Published <date> by <name>".
- "Save draft" saves without publishing.

**Readers** see the published kit read-only with "Only owners and admins can change the brand."

**Tests:**
- Editing the colour restyles the previews (the `--brand` variable changes).
- A too-light colour shows the suggestion, and "Use …" applies it.
- Choosing a font restyles the previews.
- Save draft sends only the changes.
- Publish is offered only when the draft differs from the published kit.
- A reader sees no form.

### Task 5: acceptance

- Browser on a separate PGlite stack (127.0.0.1, its own data dir):
  - As Dana: upload both logos (synthetic files made in the scratchpad), pick a colour that is too light, take the suggestion, choose Libre Baskerville, set `marrow-lisle`, publish.
  - Then confirm the toast and the audit line.
  - As Sam: the published kit is read-only.
- axe has no violations in either view; keyboard only through every control.
- Write "As built (Slice 2)", then run the full gate and open the PR.

---

## As built (Slice 2)

**What shipped**

- **Core (`packages/core/src/brand/`):** the colour rule with the nearest readable shade, six fonts, the portal address rules and suggestion, `parseBrandKit` with one message per field, and `brandTheme()`.
- **Database (`20261224000700_brand_kit.sql`):** `brand_assets` and `brand_kits`, with one draft row and one published row per firm. Every core rule is repeated as a check constraint. A locked claim refuses a portal address another firm already holds, and each publish writes one audit line naming the fields that changed.
- **Server:** save the draft against what the page showed; upload a logo (PNG by signature, SVG only when it is plain); publish. Logos are served from `/api/brand/assets/[id]`, only to members of the firm, with a sandbox CSP and `nosniff`.
- **Settings → Brand:** an editor with a live preview beside it, and a review that shows the portal, an email and an invoice side by side before publishing. Readers see the published brand and are told who can change it.

**Calls made while building**

- **Dark mode.** Main now has a dark theme. The editor follows the app's theme, but the previews and the light logo's tile stay white, because they show what a client sees.
- **Matching the database on links.** The privacy link must start with lowercase `https://` and have a host with a dot, the same rule as the database's check, so the page never accepts a link that the save would then refuse.
- **One size limit.** The 512 KB logo limit lives in core (`BRAND_LOGO_MAX_BYTES`), so the page, the upload action and the database's check use the same number.
- **Focus after the review closes.** It goes back to Review and publish. After a publish it goes to the status line, because the button turns off once the page refreshes.

**Acceptance (127.0.0.1:3400, its own PGlite data)**

- As Dana:
  - A hostile SVG (`onload`) was refused with "This SVG has scripts or links to other files…".
  - Both synthetic logos uploaded and showed in all three previews.
  - `#ffd400` was refused, with "Use #8c7500" offered (4.5:1). One click applied it.
  - Libre Baskerville restyled every preview, and "Marrow Lisle" became `marrow-lisle`.
  - Save draft showed "Draft saved". Publish brand showed "Brand published", and the status line read "Published Dec 14, 2026 by Dana Okafor" (firm time zone).
  - The audit log has "Published the brand kit" (`brand.published`).
- As Sam: the published brand is read-only, the logos load, and the page says "Only owners and admins can change the brand."
- axe found no violations in the editor, the review or the reader, in light or dark.
- Keyboard: Tab reaches every control, the arrow keys move between fonts, Enter opens the review, and Escape closes it and returns focus. No console errors.
- Fixed during acceptance, each with a test written first:
  - The light tile was dark in dark mode.
  - The two publish buttons weren't primary.
  - Two preview colours were below 4.5:1: "Powered by Spector" and the avatar overlay.
  - Focus was lost when the review closed.

**Code review (medium), fixed with tests written first**

- A suggested portal address another firm held blocked a firm's first upload or publish. The firm is now offered the nearest free address (`smith-2`) from `private.free_portal_address`, and the claim still decides.
- An upload refused over the address put "Check the fields marked below." on the logo tile. It now goes under the address.
- Publishing handed back only `changed`, so another admin's saved change didn't show. It now returns the published kit.
- The address was shown under a literal `localhost:3000`. It now sits under this site's own host (`SPECTOR_SITE_URL`).
- A colour typed without `#` drew a false error. Save could also store the last good colour while the field showed a bad one.
- In a personal workspace the page was editable but every save failed. It now says "Only a firm has a brand."
- The SVG check missed `<svg/onload=…>`, `<svg:script>` and `<x:foreignObject>`.

**Deferred**

- "Brand published" still shows when another admin had already published the same kit (`changed: false`).
- Before anything is published, readers see the draft, under a line saying clients will see it.
- The upload action reads the file before the owner/admin check. The database still refuses the write.

- In the reader's three-up grid at about 650px wide, the portal preview's tab row clips "Messages".
- The sticky bar's status line wraps to two lines when both buttons show in a narrow column.
- Logos move from the database to storage when the portal goes public (planned above).
