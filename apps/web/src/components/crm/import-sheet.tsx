"use client";

import { guessMapping, importFields, mappingProblem, PASTED_FILE, readImportFile, type CustomProperty, type ImportFile } from "@spector/core";
import { clsx } from "clsx";
import { ChevronRight, ClipboardPaste, FileUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { loadImportSetup } from "@/app/(paper)/(app)/clients/import-actions";
import { hubspotForImport } from "@/lib/integrations/hubspot-actions";
import type { ImportResult } from "@/server/crm/imports";
import { Button, buttonClass, Callout, Radios, Select, Sheet, Spinner, type ButtonVariant } from "../ui";
import { INTEGRATIONS } from "../integrations/integrations";
import { IntegrationLogo } from "../integrations/logos";
import { counted, IMPORT_NOUN, reasonText } from "./import-parts";
import { ImportPaste, type PastedFile } from "./import-paste";

/*
 * Import, as HubSpot's: four steps in one sheet. Upload reads the file in the browser; Map columns pairs each column
 * with a property (the person's last import first, then the header); Review is the dry run, the import itself rolled
 * back, so what it says is what Import will do; Done counts what happened and opens the run in Import history.
 * Instead of a file, it can start from something pasted (./import-paste.tsx), which goes straight to Review.
 * The sheet keeps its place if it's closed while the file is checked or imported, and starts over after Done.
 */

type ImportKind = "client" | "person";
type Step = "upload" | "map" | "review" | "done";
const STEPS: { key: Step; label: string }[] = [
  { key: "upload", label: "Upload" },
  { key: "map", label: "Map columns" },
  { key: "review", label: "Review" },
  { key: "done", label: "Done" },
];
const SKIP = "__skip";
const HUBSPOT = INTEGRATIONS.find((t) => t.id === "hubspot")!;
/** How many rows not imported Review lists; Import history has them all, to download. */
const LISTED = 200;

interface Loaded {
  name: string;
  file: ImportFile;
}

/** The bytes of a chosen file; FileReader where a File can't give them itself. */
function bytesOf(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

/** The import route's answer: what the run did or would do, or what to say. */
async function sendImport(body: unknown): Promise<{ ok: true; result: ImportResult } | { ok: false; message: string }> {
  try {
    const response = await fetch("/api/crm/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const answer = (await response.json().catch(() => null)) as { result?: ImportResult; message?: string } | null;
    if (response.ok && answer?.result) return { ok: true, result: answer.result };
    return { ok: false, message: answer?.message ?? "The import didn't run. Try again." };
  } catch {
    return { ok: false, message: "Spector couldn't be reached. Check your connection and try again." };
  }
}

/** The first few values a column holds, so a person can tell what it is. */
function samples(file: ImportFile, column: number): string {
  const out: string[] = [];
  for (const row of file.rows) {
    const cell = row.cells[column];
    if (cell) out.push(cell.length > 40 ? `${cell.slice(0, 39)}…` : cell);
    if (out.length === 3) break;
  }
  return out.join(", ");
}

export function ImportButton({ object, variant = "secondary", label = "Import" }: { object: ImportKind; variant?: ButtonVariant; label?: string }) {
  const router = useRouter();
  const noun = IMPORT_NOUN[object];
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("upload");
  const [setup, setSetup] = useState<Promise<Awaited<ReturnType<typeof loadImportSetup>>> | null>(null);
  const [defs, setDefs] = useState<CustomProperty[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [onMatch, setOnMatch] = useState<"skip" | "update">("skip");
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<"reading" | "checking" | "importing" | null>(null);
  // One request at a time: a second press of Enter on Import, before the first is answered, sends nothing.
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  /** Whether it can start from something pasted, and whether it is. */
  const [canPaste, setCanPaste] = useState(false);
  const [pasting, setPasting] = useState(false);
  // Offered only to someone who has connected it, so Import says nothing of HubSpot to anyone else.
  const [hubspot, setHubspot] = useState<{ waiting: string | null } | null>(null);
  const inputId = useId();

  const fields = importFields(object, defs);
  const startOver = () => {
    setStep("upload");
    setLoaded(null);
    setMapping({});
    setOnMatch("skip");
    setPreview(null);
    setDone(null);
    setError(null);
    setSetup(null);
    setPasting(false);
  };

  const openSheet = (next: boolean) => {
    setOpen(next);
    if (next && !setup) {
      const asked = loadImportSetup(object);
      setSetup(asked);
      asked.then((ready) => {
        if (!ready.ok) return;
        setDefs(ready.defs);
        setCanPaste(ready.paste);
      }, () => {});
    }
    if (next) hubspotForImport().then(setHubspot, () => {});
    // After Done the sheet starts over; anything earlier keeps its place.
    if (!next && step === "done") startOver();
  };

  const read = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy("reading");
    setError(null);
    const [answer, ready] = await Promise.all([bytesOf(file).then((bytes) => readImportFile(file.name, bytes)), setup ?? loadImportSetup(object)]);
    setBusy(null);
    if (input.current) input.current.value = "";
    if (!answer.ok) return setError(answer.message);
    if (!ready.ok) return setError(ready.message);
    setDefs(ready.defs);
    setLoaded({ name: file.name, file: answer.file });
    setMapping(guessMapping(answer.file.headers, importFields(object, ready.defs), ready.remembered));
    setStep("map");
  };

  const check = async (match: "skip" | "update", from: { loaded: Loaded | null; mapping: Record<string, string | null> } = { loaded, mapping }) => {
    const { loaded, mapping } = from;
    if (!loaded || sending.current) return;
    sending.current = true;
    setBusy("checking");
    setError(null);
    const answer = await sendImport({ object, fileName: loaded.name, onMatch: match, mapping, headers: loaded.file.headers, rows: loaded.file.rows, dry: true });
    sending.current = false;
    setBusy(null);
    if (!answer.ok) return setError(answer.message);
    setPreview(answer.result);
    setStep("review");
  };

  const readPasted = ({ file, mapping }: PastedFile) => {
    const from = { loaded: { name: PASTED_FILE, file }, mapping };
    setLoaded(from.loaded);
    setMapping(mapping);
    void check(onMatch, from);
  };

  const run = async () => {
    if (!loaded || sending.current) return;
    sending.current = true;
    setBusy("importing");
    setError(null);
    const answer = await sendImport({ object, fileName: loaded.name, onMatch, mapping, headers: loaded.file.headers, rows: loaded.file.rows, dry: false });
    sending.current = false;
    setBusy(null);
    if (!answer.ok) return setError(answer.message);
    setDone(answer.result);
    setStep("done");
    router.refresh();
  };

  const choose = (header: string, key: string) => {
    const value = key === SKIP ? null : key;
    // A property fills from one column: choosing it here leaves the column that had it out.
    setMapping((m) => Object.fromEntries(Object.entries(m).map(([h, k]) => [h, h === header ? value : value !== null && k === value ? null : k])));
  };

  const problem = loaded ? mappingProblem(object, mapping) : null;
  const toImport = preview ? preview.counts.created + preview.counts.updated : 0;
  const at = STEPS.findIndex((s) => s.key === step);

  const footer =
    step === "map" ? (
      <>
        <Button variant="ghost" className="mr-auto" onClick={startOver} disabled={busy !== null}>
          {loaded?.name === PASTED_FILE ? "Start again" : "Choose another file"}
        </Button>
        <Button variant="primary" onClick={() => void check(onMatch)} disabled={problem !== null} loading={busy === "checking"}>
          Review
        </Button>
      </>
    ) : step === "review" ? (
      <>
        <Button variant="ghost" className="mr-auto" onClick={() => setStep("map")} disabled={busy !== null}>
          Back to Map columns
        </Button>
        <Button variant="primary" onClick={() => void run()} disabled={toImport === 0 || busy === "checking"} loading={busy === "importing"}>
          {toImport ? `Import ${counted(toImport, noun)}` : "Nothing to import"}
        </Button>
      </>
    ) : step === "done" && done ? (
      <>
        {done.run ? (
          <Link href={`/clients/imports/${done.run}`} className={clsx(buttonClass("secondary"), "mr-auto")} onClick={() => openSheet(false)}>
            View in Import history
          </Link>
        ) : null}
        <Button variant="primary" onClick={() => openSheet(false)}>
          Done
        </Button>
      </>
    ) : undefined;

  return (
    <Sheet
      open={open}
      onOpenChange={openSheet}
      width={640}
      trigger={<Button variant={variant}>{label}</Button>}
      title={`Import ${noun[1]}`}
      description={
        <ol className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {STEPS.map((s, i) => (
            <li key={s.key} aria-current={s.key === step ? "step" : undefined} className={clsx("flex items-center gap-1.5", i === at ? "font-medium text-ink" : i < at ? "text-ink-2" : "text-muted")}>
              <span
                aria-hidden
                className={clsx(
                  "inline-flex size-4 items-center justify-center rounded-full text-[10px] tabular-nums",
                  i === at ? "bg-cta text-cta-fg" : i < at ? "bg-cta-soft text-cta-ink" : "border border-line-strong",
                )}
              >
                {i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      }
      footer={footer}
    >
      <div className="flex flex-col gap-4">
        {error ? (
          <div role="alert">
            <Callout tone="danger">{error}</Callout>
          </div>
        ) : null}

        {step === "upload" && pasting ? <ImportPaste object={object} defs={defs} busy={busy === "checking"} onReady={readPasted} onCancel={() => setPasting(false)} /> : null}

        {step === "upload" && !pasting ? (
          <label
            htmlFor={inputId}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void read(e.dataTransfer.files[0]);
            }}
            className={clsx(
              // The input is visually hidden, so the box shows where keyboard focus is.
              "flex cursor-pointer flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cta",
              dragging ? "border-cta bg-cta-soft/60" : "border-line-strong hover:bg-surface/60",
            )}
          >
            {busy === "reading" ? (
              <>
                <Spinner />
                <span className="text-sm text-ink-2">Reading the file…</span>
              </>
            ) : (
              <>
                <FileUp aria-hidden className="size-7 text-icon" />
                <span className="text-sm font-medium text-ink">Drop a file here, or choose one</span>
                <span className="max-w-sm text-sm text-muted">
                  CSV or Excel (.xlsx), up to 10,000 rows and 5 MB. The first row names the columns; each row after it is one {noun[0]}.
                </span>
                <span className={buttonClass("secondary", "sm")}>Choose file</span>
              </>
            )}
            <input
              ref={input}
              id={inputId}
              type="file"
              accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => void read(e.currentTarget.files?.[0])}
            />
          </label>
        ) : null}

        {step === "upload" && !pasting && canPaste ? (
          <button
            type="button"
            onClick={() => setPasting(true)}
            className="flex items-center gap-3 rounded-lg border border-line-strong px-4 py-3 text-left text-sm transition-colors hover:bg-surface/60"
          >
            <ClipboardPaste aria-hidden className="size-6 shrink-0 text-icon" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-ink">Paste text instead</span>
              <span className="text-muted">Spector reads the {noun[1]} in an email signature, a letter or a list.</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
          </button>
        ) : null}

        {step === "upload" && !pasting && hubspot ? (
          <Link
            href="/clients/imports/hubspot"
            onClick={() => openSheet(false)}
            className="flex animate-fade items-center gap-3 rounded-lg border border-line-strong px-4 py-3 text-sm transition-colors hover:bg-surface/60"
          >
            <IntegrationLogo tool={HUBSPOT} className="size-7 shrink-0" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-ink">Bring them in from HubSpot</span>
              <span className="text-muted">{hubspot.waiting ? `New there since last time: ${hubspot.waiting}.` : "Your companies and contacts there, with the details you choose."}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
          </Link>
        ) : null}

        {step === "map" && loaded ? (
          <>
            <p className="text-sm text-ink-2">
              <span className="font-medium text-ink">{loaded.name}</span> has {counted(loaded.file.rows.length, ["row", "rows"])}. Choose the property each column fills; a column
              left as Don&apos;t import is left out, and an empty cell never clears a value.
            </p>
            <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
              {loaded.file.headers.map((header, i) => {
                const key = mapping[header] ?? null;
                return (
                  <li key={header} data-column={header} className="grid grid-cols-1 items-center gap-2 px-3 py-2.5 sm:grid-cols-[1fr_220px] sm:gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{header}</p>
                      <p className="truncate text-xs text-muted">{samples(loaded.file, i) || "No values"}</p>
                    </div>
                    <Select
                      aria-label={`Property for ${header}`}
                      value={key ?? SKIP}
                      onValueChange={(v) => choose(header, v)}
                      options={[
                        { value: SKIP, label: "Don't import" },
                        ...fields.map((f) => {
                          const from = Object.entries(mapping).find(([h, k]) => k === f.key && h !== header)?.[0];
                          return { value: f.key, label: f.label, ...(from ? { hint: `From “${from}”` } : {}) };
                        }),
                      ]}
                    />
                  </li>
                );
              })}
            </ul>
            {problem ? <p className="text-sm text-warn">{problem}</p> : null}
          </>
        ) : null}

        {step === "review" && preview && loaded ? (
          <>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-ink">When a row matches a {noun[0]} already in Spector</p>
              <Radios
                aria-label={`When a row matches a ${noun[0]} already in Spector`}
                value={onMatch}
                onValueChange={(v) => {
                  const next = v === "update" ? "update" : "skip";
                  setOnMatch(next);
                  void check(next);
                }}
                options={[
                  { value: "skip", label: "Skip it", hint: `The ${noun[0]} stays as it is.`, disabled: busy !== null },
                  {
                    value: "update",
                    label: `Update the matching ${noun[0]}`,
                    hint: `Fills the mapped columns that have a value. ${object === "client" ? "Its name and type" : "Their name and client"} stay as they are.`,
                    disabled: busy !== null,
                  },
                ]}
              />
            </div>
            <section aria-label="What the import will do" aria-busy={busy === "checking" || undefined} className={clsx("rounded-md border border-line", busy === "checking" && "opacity-60")}>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-t-md bg-line sm:grid-cols-4">
                {(
                  [
                    ["created", "will be created"],
                    ["updated", "will be updated"],
                    ["skipped", "skipped"],
                    ["refused", "refused"],
                  ] as const
                ).map(([key, said]) => (
                  <div key={key} className={clsx("bg-paper px-3 py-2.5 text-sm", preview.counts[key] ? "text-ink" : "text-muted")}>
                    <dt className="sr-only">{said}</dt>
                    <dd>
                      <span className="font-semibold tabular-nums">{preview.counts[key].toLocaleString("en-US")}</span> {said}
                    </dd>
                  </div>
                ))}
              </dl>
              {preview.rows.some((r) => r.outcome === "skipped" || r.outcome === "refused") ? (
                <ul aria-label="Rows not imported" className="max-h-80 divide-y divide-line overflow-y-auto border-t border-line">
                  {preview.rows
                    .filter((r) => r.outcome === "skipped" || r.outcome === "refused")
                    .slice(0, LISTED)
                    .map((r) => (
                      <li key={r.n} className="flex gap-3 px-3 py-2 text-sm">
                        <span className="w-16 shrink-0 text-muted tabular-nums">Row {r.n}</span>
                        <span className={clsx("min-w-0 flex-1 break-words", r.outcome === "refused" ? "text-danger" : "text-ink-2")}>{reasonText(r.reason, r.column, r.detail)}
                          {r.record_name ? `: ${r.record_name}` : null}
                        </span>
                      </li>
                    ))}
                </ul>
              ) : null}
            </section>
            {preview.counts.skipped + preview.counts.refused > LISTED ? (
              <p className="text-sm text-muted">
                The first {LISTED} rows not imported are listed. Import history keeps them all, to download, fix and import again.
              </p>
            ) : null}
          </>
        ) : null}

        {step === "done" && done && loaded ? (
          <Callout tone="ok" title={doneTitle(done, loaded.name, noun)}>
            {done.counts.skipped + done.counts.refused
              ? `${done.counts.skipped.toLocaleString("en-US")} skipped and ${done.counts.refused.toLocaleString("en-US")} refused. Import history keeps their rows, to download, fix and import again, and can undo the import.`
              : "Import history keeps the run, and can undo it."}
          </Callout>
        ) : null}
      </div>
    </Sheet>
  );
}

/** "Imported 198 clients from clients.csv", or "Imported 3 clients and updated 2 from …". */
function doneTitle(done: ImportResult, name: string, noun: readonly [string, string]): string {
  const { created, updated } = done.counts;
  if (created && updated) return `Imported ${counted(created, noun)} and updated ${updated.toLocaleString("en-US")} from ${name}`;
  if (updated) return `Updated ${counted(updated, noun)} from ${name}`;
  return `Imported ${counted(created, noun)} from ${name}`;
}
