"use client";

import { Plus, Table2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createReviewTable } from "@/app/(paper)/(app)/review-tables/actions";
import type { MatterChoice, ReviewTableSummary } from "@/server/review-tables/queries";
import { Button, Callout, Dialog, EmptyState, Field, FOCUS_RING, Input, Select, Table, TBody, TD, TH, THead } from "../ui";
import { formatDay } from "@/lib/review-tables";

/** The firm's review tables the reader can see, newest first, and New table. */
export function ReviewTablesHome({
  tables,
  matters,
  timeZone,
}: {
  tables: ReviewTableSummary[];
  matters: MatterChoice[];
  timeZone: string;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm text-muted">Ask the same questions across a matter&apos;s documents and answer each one.</p>
        <NewTable matters={matters} />
      </div>
      {tables.length === 0 ? (
        <EmptyState art={<Table2 aria-hidden className="size-8 text-icon" />} title="No review tables yet">
          Make a table on a matter, add questions and documents, then fill in the answers.
        </EmptyState>
      ) : (
        <Table label="Review tables">
          <THead>
            <tr>
              <TH>Name</TH>
              <TH>Matter</TH>
              <TH align="right">Documents</TH>
              <TH align="right">Questions</TH>
              <TH align="right">Answered</TH>
              <TH>Made</TH>
            </tr>
          </THead>
          <TBody>
            {tables.map((t) => (
              <tr key={t.id}>
                <TD className="font-medium">
                  <Link href={`/review-tables/${t.id}`} className={`rounded-sm hover:underline ${FOCUS_RING}`}>
                    {t.name}
                  </Link>
                </TD>
                <TD className="text-ink-2">{t.matterLabel}</TD>
                <TD numeric>{t.documents}</TD>
                <TD numeric>{t.questions}</TD>
                <TD numeric>
                  {t.answered} of {(t.documents - t.excluded) * t.questions}
                </TD>
                <TD className="text-ink-2">
                  {t.createdByName} · {formatDay(t.createdAt, timeZone)}
                </TD>
              </tr>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

function NewTable({ matters }: { matters: MatterChoice[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [matterId, setMatterId] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createReviewTable({ matterId, name });
      if (!r.ok) return setError(r.message);
      setOpen(false);
      router.push(`/review-tables/${r.id}`);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setError(null);
      }}
      trigger={
        <Button>
          <Plus aria-hidden />
          New table
        </Button>
      }
      title="New review table"
      description="A table belongs to one matter and asks its questions across that matter's records."
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Matter">
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={matterId}
              onValueChange={setMatterId}
              placeholder={matters.length ? "Choose a matter" : "No matters you can open"}
              disabled={matters.length === 0}
              options={matters.map((m) => ({ value: m.id, label: m.label }))}
            />
          )}
        </Field>
        <Field label="Name">
          {({ id, describedBy }) => (
            <Input id={id} aria-describedby={describedBy} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        {error ? <Callout tone="danger">{error}</Callout> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !matterId || !name.trim()}>
            Make table
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function ReviewTablesError() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 md:px-6">
      <Callout tone="danger" title="Review tables didn't load">
        Something went wrong reading them. Reload the page to try again.
      </Callout>
    </div>
  );
}
