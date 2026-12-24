"use client";

import Link from "next/link";
import { Button, Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { stateList } from "@/components/directory/person";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { OwnShare } from "@/server/share";
import { BusinessCard } from "./business-card";
import type { CardField, CardText } from "./card";
import { CopyButton } from "./copy-button";
import { EmailSignature } from "./email-signature";
import { VisitsChart } from "./visits-chart";
import { visitsWords } from "./visits";

/** What a person changed for their card and signature. Kept in their browser: the page itself doesn't change. */
export interface Kept {
  text: Partial<CardText>;
  back: "brand" | "black" | "white";
  logo: boolean;
  photo: boolean;
}

function read(stored: string, text: CardText): Kept {
  const kept: Kept = { text: {}, back: "brand", logo: true, photo: true };
  try {
    const s = JSON.parse(stored || "{}") as Partial<Record<keyof Kept, unknown>>;
    if (s.back === "black" || s.back === "white") kept.back = s.back;
    if (s.logo === false) kept.logo = false;
    if (s.photo === false) kept.photo = false;
    for (const field of Object.keys(text) as CardField[]) {
      const value = (s.text as Partial<Record<CardField, unknown>> | undefined)?.[field];
      if (typeof value === "string") kept.text[field] = value;
    }
  } catch {
    // Not ours, or half written: as if nothing was changed.
  }
  return kept;
}

/** Everything that sends people to someone's page, and how often they open it (S25). */
export function ShareView({ share }: { share: OwnShare }) {
  const [stored, store] = usePersistentState(`spector.share.${share.slug}`, "");
  const kept = read(stored, share.text);
  const text = { ...share.text, ...kept.text };
  const keep = (next: Partial<Kept>) => store(JSON.stringify({ ...kept, ...next }));
  const write = (field: CardField, value: string) => {
    const changed = { ...kept.text, [field]: value };
    // Typed back to what the page says: from here on it follows the page again.
    if (value === share.text[field]) delete changed[field];
    keep({ text: changed });
  };
  const words = visitsWords(share.visits);
  return (
    // The parts go by the room they have, not the window: beside the sidebar that can be far less.
    <div className="@container flex flex-col gap-5">
      <Card>
        <CardHeader>
          <CardTitle as="h2">Your link</CardTitle>
          {share.byLink ? (
            <CardDescription>
              Only people with this link can find your page.{" "}
              <Link href="/settings/profile" className="text-cta-ink underline-offset-4 hover:underline">
                Change who can find it
              </Link>
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardBody>
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 basis-64 truncate rounded-md border border-line-strong bg-paper px-2.5 py-1 text-ink select-all">{share.url.replace(/^https?:\/\//, "")}</span>
            <CopyButton variant="primary" copy={() => navigator.clipboard.writeText(share.url)} done="Link copied" failed="Select the link and copy it instead.">
              Copy link
            </CopyButton>
            <Button asChild>
              <a href={share.path} target="_blank" rel="noopener">
                Open my page
              </a>
            </Button>
          </div>
          <div className="mt-6">
            <p className="text-lg leading-7 font-medium text-ink">{words.lead}</p>
            {words.rest ? <p className="mt-0.5 text-ink-2">{words.rest}</p> : null}
            {share.visits.opened > 0 ? <VisitsChart days={share.visits.days} /> : null}
          </div>
        </CardBody>
      </Card>

      <BusinessCard share={share} text={text} kept={kept} onText={write} onKeep={keep} onReset={() => store("")} />
      <EmailSignature share={share} text={text} withPhoto={kept.photo} onPhoto={(photo) => keep({ photo })} />
      {share.student ? null : <Badge share={share} />}
    </div>
  );
}

/** The checked admission, for a lawyer's own website. */
function Badge({ share }: { share: OwnShare }) {
  const checked = share.admitted.length > 0;
  const code = `<a href="${share.url}?from=website"><img src="${share.url}/badge" height="52" alt="Bar admission verified by Spector"></a>`;
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Badge for your website</CardTitle>
        <CardDescription>
          {checked ? (
            "It says where you’re admitted, opens your page, and stays up to date by itself."
          ) : (
            <>
              Once we’ve checked your bar admission, you get a badge that says so.{" "}
              <Link href="/settings/profile" className="text-cta-ink underline-offset-4 hover:underline">
                Add your admission
              </Link>
            </>
          )}
        </CardDescription>
      </CardHeader>
      {checked ? (
        <CardBody>
          <div className="flex flex-col gap-4 @2xl:flex-row @2xl:items-center @2xl:gap-6">
            <div className="grid shrink-0 place-items-center rounded-md bg-surface px-6 py-7">
              {/* eslint-disable-next-line @next/next/no-img-element -- the very picture their website will show, from its own address */}
              <img src={`${share.path}/badge`} height={52} alt={`Bar admission verified in ${stateList(share.admitted)}, by Spector`} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
              <p className="text-ink-2">Give this to whoever looks after your website, or paste it where the badge should go.</p>
              <code className="block w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs leading-5 [overflow-wrap:anywhere] text-ink-2 select-all">{code}</code>
              <CopyButton copy={() => navigator.clipboard.writeText(code)} done="Code copied" failed="Select the code and copy it instead.">
                Copy code
              </CopyButton>
            </div>
          </div>
        </CardBody>
      ) : (
        <div className="pb-5" />
      )}
    </Card>
  );
}
