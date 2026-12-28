"use client";

import type { FormToEdit } from "@/server/intake-forms";
import type { FirmBrand } from "../portal/firm-page";
import { FormBuilder } from "./form-builder";
import { FormLook } from "./form-look";
import { FormTrail } from "./form-trail";
import { FormState } from "./forms-index";

/*
 * One of the firm's intake forms (Phase 3): the builder for the firm's owners and admins, and the form to read for everyone
 * else. What's published is kept as it was, so someone partway through a form isn't cut off when it changes.
 */

export function FormPage({ form, brand, timeZone, now }: { form: FormToEdit; brand: FirmBrand; timeZone: string; now: string }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {form.canEdit ? (
        <FormBuilder key={form.id} form={form} brand={brand} timeZone={timeZone} now={now} />
      ) : (
        <>
          <FormTrail name={form.name} />
          <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-3.5 md:px-6">
            <h1 className="min-w-0 text-xl font-semibold break-words text-ink">{form.name}</h1>
            <FormState form={form} />
          </header>
          <div tabIndex={0} role="group" aria-label={`${form.name} form`} className="scroll-quiet min-h-0 flex-1 overflow-y-auto bg-surface px-4 py-6 -outline-offset-2 md:px-6 md:py-7">
            <div className="mx-auto max-w-[640px]">
              <FormLook brand={brand} name={form.name} form={form.draft} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
