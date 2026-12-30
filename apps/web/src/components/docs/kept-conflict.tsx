"use client";

import { bodyText, compareLines, DOC_SCHEMA, keptTime, type DocJSON } from "@spector/core/docs";
import { GitCompare } from "lucide-react";
import { useMemo, useState } from "react";
import { copyDocument, removeDocument } from "@/app/(paper)/(app)/docs/actions";
import { Button, Dialog } from "../ui";
import type { KeptText } from "./doc-keep";

/*
 * Text this browser kept that was typed on a revision someone has since saved over (doc-saves.ts, keptCopy). It
 * can't go back into the document, which would undo their work, so the band says so and offers it to compare, side
 * by side and read-only, then to copy, save as a separate draft, or discard (after asking). Nothing is let go but by
 * those last two.
 */

const BAND =
  "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn-line bg-warn-soft px-4 py-2.5 md:px-6";

/** The band: when the text was kept, and Compare. */
export function KeptConflictNotice({
  at,
  timeZone,
  onCompare,
}: {
  at: number;
  timeZone: string;
  onCompare: () => void;
}) {
  const when = keptTime(new Date(at), timeZone);
  return (
    <section aria-label="Changes that weren't saved" className={BAND}>
      <GitCompare aria-hidden className="size-4 shrink-0 text-warn-mark" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-ink">You have changes from {when} that weren&apos;t saved</p>
        <p className="text-ink-2">
          Someone saved a newer version since, so they can&apos;t be put back into this document.
          Compare them to copy what you need or keep them as a separate draft.
        </p>
      </div>
      <Button size="sm" variant="primary" onClick={onCompare}>
        Compare
      </Button>
    </section>
  );
}

/**
 * Saves kept text as a new document: a copy of this one, filed where it is, with the kept text in place of the
 * document's. Through the save route like any save (no size cap but the editor's, the schema checked); if the text
 * can't go in, the copy goes too. The new document's id, or null.
 */
export async function saveKeptApart(docId: string, content: unknown): Promise<string | null> {
  const copy = await copyDocument(docId);
  if ("error" in copy) return null;
  try {
    const res = await fetch(`/api/docs/${copy.id}/save`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        // Text kept by an older build fits this one's schema: what that build didn't know, it simply doesn't have.
        schema: DOC_SCHEMA,
        revision: 0,
        attempt: crypto.randomUUID(),
        content,
      }),
    });
    if (res.ok) return copy.id;
  } catch {
    // Falls through: the copy goes.
  }
  await removeDocument(copy.id);
  return null;
}

type Step = "compare" | "discard";

/** Side by side, read-only: the kept text and the document now, lines only one has marked. Then the three ways out. */
export function KeptConflictDialog({
  open,
  onOpenChange,
  kept,
  current,
  timeZone,
  onCopy,
  onSaveApart,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kept: KeptText;
  /** The document as it is now. */
  current: DocJSON;
  timeZone: string;
  onCopy: (text: string) => Promise<void>;
  onSaveApart: () => Promise<void>;
  onDiscard: () => Promise<void>;
}) {
  const [step, setStep] = useState<Step>("compare");
  const [busy, setBusy] = useState<"copy" | "apart" | "discard" | null>(null);
  const mine = useMemo(() => bodyText(kept.content as DocJSON, { whole: true }), [kept.content]);
  const compared = useMemo(() => compareLines(mine, bodyText(current, { whole: true })), [mine, current]);
  const when = keptTime(new Date(kept.at), timeZone);
  const run = async (what: "copy" | "apart" | "discard", act: () => Promise<void>) => {
    setBusy(what);
    try {
      await act();
    } finally {
      setBusy(null);
    }
  };
  const close = (next: boolean) => {
    if (busy) return;
    if (!next) setStep("compare");
    onOpenChange(next);
  };

  if (step === "discard")
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        title="Discard your unsaved changes?"
        description={`What you typed before ${when} will be gone from this browser. This can't be undone.`}
        footer={
          <>
            <Button onClick={() => setStep("compare")} disabled={busy !== null}>
              Back
            </Button>
            <Button
              variant="destructive"
              loading={busy === "discard"}
              onClick={() => void run("discard", onDiscard)}
            >
              Discard
            </Button>
          </>
        }
      />
    );

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      width={960}
      title="Compare your unsaved changes"
      description={
        compared.same
          ? "Your changes read the same as the document now. Formatting may still differ."
          : "Lines only one version has are highlighted. Nothing here changes the document."
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => setStep("discard")} disabled={busy !== null}>
            Discard…
          </Button>
          <span className="flex-1" />
          <Button loading={busy === "copy"} onClick={() => void run("copy", () => onCopy(mine))}>
            Copy text
          </Button>
          <Button
            variant="primary"
            loading={busy === "apart"}
            disabled={busy !== null && busy !== "apart"}
            onClick={() => void run("apart", onSaveApart)}
          >
            Save as a separate draft
          </Button>
        </>
      }
    >
      <div className="grid max-h-[60vh] grid-cols-1 gap-3 overflow-y-auto md:grid-cols-2">
        <Side label={`Your changes, kept at ${when}`} lines={compared.mine} mark="mine" />
        <Side label="The document now" lines={compared.theirs} mark="theirs" />
      </div>
    </Dialog>
  );
}

function Side({
  label,
  lines,
  mark,
}: {
  label: string;
  lines: { text: string; changed: boolean }[];
  mark: "mine" | "theirs";
}) {
  const changedClass = mark === "mine" ? "bg-warn-soft" : "bg-accent-soft";
  return (
    <section aria-label={label} className="min-w-0 rounded-md border border-line">
      <h3 className="border-b border-line px-3 py-2 text-xs font-medium text-ink-2">{label}</h3>
      <ol className="px-3 py-2 font-[inherit] text-sm leading-6 text-ink">
        {lines.map((line, i) => (
          <li
            key={i}
            className={`min-h-6 whitespace-pre-wrap break-words ${line.changed ? `${changedClass} -mx-1 px-1` : ""}`}
          >
            {line.changed ? (
              <span className="sr-only">{mark === "mine" ? "Only yours: " : "Only now: "}</span>
            ) : null}
            {line.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
