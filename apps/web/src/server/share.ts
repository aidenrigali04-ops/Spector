import "server-only";
import { DEFAULT_BRAND_COLOR, DEFAULT_BRAND_FONT, placeLine, SCHOOL_YEARS, type BrandFontId } from "@spector/core";
import type { PublishedContent, VisitKind } from "@spector/db";
import { cache } from "react";
import type { CardText } from "@/components/profile/share/card";
import { VISIT_DAYS, visitsOf, type Visits } from "@/components/profile/share/visits";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { brandKitIn } from "./brand-kit";
import { asViewer, row, rows } from "./sql";

/** What the Share tab needs (S25): the signed-in person's live page, what to print of it, and how often it was opened. */
export interface OwnShare {
  slug: string;
  student: boolean;
  /** The page's whole address, and its path here. */
  url: string;
  path: string;
  /** Taking requests, or invitations. */
  open: boolean;
  /** Found only by people who have the link. */
  byLink: boolean;
  /** The site is still at an address it will leave, so nothing with the address on it should be printed. */
  temporary: boolean;
  /** What the card and the signature say until the person changes it. */
  text: CardText;
  font: BrandFontId;
  /** The firm's own colour, or null while it has none. */
  color: string | null;
  logo: string | null;
  /** The page shows a photo, so the signature can. */
  photo: boolean;
  /** The states where this person's admission is verified, for the badge. */
  admitted: string[];
  visits: Visits;
}

/** Null while there's no live page. Read as the person, from the copy that's public: a change they haven't published isn't here either. */
export const ownShare = cache(
  async (): Promise<OwnShare | null> =>
    asViewer(async (q, viewer) => {
      const live = await row<{ slug: string; content: PublishedContent; visibility: "link" | "public"; firm: string; open: boolean; timezone: string; today: string }>(
        q,
        `select v.slug, v.content, v.visibility, v.workspace_id::text as firm, m.open_to_requests as open, w.timezone, (now() at time zone w.timezone)::date::text as today
         from public.member_profile_versions v join public.member_profiles m on m.user_id = v.user_id join public.workspaces w on w.id = v.workspace_id
         where v.user_id = $1 and v.status = 'published'`,
        [viewer.id],
      );
      if (!live) return null;
      const kit = await brandKitIn(q, live.firm, "published");
      const firm = await row<{ phone: string | null; street: string | null; city: string | null; state: string | null }>(
        q,
        "select phone, street, city, state from public.firm_pages where workspace_id = $1",
        [live.firm],
      );
      const admitted = await rows<{ state: string }>(
        q,
        `select state from public.bar_admissions where user_id = $1 and status = 'verified' and lower(btrim(verified_name)) = lower(btrim($2))
         order by admitted_year nulls last, state`,
        [viewer.id, live.content.name],
      );
      const visits = await rows<{ day: string; kind: VisitKind; times: number }>(
        q,
        `select day::text as day, kind, times from public.member_profile_visits where user_id = $1 and day > $2::date - $3::int`,
        [viewer.id, live.today, VISIT_DAYS],
      );
      const asked = await row<{ n: number }>(
        q,
        `select count(*)::int as n from public.profile_requests where to_user = $1 and (created_at at time zone $4)::date > $2::date - $3::int`,
        [viewer.id, live.today, VISIT_DAYS, live.timezone],
      );

      const c = live.content;
      const student = c.kind === "student";
      const path = `/${student ? "interns" : "lawyers"}/${live.slug}`;
      // Their own page's phone and address first, then the firm's.
      const office = student ? null : c.street ? c : firm?.street ? firm : null;
      return {
        slug: live.slug,
        student,
        path,
        url: new URL(path, siteUrl()).toString(),
        open: live.open,
        byLink: live.visibility === "link",
        temporary: !searchEnginesAllowed(),
        text: {
          name: c.name,
          title: student ? (SCHOOL_YEARS.find((y) => y.id === c.schoolYear)?.short ?? "Law student") : (c.title ?? ""),
          firm: (student ? c.school : c.firm) ?? "",
          phone: (student ? null : (c.phone ?? firm?.phone)) ?? "",
          email: c.email ?? viewer.email,
          place: office ? [office.street, placeLine(office.city, office.state)].filter(Boolean).join(", ") : placeLine(c.city, c.state),
          beside: student
            ? live.open ? "Scan to see my experience and invite me to interview." : "Scan to see my experience."
            : live.open ? "Scan to see my work or ask for a consultation." : "Scan to see my work.",
        },
        font: kit?.font ?? DEFAULT_BRAND_FONT,
        color: kit && kit.color.toLowerCase() !== DEFAULT_BRAND_COLOR ? kit.color.toLowerCase() : null,
        logo: student ? null : (kit?.logoLight ?? null),
        photo: Boolean(c.photo),
        admitted: student ? [] : admitted.map((a) => a.state),
        visits: visitsOf(visits, asked?.n ?? 0, live.today),
      };
    }),
);
