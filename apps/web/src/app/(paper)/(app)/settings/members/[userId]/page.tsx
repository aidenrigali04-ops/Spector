import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProfileCard } from "@/components/profile/profile-card";
import { Button, Skeleton } from "@/components/ui";
import { colleagueProfile } from "@/server/member-profiles";

export const metadata: Metadata = { title: "Team" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A colleague's whole profile, as everyone at the firm sees it (S3). */
export default function ColleaguePage({ params }: PageProps<"/settings/members/[userId]">) {
  return (
    <>
      <Link href="/settings/members" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ChevronLeft aria-hidden className="size-4" />
        Team
      </Link>
      <Suspense fallback={<Skeleton className="h-80 w-full max-w-[560px] rounded-xl" />}>
        <Colleague params={params} />
      </Suspense>
    </>
  );
}

async function Colleague({ params }: Pick<PageProps<"/settings/members/[userId]">, "params">) {
  const { userId } = await params;
  const found = UUID.test(userId) ? await colleagueProfile(userId) : null;
  if (!found) notFound();
  const { colleague: c, firmName } = found;
  const empty = !c.headline && !c.bio && c.practiceAreas.length === 0;
  return (
    <div className="flex max-w-[560px] flex-col gap-4">
      <h1 className="sr-only">{c.name || "Colleague"}</h1>
      <ProfileCard
        data={{
          name: c.name,
          title: c.title ?? c.roleLabel,
          firm: firmName,
          photo: c.photo,
          headline: c.headline,
          bio: c.bio,
          practiceAreas: c.practiceAreas,
          languages: c.languages,
          city: c.city,
          state: c.state,
          email: c.email,
        }}
      />
      {empty ? <p className="text-sm text-muted">{c.you ? "Your profile is empty so far." : "They haven't filled in a profile yet."}</p> : null}
      {c.you ? (
        <div>
          <Button asChild variant="primary">
            <Link href="/settings/profile">Edit your profile</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
