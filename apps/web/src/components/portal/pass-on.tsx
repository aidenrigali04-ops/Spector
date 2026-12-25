"use client";

import { yearDate } from "@spector/core";
import { lastOpen } from "@spector/core/portal";
import { Copy, Mail } from "lucide-react";
import { useRef, useState } from "react";
import type { AskLink } from "@/server/portal/asks";
import { Button, Dialog, DialogClose, Input } from "../ui";
import { firstName } from "./names";

/*
 * A link for a client, for whoever made it to pass on: Spector sends nothing. They copy it, or open a message with it in
 * their own mail app.
 */

export function PassOnDialog({
  to,
  path,
  works,
  subject,
  message,
  onClose,
  onCloseAutoFocus,
}: {
  to: { name: string; email: string };
  path: string;
  /** What it does, for whom and until when, said to the person passing it on. */
  works: string;
  subject: string;
  /** What the message in their mail app says before the link. */
  message: string;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const url = `${window.location.origin}${path}`;
  const first = firstName(to.name);
  const body = [`Hello${first ? ` ${first}` : ""},`, message, url].join("\n\n");
  const mail = `mailto:${encodeURIComponent(to.email).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={`Pass this link on to ${to.name}`}
      description={`Spector doesn't send it. Pass it on yourself: ${works}`}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        copy.current?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      // Clicked outside by mistake, the link would be gone.
      onPointerDownOutside={(e) => e.preventDefault()}
      footer={
        <DialogClose asChild>
          <Button>Done</Button>
        </DialogClose>
      }
    >
      <div className="flex flex-col gap-3">
        <Input ref={field} readOnly aria-label="Their link" value={url} onFocus={(e) => e.currentTarget.select()} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            ref={copy}
            variant="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied("yes");
              } catch {
                setCopied("no");
                field.current?.focus();
              }
            }}
          >
            <Copy aria-hidden />
            Copy link
          </Button>
          <Button asChild>
            <a href={mail}>
              <Mail aria-hidden />
              Open in my mail app
            </a>
          </Button>
          <p role="status" className="text-sm text-muted">
            {copied === "yes" ? "Copied." : copied === "no" ? "Couldn't copy it. It's selected above: copy it from there." : null}
          </p>
        </div>
      </div>
    </Dialog>
  );
}

/** The way to something they've been asked for. The message names neither it nor its matter: others may read their mail. */
export function RequestLinkDialog({ link, timeZone, ...on }: { link: AskLink; timeZone: string; onClose: () => void; onCloseAutoFocus?: (event: Event) => void }) {
  const day = (at: string | Date) => yearDate(new Date(at), new Date(), timeZone);
  const once = link.signsInUntil ? day(link.signsInUntil) : null;
  return (
    <PassOnDialog
      to={link}
      path={link.path}
      works={
        once
          ? `whoever uses it sees there what you can open, starting with what you asked for. It works once, until ${once}, and only for ${link.email}. You can't see it again here, but you can get a new one.`
          : `it opens what you asked for once ${link.name} has signed in, and nothing for anyone else.`
      }
      subject="Something we need from you"
      message={[
        `We need something from you by ${day(lastOpen(link.openUntil))}.`,
        once
          ? `This link opens it in ${link.firm}'s client portal. It asks for this email address and a password, and it works once, until ${once}:`
          : `This link opens it in ${link.firm}'s client portal, where you sign in with this email address:`,
      ].join(" ")}
      {...on}
    />
  );
}
