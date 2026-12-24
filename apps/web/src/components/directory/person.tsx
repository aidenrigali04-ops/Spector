import { FEE_MODELS, MEETS, placeLine, practiceLabel, studentLine, termLabel, US_STATES } from "@spector/core";
import { clsx } from "clsx";
import { BadgeCheck, MapPin } from "lucide-react";
import { initialsOf } from "@/components/profile/profile-card";
import type { DirectoryEntry } from "@/server/directory";

/* A published profile's pieces, shared by the lists and the pages. */

/** Where a published page's photo is served to anyone. */
export const publicPhotoSrc = (id: string) => `/api/directory/photos/${id}`;

/** The photo, or initials. Decorative: the name is always beside it. */
export function PublicPhoto({ content, className }: { content: DirectoryEntry["content"]; className?: string }) {
  if (content.photo)
    // eslint-disable-next-line @next/next/no-img-element -- a small stored photo behind our own route, already cropped
    return <img src={publicPhotoSrc(content.photo)} alt="" width={96} height={96} className={clsx("shrink-0 rounded-full bg-[#dbe5ff] object-cover", className)} />;
  return (
    <span aria-hidden="true" className={clsx("grid shrink-0 place-items-center rounded-full bg-[#dbe5ff] font-semibold text-cta-ink", className)}>
      {initialsOf(content.name)}
    </span>
  );
}

export const stateName = (code: string) => US_STATES.find((s) => s.code === code)?.name ?? code;

/** "New York", "New York and New Jersey", "New York, New Jersey and Ohio". */
export function stateList(codes: string[]): string {
  const names = codes.map(stateName);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

const sentence = (labels: string[]) => (labels.length === 0 ? null : [labels[0], ...labels.slice(1).map((l) => l.toLowerCase())].join(", "));
/** "Flat fee, hourly", "In person, video"; null when the lawyer hasn't said. */
export const feeList = (ids?: readonly string[]) => sentence(FEE_MODELS.filter((f) => ids?.includes(f.id)).map((f) => f.label));
export const meetList = (ids?: readonly string[]) => sentence(MEETS.filter((m) => ids?.includes(m.id)).map((m) => m.label));
export const placeOf = (c: DirectoryEntry["content"]) => placeLine(c.city, c.state);

/** The line under the name: a title and firm, or a year and school. */
export function whoLine(c: DirectoryEntry["content"]): string {
  if (c.kind === "student") return studentLine(c.school, c.schoolYear);
  return [c.title, c.firm].filter(Boolean).join(" at ");
}

export const lookingFor = (c: DirectoryEntry["content"]) => (c.term ? `Available ${termLabel(c.term).toLowerCase()}` : "Looking for an internship or a first job");

/** Place, and for a lawyer the checked admission. */
export function Marks({ entry, className }: { entry: DirectoryEntry; className?: string }) {
  const place = placeLine(entry.content.city, entry.content.state);
  if (!place && entry.admissions.length === 0) return null;
  return (
    <p className={clsx("flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]", className)}>
      {place ? (
        <span className="flex items-center gap-1 text-muted">
          <MapPin className="size-3.5" aria-hidden="true" /> {place}
        </span>
      ) : null}
      {entry.admissions.length > 0 ? (
        <span className="flex items-center gap-1 font-medium text-cta-ink">
          <BadgeCheck className="size-4 shrink-0" aria-hidden="true" /> Bar admission verified in {stateList(entry.admissions.map((a) => a.state))}
        </span>
      ) : null}
    </p>
  );
}

export function AreaTags({ areas, label, className }: { areas: readonly string[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={clsx("flex flex-wrap gap-1.5", className)}>
      {areas.map((a) => (
        <li key={a} className="rounded-md bg-surface px-2.5 py-1 text-[13px] text-ink-2">
          {practiceLabel(a)}
        </li>
      ))}
    </ul>
  );
}
