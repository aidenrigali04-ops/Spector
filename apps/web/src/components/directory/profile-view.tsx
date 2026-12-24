import { certificationLines, certificationStanding, certifiedBy, closingLines, consultLine, feeMeans, FEE_MODELS, PAST_RESULTS, placeLine } from "@spector/core";
import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "@/components/site/buttons";
import { Shell } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { barLookup } from "@/lib/bar-lookup";
import { telHref } from "@/lib/reach";
import type { PublishedProfile } from "@/server/directory";
import { AreaTags, lookingFor, Marks, meetList, PublicPhoto, stateName, whoLine } from "./person";

/** A published page: who they are on the left, the one thing to do about it on the right. */
export function ProfileView({ profile, notice, children }: { profile: PublishedProfile; notice?: ReactNode; children: ReactNode }) {
  const c = profile.content;
  const fees = FEE_MODELS.filter((f) => c.feeModels?.includes(f.id));
  const student = c.kind === "student";
  const facts: [string, string][] = [];
  const consult = consultLine(c.consultFee, c.consultMinutes);
  if (consult) facts.push(["First consultation", consult]);
  const meets = meetList(c.meets);
  if (meets) facts.push(["Meets", meets]);
  if (c.languages) facts.push(["Speaks", c.languages.join(", ")]);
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
            {profile.firmSlug && c.firm ? (
              <p className="mt-2.5 text-[14.5px]">
                <Link href={`/firms/${profile.firmSlug}`} className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
                  Everyone at {c.firm}
                </Link>
              </p>
            ) : null}
          </div>
        </header>
        {notice}
        {facts.length > 0 ? (
          <dl className="mt-8 grid gap-x-6 gap-y-4 border-y border-line-strong py-5 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="max-sm:flex max-sm:justify-between max-sm:gap-6">
                <dt className="text-[13.5px] text-muted">{k}</dt>
                <dd className="mt-0.5 text-[16px] leading-6 font-medium text-ink max-sm:mt-0 max-sm:text-right">{v}</dd>
              </div>
            ))}
          </dl>
        ) : null}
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
        {c.experience && c.experience.length > 0 ? (
          <section aria-labelledby="experience-title" className="mt-9 border-t border-line pt-7">
            <h2 id="experience-title" className="text-[13px] font-medium text-muted">
              Experience
            </h2>
            <ul className="mt-3 flex flex-col gap-6">
              {c.experience.map((e, i) => (
                <li key={i} className="grid gap-x-6 gap-y-1 sm:grid-cols-[8.5rem_minmax(0,1fr)]">
                  <p className="text-[14.5px] leading-6 text-muted">{e.years}</p>
                  <div>
                    <h3 className="text-[16.5px] leading-6 font-medium text-ink">{e.title}</h3>
                    {e.place ? <p className="text-[15px] leading-6 text-ink-2">{e.place}</p> : null}
                    {e.detail ? <p className="mt-1.5 max-w-[60ch] text-[15.5px] leading-[1.65] text-ink-2">{e.detail}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
            {student ? null : <p className="mt-5 max-w-[70ch] text-[13px] leading-5 text-muted">{PAST_RESULTS}</p>}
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
        {fees.length > 0 ? (
          <section aria-labelledby="fees-title" className="mt-8">
            <h2 id="fees-title" className="text-[13px] font-medium text-muted">
              How they charge
            </h2>
            <dl className="mt-1.5">
              {fees.map((f) => (
                <div key={f.id} className="flex gap-x-4 py-1 text-[16px] leading-6 max-sm:flex-col">
                  <dt className="w-32 shrink-0 font-medium text-ink">{f.label}</dt>
                  <dd className="text-ink-2">{feeMeans(f.id, c, profile.answersTo)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {profile.admissions.length > 0 ? (
          <section aria-labelledby="bar-title" className="mt-9 border-t border-line pt-7">
            <div className="flex items-baseline justify-between gap-6">
              <h2 id="bar-title" className="text-[13px] font-medium text-muted">
                Bar admission
              </h2>
              <Link href={SITE_LINKS.howWeCheck} className="text-[13px] font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
                How we check
              </Link>
            </div>
            <ul className="mt-2 flex flex-col gap-3">
              {profile.admissions.map((a) => {
                const lookup = barLookup(a.state);
                return (
                  <li key={a.state} className="flex items-start gap-2.5">
                    <BadgeCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-cta" />
                    <div className="text-[16px] leading-6">
                      <p className="font-medium text-ink">
                        {stateName(a.state)}
                        {a.year ? `, admitted ${a.year}` : ""}
                      </p>
                      <p className="text-[14.5px] text-ink-2">
                        {a.checked ? `We checked this against the state's records on ${new Date(a.checked).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "UTC" })}. ` : "We checked this against the state's records. "}
                        {lookup.official ? (
                          <a href={lookup.href} target="_blank" rel="noreferrer" className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
                            {lookup.as === "ask" ? "Ask the bar yourself" : "Look it up yourself"}
                            <span className="sr-only"> in {stateName(a.state)}, in a new tab</span>
                          </a>
                        ) : null}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        {c.certifications ? (
          <section aria-labelledby="certified-title" className="mt-9 border-t border-line pt-7">
            <h2 id="certified-title" className="text-[13px] font-medium text-muted">
              Certifications
            </h2>
            <ul className="mt-2 flex flex-col gap-4">
              {c.certifications.map((x, i) => (
                <li key={i} className="text-[16px] leading-6">
                  <p className="font-medium text-ink">
                    {x.field}
                    {x.year ? `, since ${x.year}` : ""}
                  </p>
                  <p className="text-ink-2">{certifiedBy(x)}</p>
                  <p className="mt-1 max-w-[70ch] text-[13px] leading-5 text-muted">{certificationStanding(x)}</p>
                </li>
              ))}
            </ul>
            {[...certificationLines(c.certifications, profile.answersTo), `As ${c.name} entered ${c.certifications.length > 1 ? "them" : "it"}. Spector doesn’t check certifications.`].map((line) => (
              <p key={line} className="mt-3 max-w-[70ch] text-[13px] leading-5 text-muted">
                {line}
              </p>
            ))}
          </section>
        ) : null}
        {student ? <p className="mt-8 text-[13px] text-muted">School and year are as {c.name} entered them. Spector doesn&rsquo;t check them.</p> : null}
        {student ? null : <Responsible profile={profile} />}
        {profile.open && !student ? (
          <div data-bottom-bar className="sticky bottom-0 z-10 -mx-6 mt-8 -mb-6 flex gap-2 rounded-b-[inherit] border-t border-line bg-white px-6 py-4 sm:-mx-10 sm:-mb-10 sm:px-10 lg:hidden">
            {c.phone ? (
              <a href={telHref(c.phone)} className={siteButton("secondary", "shrink-0")}>
                Call
              </a>
            ) : null}
            <a href="#consult-title" className={siteButton("primary", "flex min-w-0 flex-1")}>
              Request a consultation
            </a>
          </div>
        ) : null}
      </article>
      <aside aria-label={student ? "Invite to interview" : "Contact"} className="flex flex-col gap-4 lg:sticky lg:top-20">
        {children}
      </aside>
    </Shell>
  );
}

/** The foot of a lawyer's page (S7): who answers for it, how to reach them, and the sentences their states ask for. */
function Responsible({ profile }: { profile: PublishedProfile }) {
  const c = profile.content;
  const office = [c.firm, c.street, placeLine(c.city, c.state), c.phone].filter(Boolean).join(", ");
  return (
    <footer className="mt-9 flex flex-col gap-2 border-t border-line pt-6 text-[13px] leading-5 text-muted *:max-w-[70ch]">
      <p>
        {c.name} is responsible for what this page says.{office ? ` ${office}.` : ""}
      </p>
      {closingLines(c, profile.answersTo).map((line) => (
        <p key={line}>{line}</p>
      ))}
    </footer>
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
