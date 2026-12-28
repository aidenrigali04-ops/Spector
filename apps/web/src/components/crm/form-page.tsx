"use client";

import { yearDate } from "@spector/core";
import { Ellipsis } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { publish } from "@/app/(paper)/(app)/clients/form-actions";
import type { FormToEdit } from "@/server/intake-forms";
import { ProductLogo } from "../brand/logos";
import type { FirmBrand } from "../portal/firm-page";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Button, Callout, IconButton } from "../ui";
import { FormLook } from "./form-look";
import { FormMenu, OFFLINE } from "./form-menu";
import { FormState } from "./forms-index";

/*
 * One of the firm's intake forms (Phase 3): the whole of it as clients are asked it, and Publish. What's published is kept
 * as it was, so someone partway through a form isn't cut off when it changes.
 */

export function FormPage({ form, brand, timeZone, now }: { form: FormToEdit; brand: FirmBrand; timeZone: string; now: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, startTransition] = useTransition();
  const [wrong, setWrong] = useState<string | null>(null);
  const go = () =>
    startTransition(async () => {
      const r = await publish(form.id, form.seen).catch(() => OFFLINE);
      if (!r.ok) return setWrong([r.message, ...("problems" in r ? (r.problems ?? []).map((p) => `${p.message}.`) : [])].join(" "));
      setWrong(null);
      notify(form.live ? "Changes published" : "Form published");
      router.refresh();
    });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TopBarCrumbs>
        <li className="shrink-0">
          <Link href="/clients/forms" className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
            <ProductLogo product="clients" size={16} />
            Forms
          </Link>
        </li>
        <li aria-hidden className="text-muted">
          /
        </li>
        <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
          {form.name}
        </li>
      </TopBarCrumbs>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3.5 md:px-6">
        <h1 className="min-w-0 text-xl font-semibold break-words text-ink">{form.name}</h1>
        <FormState form={form} />
        {form.live && form.publishedAt ? <span className="text-sm text-muted">Published {yearDate(new Date(form.publishedAt), new Date(now), timeZone)}</span> : null}
        {form.canEdit ? (
          <div className="ml-auto flex items-center gap-2">
            <FormMenu form={form} onGone={() => router.push("/clients/forms")}>
              <IconButton label={`More for ${form.name}`}>
                <Ellipsis />
              </IconButton>
            </FormMenu>
            {!form.live || form.changed ? (
              <Button variant="primary" loading={busy} onClick={go}>
                {form.live ? "Publish changes" : "Publish"}
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>
      <div tabIndex={0} role="group" aria-label={`${form.name} form`} className="scroll-quiet min-h-0 flex-1 overflow-y-auto bg-surface px-4 py-6 -outline-offset-2 md:px-6 md:py-7">
        <div className="mx-auto flex max-w-[640px] flex-col gap-4">
          {wrong ? <Callout tone="danger">{wrong}</Callout> : null}
          {form.live && !form.address ? (
            <Callout tone="warn" title="Nobody can open it yet">
              Your forms get their link when your firm&apos;s brand is published. <Link href="/settings/brand" className="font-medium text-cta-ink hover:underline">Go to Brand</Link>
            </Callout>
          ) : null}
          <FormLook brand={brand} name={form.name} form={form.draft} />
          {form.live ? null : <p className="px-1 text-sm text-pretty text-ink-2">Only your firm sees this until you publish it. Check that the questions fit your practice and your state first.</p>}
        </div>
      </div>
    </div>
  );
}
