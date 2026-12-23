import type { ReactNode } from "react";
import { Shell } from "@/components/site/heading";
import type { PublishedProfile } from "@/server/directory";
import { AreaTags, lookingFor, Marks, PublicPhoto, stateName, whoLine } from "./person";

/** A published page: who they are on the left, the one thing to do about it on the right. */
export function ProfileView({ profile, notice, children }: { profile: PublishedProfile; notice?: ReactNode; children: ReactNode }) {
  const c = profile.content;
  const student = c.kind === "student";
  const facts: [string, string][] = [];
  if (profile.admissions.length > 0) facts.push(["Admitted", profile.admissions.map((a) => (a.year ? `${stateName(a.state)}, ${a.year}` : stateName(a.state))).join(". ")]);
  if (c.languages) facts.push(["Languages", c.languages.join(", ")]);
  if (c.skills) facts.push(["Skills", c.skills.join(", ")]);
  return (
    <Shell className="grid grid-cols-1 gap-4 pt-6 pb-20 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
      <article className="site-card rounded-[24px] p-6 sm:p-10">
        <header className="flex items-start gap-4 max-sm:flex-col sm:gap-6">
          <PublicPhoto content={c} className="size-20 text-[24px] sm:size-24 sm:text-[28px]" />
          <div className="min-w-0">
            <h1 className="text-[32px] leading-[1.05] font-medium tracking-[-0.04em] text-ink sm:text-[40px]">{c.name}</h1>
            <p className="mt-2 text-[16px] text-ink-2">{whoLine(c)}</p>
            <Marks entry={profile} className="mt-2.5" />
          </div>
        </header>
        {notice}
        {c.headline ? <p className="mt-8 max-w-[34ch] text-[22px] leading-[1.3] tracking-[-0.02em] text-pretty text-ink">{c.headline}</p> : null}
        {student ? <p className="mt-6 text-[15px] font-medium text-ink">{lookingFor(c)}</p> : null}
        {c.bio ? (
          <section aria-labelledby="about-title" className="mt-8">
            <h2 id="about-title" className="text-[13px] font-medium text-muted">
              About
            </h2>
            <p className="mt-2 max-w-[65ch] text-[16px] leading-[1.7] whitespace-pre-line text-ink-2">{c.bio}</p>
          </section>
        ) : null}
        {c.practiceAreas ? (
          <section aria-labelledby="areas-title" className="mt-8">
            <h2 id="areas-title" className="mb-2.5 text-[13px] font-medium text-muted">
              {student ? "Interested in" : "Practice areas"}
            </h2>
            <AreaTags areas={c.practiceAreas} label={student ? "Interests" : "Practice areas"} />
          </section>
        ) : null}
        {facts.length > 0 ? (
          <dl className="mt-9 grid gap-6 border-t border-line pt-7 text-[15px] sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] font-medium text-muted">{k}</dt>
                <dd className="mt-1 text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {student ? <p className="mt-8 text-[13px] text-muted">School and year are as {c.name} entered them. Spector doesn&rsquo;t check them.</p> : null}
      </article>
      <aside aria-label={student ? "Invite to interview" : "Contact"} className="flex flex-col gap-4 lg:sticky lg:top-20">
        {children}
      </aside>
    </Shell>
  );
}

export function ProfileSkeleton() {
  return (
    <Shell className="grid grid-cols-1 gap-4 pt-6 pb-20 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div aria-busy="true" className="site-card h-[560px] rounded-[24px]">
        <span className="sr-only">Loading</span>
      </div>
      <div className="site-card h-[420px] rounded-[24px]" />
    </Shell>
  );
}
