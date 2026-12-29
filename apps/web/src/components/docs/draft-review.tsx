"use client";

import { LANGUAGE, staysAsWas } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { Button } from "../ui";
import type { DraftProgress } from "./draft-panel";
import { draftedHere, keepDrafted, nextDrafted } from "./drafted";
import { draftedIn } from "./extensions/drafted";

/*
 * The band over a document that has something Spector wrote and nobody has read yet (Slice 8, Task 40): how much is
 * left, for everyone who opens it, and for whoever is editing, the way from one paragraph to the next and Keep. In one
 * with something to check, it says what. While a draft is on its way with its panel closed, it says how far that is.
 */

const count = (n: number) => `${n} ${n === 1 ? "paragraph" : "paragraphs"}`;

export interface DraftReviewProps {
  editor: Editor;
  canWrite: boolean;
  onGoTo: (spot: { from: number; to: number }) => void;
  /** This person's own draft, when it isn't finished and its panel is closed. */
  progress: DraftProgress | null;
  onOpenDraft: () => void;
}

export function DraftReview({ editor, canWrite, onGoTo, progress, onOpenDraft }: DraftReviewProps) {
  const { left, toCheck, here, translated } = useEditorState({
    editor,
    selector: ({ editor: now }) => {
      const all = now.isDestroyed ? [] : draftedIn(now.state);
      const at = all.length ? draftedHere(now) : null;
      return { left: all.length, toCheck: all.filter((b) => b.checks.length).length, here: at ? at.checks : null, translated: !now.isDestroyed && Boolean(now.state.doc.attrs[LANGUAGE]) };
    },
  });
  if (!left && !progress) return null;
  const off = here?.filter((c) => !staysAsWas(c)) ?? [];
  const next = () => {
    const block = nextDrafted(editor);
    if (block) onGoTo({ from: block.pos + 1, to: block.pos + 1 });
  };
  const keep = () => {
    const block = draftedHere(editor);
    if (block && keepDrafted(editor, [block])) next();
  };
  return (
    <section aria-label="Spector's draft" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-cta-line bg-cta-soft px-4 py-2 text-sm md:px-6">
      <p role="status" className="min-w-0 flex-1 text-ink">
        {progress?.name ? (
          `Spector is writing ${progress.name}, ${progress.at + 1} of ${progress.of}.`
        ) : progress ? (
          `This draft isn't finished: ${progress.at} of its ${progress.of} sections are done.`
        ) : here?.length && translated ? (
          here.some(staysAsWas) ? (
            <>
              This is as it was in the original, or part of it is. See whether it needs translating.
              {off.length ? (
                <>
                  {" "}
                  Check <span className="font-medium">{off.join(", ")}</span> against the original too.
                </>
              ) : null}
            </>
          ) : (
            <>
              Check <span className="font-medium">{here.join(", ")}</span> against the original. Spector translated this, and the two don&apos;t match there.
            </>
          )
        ) : here?.length ? (
          <>
            Check <span className="font-medium">{here.join(", ")}</span>. Spector wrote it, and nothing it was given says so.
          </>
        ) : (
          <>
            {translated ? `Spector translated ${count(left)} here that nobody has read yet.` : `Spector put ${count(left)} here that nobody has read yet.`}
            {toCheck ? ` ${toCheck === 1 ? "One has" : `${toCheck} have`} something to check.` : null}
          </>
        )}
      </p>
      {progress ? (
        <Button size="sm" variant="primary" onClick={onOpenDraft}>
          Open the draft
        </Button>
      ) : canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={here ? "secondary" : "primary"} onClick={next}>
            Next
          </Button>
          {here ? (
            <Button size="sm" variant="primary" onClick={keep}>
              Keep it
            </Button>
          ) : null}
          <Button size="sm" onClick={() => keepDrafted(editor, draftedIn(editor.state))}>
            Keep all
          </Button>
        </div>
      ) : null}
    </section>
  );
}
