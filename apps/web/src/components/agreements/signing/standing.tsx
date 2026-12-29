"use client";

import { stampText } from "@spector/core/agreements";
import { clsx } from "clsx";
import { Check, ChevronLeft, Clock, Printer, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type { SigningRetainer } from "@/lib/agreement-retainers";
import type { SigningView } from "@/server/agreements/signing";
import { Button } from "../../ui";
import { firstName, PANEL_BUTTON, RetainerNote } from "./signing-panel";

/*
 * The panel when there's nothing (more) for this recipient to do: where the agreement stands, why, and who to ask.
 * Nobody is left at a dead end without a name.
 */

interface Standing {
  tone: "ok" | "info" | "warn";
  title: string;
  said: string;
}

/** Where the agreement stands for the person holding the link; null when it's theirs to sign or approve. */
export function standingOf(view: SigningView, inSpector: boolean): Standing | null {
  const { agreement: a, firm, me, host } = view;
  const tz = firm.timezone;
  const sender = view.sender ?? firm.name;
  // The firm's own aren't sent to ask each other (or themselves): the way on is in Spector.
  const again = "Revert it to a draft on its page";
  const parties = view.recipients.filter((r) => r.role === "signer" || r.role === "approver");
  const isDone = (status: string) => status === "signed" || status === "approved";

  if (a.status === "completed") {
    const when = a.completed_at ? `Completed ${stampText(a.completed_at, tz)}. ` : "";
    const copy = host
      ? `${firm.name} keeps the signed copy. Ask ${firstName(host.name)} for yours before you go.`
      : inSpector
        ? "The signed copy and its certificate are on the agreement's page."
        : `${firm.name} keeps the signed copy. Print it or save it as a PDF to keep your own.`;
    return { tone: "ok", title: "Everyone has signed", said: when + copy };
  }
  if (a.status === "declined") {
    const who = view.recipients.find((r) => r.status === "declined");
    const by = who ? `${who.name} declined it.` : "It was declined.";
    if (who?.id === me.id)
      return {
        tone: "warn",
        title: "You declined this agreement",
        said: `${firm.name} can see that you did, and why. ${inSpector ? `${again} if it should go out again.` : `If you change your mind, ask ${sender} to send it again.`}`,
      };
    return {
      tone: "warn",
      title: "This agreement was declined",
      said: inSpector ? `${by} Why is on its page. ${again} to change it and send it again.` : `${by} There's nothing to sign. Ask ${sender} what happens next.`,
    };
  }
  if (a.status === "expired")
    return {
      tone: "warn",
      title: "This agreement has expired",
      said: `It was open until ${a.expires_at ? stampText(a.expires_at, tz) : "its end date"}. ${inSpector ? `${again} to send it again.` : `Ask ${sender} to send it again.`}`,
    };
  if (a.status === "voided")
    return {
      tone: "warn",
      title: "This agreement was withdrawn",
      said: `${firm.name} withdrew it. There's nothing to sign.${inSpector ? "" : ` If you have a question, ask ${sender}.`}`,
    };
  if (isDone(me.status)) {
    const done = parties.filter((r) => isDone(r.status)).length;
    const copy = inSpector
      ? "The signed copy is on the agreement's page once everyone has signed."
      : `${sender} will send you the finished copy once everyone has signed.`;
    return {
      tone: "ok",
      title: me.status === "approved" ? "You approved this agreement" : "You signed this agreement",
      said: parties.length > 1 ? `${done} of ${parties.length} done. ${copy}` : copy,
    };
  }
  if (me.role === "cc")
    return { tone: "info", title: "You're copied on this agreement", said: "There's nothing for you to sign. You'll get the finished copy once everyone has signed." };
  if (!me.turn) {
    const mine = view.recipients.find((r) => r.id === me.id)?.signing_order ?? 0;
    // Someone at the firm still to approve it isn't named to a client: the firm has a step left, and that's all.
    const before = parties.find((r) => !isDone(r.status) && r.signing_order < mine);
    return {
      tone: "info",
      title: "Not your turn yet",
      said: `${before ? `${before.name} ${before.role === "approver" ? "approves it" : "signs"} first.` : `${firm.name} has a step to finish first.`} ${
        inSpector ? "It shows as your turn in Agreements when it's yours." : "You'll get a message when it's yours."
      }`,
    };
  }
  return null;
}

const TONE = {
  ok: { icon: Check, className: "bg-ok-soft text-ok" },
  info: { icon: Clock, className: "bg-cta-soft text-cta-ink" },
  warn: { icon: TriangleAlert, className: "bg-warn-soft text-warn" },
} as const;

/** The panel's one thing to do here: back to Spector for someone at the firm, else a copy to keep. */
export function StandingPanel({
  view,
  standing,
  retainer = null,
  back,
  portal,
  arrived,
}: {
  view: SigningView;
  standing: Standing;
  /** What the client is asked to pay with it, and where. */
  retainer?: SigningRetainer | null;
  back: string | null;
  /** The firm's client portal, when they came from it. */
  portal: string | null;
  /** They were signing a moment ago: the button they pressed is gone, so the keyboard goes to what came of it. */
  arrived: boolean;
}) {
  const { icon: Icon, className } = TONE[standing.tone];
  const host = view.host;
  const pay = retainer?.request?.payPath ?? null;
  const title = useRef<HTMLHeadingElement>(null);
  const start = useRef(arrived);
  useEffect(() => {
    if (start.current) title.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section aria-label="Where this agreement stands" className="flex flex-col gap-3">
      <div className="flex gap-3 lg:flex-col">
        <span aria-hidden className={clsx("flex size-9 shrink-0 items-center justify-center rounded-full", className)}>
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0">
          <h2 ref={title} tabIndex={-1} className="text-base font-semibold text-ink outline-none">
            {standing.title}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{standing.said}</p>
        </div>
      </div>
      {retainer ? <RetainerNote retainer={retainer} view={view} /> : null}
      {pay ? (
        <Button variant="primary" size="lg" className={PANEL_BUTTON} asChild>
          {/* A page of its own, read afresh, as the email's link opens it. */}
          <a href={pay}>Pay the retainer</a>
        </Button>
      ) : null}
      {host ? (
        // Signing in person, on the firm's device: it goes back to whoever is hosting, and the way on is theirs.
        <>
          <p className="text-sm font-semibold text-ink">Please hand the device back to {host.name}.</p>
          <Button variant="secondary" size="lg" className={PANEL_BUTTON} asChild>
            <Link href={`/agreements/${view.agreement.id}`}>
              <ChevronLeft aria-hidden />
              For {firstName(host.name)}: back to the agreement
            </Link>
          </Button>
        </>
      ) : back ? (
        <Button variant="primary" size="lg" className={PANEL_BUTTON} asChild>
          <Link href={back}>
            <ChevronLeft aria-hidden />
            Back to the agreement
          </Link>
        </Button>
      ) : view.agreement.status === "completed" ? (
        <Button variant={pay ? "secondary" : "primary"} size="lg" className={PANEL_BUTTON} onClick={() => window.print()}>
          <Printer aria-hidden />
          Print or save a copy
        </Button>
      ) : null}
      {portal && !host ? (
        <Button variant="secondary" size="lg" className={PANEL_BUTTON} asChild>
          <PortalLink href={portal} />
        </Button>
      ) : null}
    </section>
  );
}

/** Back to the firm's client portal. A plain link, so the portal is read afresh: what they just signed has moved on. */
export function PortalLink({ href, shortens = false, ...props }: { href: string; shortens?: boolean } & Omit<React.ComponentProps<"a">, "href" | "children">) {
  return (
    <a href={href} {...props}>
      <ChevronLeft aria-hidden className="size-4" />
      <span className={shortens ? "max-sm:sr-only" : undefined}>Back to your portal</span>
    </a>
  );
}
