"use client";

import Link from "next/link";
import type { PortalPerson } from "@/server/portal/people";
import { listed } from "./names";
import { usePortalPeople } from "./readers";

/*
 * Who'd see an update sent through the portal, said where one is written: marked sent there, it's on their screen, and
 * with nobody signed in it reaches no one.
 */

export function PortalAudience({ clientId, matterId }: { clientId: string; matterId: string | null }) {
  const loaded = usePortalPeople(clientId, matterId);
  if (loaded === null) return <span aria-hidden>…</span>;
  if (loaded === "failed") return <>Couldn&apos;t check who would see it there. The client&apos;s record says who has the portal.</>;
  // Someone who has joined the firm since signs in to Spector, not there.
  const names = (which: (p: PortalPerson) => boolean) => loaded.people.filter((p) => !p.member && which(p)).map((p) => p.name);
  const see = names((p) => p.sees);
  const waiting = names((p) => !p.joined);
  const cut = names((p) => p.joined && !p.sees);
  return (
    <>
      {see.length ? `${listed(see)} ${see.length === 1 ? "sees" : "see"} it there once it's sent.` : "Nobody would see it there yet."}
      {waiting.length ? ` ${listed(waiting)} ${waiting.length === 1 ? "hasn't" : "haven't"} signed in.` : null}
      {cut.length ? ` ${listed(cut)} won't until they use a new link, made by someone who can open this ${matterId ? "matter" : "client"}.` : null}
      {see.length ? null : (
        <>
          {" "}
          <Link href={`/clients/${clientId}`} className="rounded-sm text-cta-ink underline underline-offset-2">
            Client portal, on their record
          </Link>
        </>
      )}
    </>
  );
}
