"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createInvoiceDraft } from "@/app/(paper)/(app)/invoices/actions";
import type { Choice } from "@/server/billing/invoices";
import { Button, Callout, Field, Select } from "../ui";

/** Start an invoice: choose the matter (already chosen when the link came from one), and its draft opens. */
export function NewInvoice({ matters, matterId }: { matters: Choice[]; matterId: string | null }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(matterId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createInvoiceDraft(chosen);
      if (!r.ok) return setError(r.message);
      router.replace("/invoices/" + r.id + "/edit");
    });
  };

  return (
    <div className="mx-auto w-full max-w-[480px] px-4 py-10 md:px-6">
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-line bg-card p-5">
        <div>
          <h2 className="text-lg font-semibold text-ink">New invoice</h2>
          <p className="mt-1 text-sm text-muted">
            {matters.length === 0 ? "There are no matters you can bill on." : "An invoice bills one matter. It stays a draft until it is finalized."}
          </p>
        </div>
        {matters.length > 0 ? (
          <Field label="Matter">
            {({ id, describedBy }) => (
              <Select
                id={id}
                aria-describedby={describedBy}
                value={chosen}
                onValueChange={setChosen}
                placeholder="Choose a matter"
                options={matters.map((m) => ({ value: m.id, label: m.label }))}
              />
            )}
          </Field>
        ) : null}
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button asChild variant="ghost">
            <Link href="/invoices">Cancel</Link>
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !chosen}>
            Start draft
          </Button>
        </div>
      </form>
    </div>
  );
}
