import { certifiedBy, placeLine, practiceLabel, studentLine, termLabel, type Certification, type Experience } from "@spector/core";
import { clsx } from "clsx";
import { Languages, Mail, MapPin, Phone } from "lucide-react";

/** What a profile card shows: a published copy, or the whole profile as colleagues see it. */
export interface ProfileCardData {
  kind?: "lawyer" | "student";
  name: string;
  title?: string | null;
  firm?: string | null;
  school?: string | null;
  schoolYear?: string | null;
  term?: string | null;
  skills?: readonly string[] | null;
  /** The photo's id (member_photos); initials stand in without one. */
  photo?: string | null;
  headline?: string | null;
  bio?: string | null;
  experience?: readonly Experience[] | null;
  certifications?: readonly Certification[] | null;
  practiceAreas?: readonly string[] | null;
  languages?: readonly string[] | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  email?: string | null;
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = (parts.length > 1 ? [parts[0]!, parts.at(-1)!] : parts).map((p) => [...p][0] ?? "");
  return letters.join("").toUpperCase() || "?";
}

/** Where the app shows a stored photo (app/api/profile/photos/[id]). */
export function photoSrc(id: string): string {
  return `/api/profile/photos/${id}`;
}

const AVATAR_TEXT = { 40: "text-sm", 48: "text-base", 72: "text-xl" } as const;

/** A person's photo, round, or their initials on blue when they have none. Decorative: their name is always beside it. */
export function PersonAvatar({ name, photo, size = 48 }: { name: string; photo?: string | null; size?: keyof typeof AVATAR_TEXT }) {
  const box = { width: size, height: size };
  if (photo)
    // eslint-disable-next-line @next/next/no-img-element -- a member-only photo behind the app's own route, already 512px
    return <img src={photoSrc(photo)} alt="" width={size} height={size} style={box} className="shrink-0 rounded-full bg-surface object-cover" />;
  return (
    <span aria-hidden style={box} className={clsx("flex shrink-0 items-center justify-center rounded-full bg-cta-soft font-medium text-cta-ink", AVATAR_TEXT[size])}>
      {initialsOf(name)}
    </span>
  );
}

/**
 * A person's profile as a card (S3): initials, name, title and firm, headline, place, practice areas, about,
 * languages and email, each only when there is one. `compact` is the people directory's tile: no about, no email.
 */
export function ProfileCard({ data, compact = false, className }: { data: ProfileCardData; compact?: boolean; className?: string }) {
  const place = [compact ? null : data.street, placeLine(data.city, data.state)].filter(Boolean).join(", ");
  const role = data.kind === "student" ? studentLine(data.school, data.schoolYear) : [data.title, data.firm].filter(Boolean).join(" · ");
  return (
    <article className={clsx("flex flex-col gap-4 rounded-xl border border-line bg-paper p-5 shadow-xs", className)}>
      <header className="flex items-start gap-3.5">
        <PersonAvatar name={data.name} photo={data.photo} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="truncate text-base font-medium text-ink">{data.name || "Your name"}</h3>
          {role ? <p className={clsx("text-sm text-muted", data.kind !== "student" && "truncate")}>{role}</p> : null}
        </div>
      </header>
      {data.headline ? <p className="font-serif text-[17px] leading-snug text-ink">{data.headline}</p> : null}
      {data.kind === "student" ? <p className="text-sm text-ink">{data.term ? `Available ${termLabel(data.term).toLowerCase()}` : "Looking for an internship or a first job"}</p> : null}
      {place ? (
        <p className="flex items-start gap-1.5 text-sm text-muted">
          <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
          {place}
        </p>
      ) : null}
      {data.practiceAreas && data.practiceAreas.length > 0 ? (
        <ul aria-label="Practice areas" className="flex flex-wrap gap-1.5">
          {data.practiceAreas.map((a) => (
            <li key={a} className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-ink">
              {practiceLabel(a)}
            </li>
          ))}
        </ul>
      ) : null}
      {data.skills && data.skills.length > 0 ? <p className="text-sm text-muted">{data.skills.join(", ")}</p> : null}
      {!compact && data.bio ? <p className="text-sm leading-relaxed whitespace-pre-line text-ink">{data.bio}</p> : null}
      {!compact && data.experience && data.experience.length > 0 ? (
        <ul aria-label="Experience" className="flex flex-col gap-2 border-t border-line pt-3 text-sm">
          {data.experience.map((e, i) => (
            <li key={i}>
              <p className="font-medium text-ink">{e.title}</p>
              {e.place || e.years ? <p className="text-muted">{[e.place, e.years].filter(Boolean).join(", ")}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!compact && data.certifications && data.certifications.some((c) => c.field.trim() && c.by.trim()) ? (
        <ul aria-label="Certifications" className="flex flex-col gap-2 border-t border-line pt-3 text-sm">
          {data.certifications
            .filter((c) => c.field.trim() && c.by.trim())
            .map((c, i) => (
              <li key={i}>
                <p className="font-medium text-ink">{c.field}</p>
                <p className="text-muted">{certifiedBy(c)}</p>
              </li>
            ))}
        </ul>
      ) : null}
      {!compact && ((data.languages && data.languages.length > 0) || data.phone || data.email) ? (
        <dl className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
          {data.languages && data.languages.length > 0 ? (
            <div className="flex items-center gap-1.5 text-muted">
              <dt>
                <Languages aria-hidden className="size-4 text-icon" />
                <span className="sr-only">Languages</span>
              </dt>
              <dd className="text-ink">{data.languages.join(", ")}</dd>
            </div>
          ) : null}
          {data.phone ? (
            <div className="flex items-center gap-1.5 text-muted">
              <dt>
                <Phone aria-hidden className="size-4 text-icon" />
                <span className="sr-only">Phone</span>
              </dt>
              <dd className="truncate text-ink">{data.phone}</dd>
            </div>
          ) : null}
          {data.email ? (
            <div className="flex items-center gap-1.5 text-muted">
              <dt>
                <Mail aria-hidden className="size-4 text-icon" />
                <span className="sr-only">Email</span>
              </dt>
              <dd className="truncate text-ink">{data.email}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
    </article>
  );
}
