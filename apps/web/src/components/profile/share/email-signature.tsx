"use client";

import { DEFAULT_BRAND_COLOR, readableShade } from "@spector/core";
import { useState } from "react";
import { Card, CardBody, CardDescription, CardHeader, CardTitle, Segmented, Switch } from "@/components/ui";
import type { OwnShare } from "@/server/share";
import type { CardText } from "./card";
import { CopyButton } from "./copy-button";
import { signatureHtml, signatureWords, type SignatureParts } from "./signature";

/** Where each mail program keeps signatures, from its maker's own help pages (read 2026-12-23). */
const PROGRAMS = {
  gmail: { label: "Gmail", steps: ["Open Settings, then See all settings.", "Under Signature, press Create new and give it a name.", "Paste into the box on the right, then press Save Changes at the bottom."] },
  outlook: { label: "Outlook", steps: ["Open Settings, then Accounts, then Signatures.", "Press Add signature and give it a name.", "Paste into the box, choose when to use it, and press Save."] },
  apple: { label: "Apple Mail", steps: ["Open Mail, then Settings, then Signatures.", "Choose your account and add a signature.", "Turn off Always match my default message font, then paste."] },
} as const;
type Program = keyof typeof PROGRAMS;

/** Keeps a frame as tall as what's in it. It may have loaded before the page could listen, so it's measured at once too. */
function fit(frame: HTMLIFrameElement) {
  const measure = () => {
    const tall = frame.contentDocument?.body?.offsetHeight;
    if (tall) frame.style.height = `${tall + 2}px`;
  };
  const sized = new ResizeObserver(measure);
  sized.observe(frame);
  frame.addEventListener("load", measure);
  return () => {
    sized.disconnect();
    frame.removeEventListener("load", measure);
  };
}

/** The bottom of every email, with a link to the page. */
export function EmailSignature({ share, text, withPhoto, onPhoto }: { share: OwnShare; text: CardText; withPhoto: boolean; onPhoto: (on: boolean) => void }) {
  const [program, setProgram] = useState<Program>("gmail");
  const parts: SignatureParts = {
    page: `${share.url}?from=signature`,
    photo: share.photo && withPhoto ? new URL(`/api/directory/people/${share.slug}/photo`, share.url).toString() : null,
    ask: share.open && !share.student ? "Ask me for a consultation" : "See my profile",
    color: readableShade(share.color ?? DEFAULT_BRAND_COLOR),
  };
  const html = signatureHtml(text, parts);
  const copy = () =>
    navigator.clipboard.write([
      new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([signatureWords(text, parts)], { type: "text/plain" }) }),
    ]);
  // What's shown is what's copied. Here the photo comes from this address, wherever this is running.
  const shown = html.replace(new URL("/api/", share.url).toString(), "/api/");
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Email signature</CardTitle>
        <CardDescription>Every email you send can lead to your page.</CardDescription>
      </CardHeader>
      <CardBody>
        <div className="grid gap-7 @2xl:grid-cols-2">
          <div className="flex min-w-0 flex-col items-start gap-4">
            <iframe
              title="Your signature, as it looks in an email"
              // Nothing in it can run. Same origin only so its height can be read.
              sandbox="allow-same-origin"
              srcDoc={`<!doctype html><meta name="color-scheme" content="light"><style>body{margin:0;padding:18px 20px;background:#fff}</style>${shown}`}
              ref={fit}
              tabIndex={-1}
              className="h-31 w-full rounded-md border border-line bg-white"
            />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <CopyButton copy={copy} done="Signature copied" failed="Your browser didn’t let us copy. Try Chrome, Edge, Safari or Firefox.">
                Copy signature
              </CopyButton>
              {share.photo ? (
                <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
                  <Switch checked={withPhoto} onCheckedChange={onPhoto} />
                  Include my photo
                </label>
              ) : null}
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium text-ink">Where to paste it</p>
            <Segmented aria-label="Your mail program" value={program} onValueChange={setProgram} options={(Object.keys(PROGRAMS) as Program[]).map((value) => ({ value, label: PROGRAMS[value].label }))} />
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-ink-2 marker:text-muted">
              {PROGRAMS[program].steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
