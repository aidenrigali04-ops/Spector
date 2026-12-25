import { clsx } from "clsx";
import { BadgeCheck, MapPin } from "lucide-react";

/*
 * A public lawyer profile as the directory will show it (S4), drawn for the site: the claim page's hero picture and the
 * landing page's profile section. The intern page shows the same page for a law student. Elena Park and her firm, and
 * Noah Reyes and his school, are fictional.
 */

/** What the top of a profile and its request card show. */
export type SampleProfile = {
  name: string;
  /** The line under the name: what they do and where. */
  line: string;
  place: string;
  photo: string;
  /** Only something Spector has checked. */
  verified?: string;
  areasLabel: string;
  areas: readonly string[];
  request: { title: string; body: string; open: string };
};

export const SAMPLE_LAWYER = {
  name: "Elena Park",
  title: "Family law attorney",
  firm: "Park Family Law",
  place: "Brooklyn, New York",
  verified: "Bar admission verified in New York",
  about:
    "I help families in Brooklyn and Queens through divorce, custody and the agreements that come before and after. Most of my clients have never hired a lawyer, so I explain each step plainly and tell you what it will cost before we start.",
  areas: ["Divorce", "Child custody", "Prenuptial agreements", "Mediation"],
  admitted: "New York, 2014. New Jersey, 2016.",
  languages: "English, Korean",
  email: "elena@parkfamilylaw.example",
} as const;

const L = SAMPLE_LAWYER;

export const LAWYER_PROFILE: SampleProfile = {
  name: L.name,
  line: `${L.title} at ${L.firm}`,
  place: L.place,
  photo: "/site/elena-park.webp",
  verified: L.verified,
  areasLabel: "Practice areas",
  areas: L.areas,
  request: { title: "Request a consultation", body: "Free first consultation, 30 minutes", open: "Taking new clients" },
};

export const INTERN_PROFILE: SampleProfile = {
  name: "Noah Reyes",
  line: "Second-year law student at Kingsbridge Law School",
  place: "Brooklyn, New York",
  photo: "/site/noah-reyes.webp",
  areasLabel: "Interests and skills",
  areas: ["Family law", "Litigation", "Legal research", "Moot court", "Spanish"],
  request: { title: "Invite to interview", body: "Looking for a summer 2027 internship", open: "Open to offers" },
};

/** A sample person's portrait: a generated picture of someone who doesn't exist, like the rest of the sample. */
export function ProfilePhoto({ src, className }: { src: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small pre-sized picture; the optimizer 404s on our setup (sky.tsx).
    <img src={src} alt="" width={192} height={192} decoding="async" className={clsx("shrink-0 rounded-full bg-[#dbe5ff] object-cover", className)} />
  );
}

export const LawyerPhoto = ({ className }: { className?: string }) => <ProfilePhoto src={LAWYER_PROFILE.photo} className={className} />;

export function ProfileHeader({ person = LAWYER_PROFILE, size = "lg" }: { person?: SampleProfile; size?: "lg" | "md" }) {
  return (
    <div className="flex items-start gap-4 sm:gap-5">
      <ProfilePhoto src={person.photo} className={size === "lg" ? "size-16 sm:size-[76px]" : "size-14"} />
      <div className="min-w-0">
        <p className={clsx("leading-[1.2] font-semibold tracking-[-0.025em] text-ink", size === "lg" ? "text-[24px] sm:text-[28px]" : "text-[22px]")}>{person.name}</p>
        <p className="mt-0.5 text-[15px] text-ink-2">{person.line}</p>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          <span className="flex items-center gap-1 text-muted">
            <MapPin className="size-3.5" aria-hidden="true" />
            {person.place}
          </span>
          {person.verified ? (
            <span className="flex items-center gap-1 font-medium text-cta-ink">
              <BadgeCheck className="size-4" aria-hidden="true" />
              {person.verified}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
}

export function AreaChips({ person = LAWYER_PROFILE, className }: { person?: SampleProfile; className?: string }) {
  return (
    <ul aria-label={person.areasLabel} className={clsx("flex flex-wrap gap-1.5", className)}>
      {person.areas.map((a) => (
        <li key={a} className="rounded-md bg-surface px-2.5 py-1 text-[13px] text-ink-2">
          {a}
        </li>
      ))}
    </ul>
  );
}

const FakeField = ({ label, tall = false }: { label: string; tall?: boolean }) => (
  <span className="flex flex-col gap-1">
    <span className="text-[12px] text-ink-2">{label}</span>
    <span className={clsx("block rounded-md border border-line-strong bg-paper", tall ? "h-16" : "h-9")} />
  </span>
);

function RequestCard({ request, fields }: { request: SampleProfile["request"]; fields: boolean }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-paper p-5 shadow-raise">
      <div>
        <p className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{request.title}</p>
        <p className="mt-1 text-[13.5px] text-ink-2">{request.body}</p>
        <p className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-ok">
          <span aria-hidden="true" className="size-2 rounded-full bg-ok-mark" />
          {request.open}
        </p>
      </div>
      {fields ? (
        <div aria-hidden="true" className="flex flex-col gap-3">
          <FakeField label="Your name" />
          <FakeField label="What's it about?" tall />
        </div>
      ) : null}
      <span className="grid h-10 place-items-center rounded-lg bg-cta text-[14px] font-medium text-cta-fg shadow-button-primary">{request.title}</span>
      {fields ? <p className="text-[12px] leading-5 text-muted">Elena replies from her Spector workspace, usually within a day.</p> : null}
    </div>
  );
}

/** The whole page (a lawyer's) or its top half (anyone's). */
export function ProfilePage({ person = LAWYER_PROFILE, compact = false }: { person?: SampleProfile; compact?: boolean }) {
  return (
    <div className={clsx("grid gap-8 text-left", compact ? "p-6 sm:p-7" : "p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_300px] md:gap-12")}>
      <div className="flex min-w-0 flex-col gap-7">
        <ProfileHeader person={person} size={compact ? "md" : "lg"} />
        {compact ? null : (
          <section aria-label="About">
            <p className="text-[13px] font-medium text-muted">About</p>
            <p className="mt-2 max-w-[60ch] text-[15.5px] leading-[1.7] text-ink-2">{L.about}</p>
          </section>
        )}
        <div>
          {compact ? null : <p className="mb-2.5 text-[13px] font-medium text-muted">Practice areas</p>}
          <AreaChips person={person} />
        </div>
        {compact ? null : (
          <dl className="grid gap-5 border-t border-line pt-6 text-[14px] sm:grid-cols-2">
            <div>
              <dt className="text-[13px] font-medium text-muted">Admitted</dt>
              <dd className="mt-1 text-ink">{L.admitted}</dd>
            </div>
            <div>
              <dt className="text-[13px] font-medium text-muted">Languages</dt>
              <dd className="mt-1 text-ink">{L.languages}</dd>
            </div>
          </dl>
        )}
      </div>
      <div className={clsx(compact ? "" : "md:pt-1")}>
        <RequestCard request={person.request} fields={!compact} />
      </div>
    </div>
  );
}
