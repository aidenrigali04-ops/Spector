"use client";

import { FORM_TEMPLATES, questionCount, type FormTemplate } from "@spector/core/intake";
import { clsx } from "clsx";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { newForms } from "@/app/(paper)/(app)/clients/form-actions";
import type { PracticeAreaId } from "@spector/core";
import type { FirmBrand } from "../portal/firm-page";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Button } from "../ui";
import { FormLook } from "./form-look";
import { OFFLINE } from "./form-menu";
import { RecordIndex } from "./record-index";

/*
 * A new form, from a ready-made one: the firm's own kinds of law first, and the whole form in the firm's colour beside the
 * list, so it's read before it's used. Using one makes a draft; nobody outside sees it until it's published.
 */

const idOf = (t: FormTemplate) => t.area ?? "general";

export function NewForm({ areas, brand, hasGeneral }: { areas: PracticeAreaId[]; brand: FirmBrand; /** The firm has a General form: it gets one. */ hasGeneral: boolean }) {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, startTransition] = useTransition();
  const all = FORM_TEMPLATES.filter((t) => t.area !== null || !hasGeneral);
  const mine = all.filter((t) => t.area && areas.includes(t.area));
  const rest = all.filter((t) => !mine.includes(t));
  const [on, setOn] = useState(() => idOf(mine[0] ?? rest[0]!));
  const preview = useRef<HTMLElement>(null);
  const chosen = all.find((t) => idOf(t) === on) ?? all[0]!;
  const make = (from: string) =>
    startTransition(async () => {
      const r = await newForms([from]).catch(() => OFFLINE);
      if (!r.ok) return notify(r.message, { tone: "danger" });
      router.push(`/clients/forms/${r.ids[0]}`);
    });
  const groups = [
    { label: "Your practice areas", list: mine },
    { label: mine.length ? "All templates" : "Templates", list: rest },
  ].filter((g) => g.list.length);
  return (
    <RecordIndex
      logo={<ProductLogo product="clients" size={28} />}
      title="New form"
      actions={
        <>
          <Button disabled={busy} onClick={() => make("blank")}>
            Start with a blank form
          </Button>
          <Button variant="primary" loading={busy} onClick={() => make(on)}>
            Use this template
          </Button>
        </>
      }
    >
      <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-line md:flex-row">
        {/* On a phone, one line to swipe through over the form; beside it from a tablet up. */}
        <div role="radiogroup" aria-label="Templates" className="scroll-quiet flex shrink-0 gap-4 overflow-x-auto border-line px-3 py-3 max-md:border-b md:w-60 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:border-r">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label} className="flex shrink-0 gap-1 md:flex-col md:gap-0.5">
              <p aria-hidden className="px-3 pb-1 text-xs font-medium text-muted max-md:hidden">
                {g.label}
              </p>
              {g.list.map((t) => {
                const id = idOf(t);
                return (
                  <label
                    key={id}
                    className={clsx(
                      "flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-md px-3 text-sm whitespace-nowrap text-ink outline-offset-1 outline-cta transition-colors duration-[var(--dur-fast)] has-focus-visible:outline-2 max-md:border max-md:border-line",
                      id === on ? "bg-cta-soft font-medium" : "hover:bg-surface",
                    )}
                  >
                    <input
                      type="radio"
                      name="template"
                      checked={id === on}
                      onChange={() => {
                        setOn(id);
                        preview.current?.scrollTo?.(0, 0);
                      }}
                      className="sr-only"
                    />
                    {t.name}
                    <span aria-hidden className="text-xs font-normal text-muted tabular-nums max-md:hidden">
                      {questionCount(t)}
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
        </div>
        <section ref={preview} tabIndex={0} aria-label={`${chosen.name} form`} className="-outline-offset-2 scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto bg-surface px-4 py-6 md:px-6 md:py-7">
          <div className="mx-auto max-w-[640px]">
            <FormLook brand={brand} name={chosen.name} form={chosen} />
            <p className="px-1 pt-3.5 text-sm text-pretty text-ink-2">You can change any of it next. Check that the questions fit your practice and your state before you publish.</p>
          </div>
        </section>
      </div>
    </RecordIndex>
  );
}
