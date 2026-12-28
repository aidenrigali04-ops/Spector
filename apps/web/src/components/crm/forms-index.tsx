"use client";

import { relativeTime } from "@spector/core";
import { Copy, Ellipsis } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { newForms } from "@/app/(paper)/(app)/clients/form-actions";
import { usePersistentState } from "@/lib/use-persistent-state";
import type { FirmForm, FirmForms } from "@/server/intake-forms";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Badge, Button, EmptyState, IconButton, Skeleton, Table, TBody, TD, TH, THead } from "../ui";
import { FormMenu } from "./form-menu";
import { RecordCount, RecordIndex } from "./record-index";

/*
 * The firm's intake forms (Phase 3): the one link new clients open, a ready-made form for each kind of law the firm says it
 * does, and the forms it has. Everyone at the firm sees them; owners and admins make and publish them.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

/** "Family law, tax and 2 more", as the middle of a sentence. */
export function areasSaid(names: readonly string[]): string {
  const said = names.map((n) => n.charAt(0).toLowerCase() + n.slice(1));
  if (said.length > 3) return `${said.slice(0, 2).join(", ")} and ${said.length - 2} more`;
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} and ${said.at(-1)}` : (said[0] ?? "");
}

export function FormsIndex({ list, firmId, domain, timeZone, now }: { list: FirmForms; firmId: string; /** This site's own host, as the link is shown. */ domain: string; timeZone: string; now: string }) {
  const { forms, address, canEdit, isFirm } = list;
  const live = forms.some((f) => f.live);
  return (
    <RecordIndex
      logo={<ProductLogo product="clients" size={28} />}
      title="Forms"
      count={<RecordCount value={forms.length} />}
      actions={
        canEdit && isFirm ? (
          <Button variant="primary" asChild>
            <Link href="/clients/forms/new">New form</Link>
          </Button>
        ) : null
      }
    >
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto pb-10">
        {isFirm ? (
          <div className="flex flex-col gap-3 px-4 pt-4 md:px-6">
            <TheLink address={address} domain={domain} canPublish={canEdit} />
            {canEdit ? <Offer offers={list.offers} firmId={firmId} first={forms.length === 0} /> : null}
          </div>
        ) : null}
        {forms.length ? (
          <>
            <FormRows forms={forms} canEdit={canEdit} timeZone={timeZone} now={now} />
            {live ? (
              <p className="px-4 pt-3.5 text-sm text-pretty text-muted md:px-6">
                {forms.some((f) => f.general && f.live) ? "General is what someone gets when they pick “Something else”." : "Someone who picks “Something else” gets Spector's short form: what it's about, in their own words."}
              </p>
            ) : null}
          </>
        ) : (
          <EmptyState title={isFirm ? "No forms of your own yet" : "Forms are for a firm's workspace"} className="mt-6">
            {isFirm
              ? "Until you publish one, new clients get Spector's short form: what they need help with, who else is involved and how to reach them."
              : "Switch to your firm's workspace to see its intake forms."}
          </EmptyState>
        )}
      </div>
    </RecordIndex>
  );
}

/** Where new clients go, whichever form they turn out to need. */
function TheLink({ address, domain, canPublish }: { address: string | null; domain: string; canPublish: boolean }) {
  const heading = useId();
  const { notify } = useShell();
  const path = address ? `/intake/${address}` : null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      notify("Form link copied");
    } catch {
      notify("Couldn't copy the link. Select it and copy it instead.", { tone: "danger" });
    }
  };
  return (
    <section aria-labelledby={heading} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-line px-5 py-4">
      <div className="min-w-0 flex-[1_1_320px]">
        <h2 id={heading} className="text-sm font-semibold text-ink">
          One link for new clients
        </h2>
        <p className="mt-0.5 text-sm text-pretty text-ink-2">
          {path
            ? "They pick what they need help with, and get the right form. Put it on your website or in your email signature."
            : canPublish
              ? "Your forms get their link when you publish your firm's brand."
              : "Your forms get their link when an owner or admin publishes the firm's brand."}
        </p>
      </div>
      {path ? (
        <div className="flex max-w-full min-w-0 items-center gap-2">
          <code className="min-w-0 truncate rounded-md bg-surface px-3 py-1.5 font-sans text-sm text-ink select-all">
            {domain}
            {path}
          </code>
          <Button className="shrink-0" onClick={() => void copy()}>
            <Copy aria-hidden />
            Copy link
          </Button>
        </div>
      ) : canPublish ? (
        <Button asChild>
          <Link href="/settings/brand">Go to Brand</Link>
        </Button>
      ) : null}
    </section>
  );
}

/** A ready-made form for each kind of law the firm does and has none for. Turned down, it stays away until there's another. */
function Offer({ offers, firmId, first }: { offers: FirmForms["offers"]; firmId: string; first: boolean }) {
  const heading = useId();
  const router = useRouter();
  const { notify } = useShell();
  const [busy, startTransition] = useTransition();
  const [declined, setDeclined] = usePersistentState(`spector:forms-offer:${firmId}`, "");
  const no = new Set(declined.split(","));
  const open = offers.filter((o) => !no.has(o.area));
  if (!open.length) return null;
  const add = () =>
    startTransition(async () => {
      const r = await newForms(open.map((o) => o.area)).catch(() => ({ ok: false as const, message: OFFLINE }));
      if (!r.ok) return notify(r.message, { tone: "danger" });
      notify(open.length === 1 ? "Draft added" : `${open.length} drafts added`);
      router.refresh();
    });
  return (
    <section aria-labelledby={heading} className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-cta-soft px-5 py-4">
      <div className="min-w-0 flex-[1_1_320px]">
        <h2 id={heading} className="text-sm font-semibold text-ink">
          Your firm {first ? "does" : "also does"} {areasSaid(open.map((o) => o.name))}
        </h2>
        <p className="mt-0.5 text-sm text-pretty text-ink-2">
          {open.length === 1 ? "There is a ready-made form for it. Add it as a draft, look it over, then publish." : "There is a ready-made form for each. Add them as drafts, look them over, then publish."}
        </p>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" loading={busy} onClick={add}>
          {open.length === 1 ? "Add it" : open.length === 2 ? "Add both" : `Add all ${open.length}`}
        </Button>
        <Button disabled={busy} onClick={() => setDeclined([...no, ...open.map((o) => o.area)].filter(Boolean).join(","))}>
          Not now
        </Button>
      </div>
    </section>
  );
}

/** Live, or still a draft; and live with changes nobody outside sees yet. */
export function FormState({ form }: { form: Pick<FirmForm, "live" | "changed"> }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Badge tone={form.live ? "ok" : "neutral"}>{form.live ? "Live" : "Draft"}</Badge>
      {form.changed ? <span className="text-xs text-muted">Changes not published</span> : null}
    </span>
  );
}

const WIDE = "max-md:hidden";

function FormRows({ forms, canEdit, timeZone, now }: { forms: FirmForm[]; canEdit: boolean; timeZone: string; now: string }) {
  return (
    <Table label="Forms" className="mt-4 md:px-2">
      <THead>
        <tr>
          <TH>Form</TH>
          <TH>Status</TH>
          <TH align="right" className={WIDE}>
            Questions
          </TH>
          <TH align="right">Answers</TH>
          <TH className={WIDE}>Last answer</TH>
          <TH>
            <span className="sr-only">More</span>
          </TH>
        </tr>
      </THead>
      <TBody>
        {forms.map((f) => (
          <tr key={f.id}>
            <TD className="w-1/2">
              <Link href={`/clients/forms/${f.id}`} className="font-medium text-ink hover:underline hover:underline-offset-2">
                {f.name}
              </Link>
            </TD>
            <TD>
              <FormState form={f} />
            </TD>
            <TD numeric className={WIDE}>
              {f.questions}
            </TD>
            <TD numeric>{f.answers}</TD>
            <TD className={`${WIDE} whitespace-nowrap text-ink-2`}>{f.lastAnswer ? relativeTime(new Date(f.lastAnswer), new Date(now), timeZone) : null}</TD>
            <TD align="right" className="w-12">
              {canEdit ? (
                <FormMenu form={f}>
                  <IconButton label={`More for ${f.name}`}>
                    <Ellipsis />
                  </IconButton>
                </FormMenu>
              ) : null}
            </TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

export function FormsSkeleton({ title = "Forms" }: { title?: string }) {
  return (
    <RecordIndex logo={<ProductLogo product="clients" size={28} />} title={title}>
      <div aria-busy className="flex flex-col gap-3 px-4 pt-4 md:px-6">
        <span role="status" className="sr-only">
          Loading
        </span>
        <Skeleton className="h-[86px] w-full rounded-lg" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </RecordIndex>
  );
}
