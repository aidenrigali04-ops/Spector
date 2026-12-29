import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CountVisit } from "@/components/directory/count-visit";
import { ProfileSkeleton, ProfileView } from "@/components/directory/profile-view";
import { InviteForm } from "@/components/directory/request-forms";
import { SitePage } from "@/components/directory/site-page";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { siteButton } from "@/components/site/buttons";
import { Shell } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { NO_PAGE } from "@/components/site/site-pages";
import { internViewer, profileAt } from "@/server/directory";

type Props = PageProps<"/interns/[slug]">;

/** Never indexed: a student's page is for firms and the people they give the link to. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const p = await profileAt("student", (await params).slug);
  return p ? { title: { absolute: `${p.content.name}, law student | Spector` }, robots: { index: false, follow: false } } : NO_PAGE;
}

/** A law student's page (S4). Anyone with the link reads it; someone signed in at a firm can invite them to interview. */
export default function InternPage({ params }: Props) {
  return (
    <SitePage>
      <Shell className="pt-8">
        <Link href={SITE_LINKS.interns} className="text-[14px] font-medium text-ink-2 underline-offset-4 hover:text-ink hover:underline">
          All law students
        </Link>
      </Shell>
      <Suspense fallback={<ProfileSkeleton />}>
        <KeepsEarly>
          <Intern params={params} />
        </KeepsEarly>
      </Suspense>
    </SitePage>
  );
}

async function Intern({ params }: Pick<Props, "params">) {
  await connection();
  const p = await profileAt("student", (await params).slug);
  if (!p) notFound();
  const viewer = await internViewer();
  const first = p.content.name.split(" ")[0];
  return (
    <ProfileView profile={p}>
      <CountVisit slug={p.slug} />
      {!p.open ? (
        <Note title="Not looking right now">{first} isn&rsquo;t taking invitations at the moment.</Note>
      ) : viewer.kind === "firm" ? (
        <InviteForm slug={p.slug} name={p.content.name} firmName={viewer.firmName} />
      ) : viewer.kind === "visitor" ? (
        <Note title={`Invite ${first} to interview`}>
          Sign in with your firm&rsquo;s Spector account to send a message and offer times.
          <Link href={SITE_LINKS.signIn} className={siteButton("primary", "mt-5 w-full")}>
            Sign in
          </Link>
        </Note>
      ) : null}
      {p.content.email ? (
        <Note title="Email">
          <a href={`mailto:${p.content.email}`} className="font-medium break-all text-cta-ink underline-offset-4 hover:underline">
            {p.content.email}
          </a>
        </Note>
      ) : null}
    </ProfileView>
  );
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="site-card rounded-[20px] p-6">
      <h2 className="text-[17px] font-medium text-ink">{title}</h2>
      <div className="mt-1 text-[14.5px] leading-6 text-ink-2">{children}</div>
    </section>
  );
}
