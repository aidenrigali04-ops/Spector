"use client";

import { yearDate } from "@spector/core";
import type { InquiryKind } from "@spector/core/intake";
import { Copy, Mail, Send } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { makeFormLink } from "@/app/(paper)/(app)/clients/intake-actions";
import type { ClientIntake, FormLinkResult } from "@/server/intake-links";
import { mailLink } from "../portal/mail-link";
import { firstName } from "../portal/names";
import { useShell } from "../shell/shell-context";
import { Button } from "../ui";
import { useViewerOrNull } from "../viewer";
import { summaryStore } from "./summary-store";

/*
 * The firm's intake form, sent to a client from Create client or from their page (Phase 3). Spector sends nothing: it makes
 * a link and copies it, and the lawyer pastes it wherever they already talk to the client. Until it's answered, the
 * client's page says it's waiting. The link is shown only in the tab that made it, since the firm keeps its hash alone;
 * anywhere else, another can be made, and the ones already passed on keep working.
 */

type Client = { id: string; name: string; kind: InquiryKind; email: string | null };

const intakes = summaryStore<ClientIntake>((id) => `/api/crm/clients/${encodeURIComponent(id)}/intake`);
/** The links made in this tab, by client. Signing out reloads the page, which clears them. */
const made = new Map<string, { url: string; copied: boolean }>();

async function copy(url: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false;
  }
}

/** Makes a link for a client and copies it; `copied` is false where the browser wouldn't let it. */
export async function sendForm(clientId: string): Promise<{ ok: true; copied: boolean } | { ok: false; message: string }> {
  const r = await makeFormLink(clientId).catch((): FormLinkResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }));
  if (!r.ok) return r;
  const url = `${window.location.origin}${r.link.path}`;
  const copied = await copy(url);
  made.set(clientId, { url, copied });
  intakes.reread(clientId);
  return { ok: true, copied };
}

/** How the client is spoken of: a person by their first name. */
const called = (c: Client) => (c.kind === "person" ? firstName(c.name) : c.name);

function useSend(client: Client) {
  const { notify } = useShell();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await sendForm(client.id);
    setBusy(false);
    if (!r.ok) notify(r.message, { tone: "danger" });
    else if (r.copied) notify("Form link copied");
  };
  return { busy, send };
}

/** Send form, where the form can be sent and isn't out already. */
export function SendFormButton({ client, nonce }: { client: Client; nonce: number }) {
  const found = intakes.useSummary(client.id, nonce);
  const { busy, send } = useSend(client);
  if (found?.state !== "found" || !found.summary.open || !found.summary.canSend || found.summary.waiting) return null;
  return (
    <Button size="sm" loading={busy} onClick={() => void send()}>
      <Send aria-hidden />
      Send form
    </Button>
  );
}

/** A form that's out: whose answers it waits for, and the link again. Nothing when none is. */
export function FormWaiting({ client, nonce, timeZone, readOnly = false, className }: { client: Client; nonce: number; timeZone: string; readOnly?: boolean; className?: string }) {
  const found = intakes.useSummary(client.id, nonce);
  const viewer = useViewerOrNull();
  const { notify } = useShell();
  const { busy, send } = useSend(client);
  const heading = useId();
  const waiting = found?.state === "found" ? found.summary.waiting : null;
  if (found?.state !== "found" || !waiting) return null;

  const who = called(client);
  const day = (at: string) => yearDate(new Date(at), new Date(), timeZone);
  const until = day(waiting.until);
  const link = made.get(client.id);
  const firm = viewer?.firm.name ?? "us";
  const again = async () => {
    if (!link) return;
    if (await copy(link.url)) {
      made.set(client.id, { ...link, copied: true });
      notify("Form link copied");
    } else notify("Couldn't copy the link. Use Open in my mail app instead.", { tone: "danger" });
  };
  return (
    <section aria-labelledby={heading} className={`rounded-lg bg-cta-soft px-4 py-3.5 ${className ?? ""}`}>
      <h3 id={heading} className="text-sm font-semibold text-ink">
        Waiting for {who}&apos;s answers
      </h3>
      <p className="mt-0.5 text-sm text-pretty text-ink-2">
        {link
          ? `${link.copied ? "The form link is copied. Paste it" : "Copy the form link and paste it"} in a text or an email to ${who}. It works until ${until}.`
          : `${waiting.by ?? "Someone who has left the firm"} made a link to the intake form on ${day(waiting.at)}. It works until ${until}.`}
      </p>
      {readOnly ? null : link ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void again()}>
            <Copy aria-hidden />
            {link.copied ? "Copy link again" : "Copy link"}
          </Button>
          <Button size="sm" asChild>
            <a
              href={mailLink({
                to: client,
                subject: `A few questions from ${firm}`,
                message: `Please answer a few questions for ${firm} before we talk. They take a few minutes, and the link works until ${until}:`,
                url: link.url,
              })}
            >
              <Mail aria-hidden />
              Open in my mail app
            </a>
          </Button>
        </div>
      ) : found.summary.canSend && found.summary.open ? (
        <Button size="sm" className="mt-3" loading={busy} onClick={() => void send()}>
          <Copy aria-hidden />
          Copy a new link
        </Button>
      ) : null}
    </section>
  );
}

/** Where the form can't be sent yet: how to open it, for whoever can. */
export function FormNotOpen({ canPublish }: { canPublish: boolean }) {
  return (
    <p className="text-sm text-muted">
      {canPublish ? (
        <>
          To send your intake form from here, publish your firm&apos;s brand first.{" "}
          <Link href="/settings/brand" className="rounded-sm text-cta-ink hover:underline hover:underline-offset-2">
            Go to Brand
          </Link>
        </>
      ) : (
        "You can send the intake form from here once an owner or admin publishes the firm's brand."
      )}
    </p>
  );
}
