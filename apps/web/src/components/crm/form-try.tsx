"use client";

import { type FormContent, type Given } from "@spector/core/intake";
import { clsx } from "clsx";
import { useMemo, useState } from "react";
import { CaseQuestions } from "../intake/case-questions";
import { FIELD, FirmField, type FirmBrand } from "../portal/firm-page";
import { Button, Dialog, DialogClose } from "../ui";
import { FormSheet } from "./form-look";

/*
 * A form tried out as a client fills it in, so the firm sees which questions come up after which answers. Nothing typed
 * here goes anywhere. A question with no words, or nothing to
 * choose from, is left out until it has some.
 */

const NO_ERRORS = {};

export function FormTry({ brand, form, onClose }: { brand: FirmBrand; form: FormContent; onClose: () => void }) {
  const [given, setGiven] = useState<Given>({});
  const [words, setWords] = useState("");
  const questions = useMemo(
    () =>
      form.questions
        .map((q) => (q.options ? { ...q, options: q.options.filter((o, i, all) => o.trim() && all.indexOf(o) === i) } : q))
        .filter((q) => q.label.trim() && (!q.options || q.options.length > 0)),
    [form.questions],
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      width={760}
      title="Try your form"
      description="Answer it as a client would. Nothing you type here is kept or sent."
      footer={
        <DialogClose asChild>
          <Button variant="primary">Done</Button>
        </DialogClose>
      }
    >
      <FormSheet brand={brand} title={<h3>Tell us what&apos;s going on</h3>} foot="Then who else is involved, how to reach them, and a time to talk.">
        <div className="flex flex-col gap-7 px-5 py-6 text-[17px] sm:px-7">
          <CaseQuestions questions={questions} given={given} errors={NO_ERRORS} onAnswer={(id, answer) => setGiven((g) => ({ ...g, [id]: answer }))} />
          <FirmField label={form.ask.label.trim() || "What do you need help with?"} hint={form.ask.help}>
            {(field) => <textarea {...field} rows={4} value={words} onChange={(e) => setWords(e.target.value)} className={clsx(FIELD, "resize-y py-3.5 leading-normal")} />}
          </FirmField>
        </div>
      </FormSheet>
    </Dialog>
  );
}
