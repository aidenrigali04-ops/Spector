"use client";

import { partyNames, type VariableValues } from "@spector/core/agreements";
import type { RewrittenPiece } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { ComponentProps, Ref } from "react";
import type { AgreementDetail } from "@/server/agreements/queries";
import { focusText } from "../docs/focus-next";
import { SelectionSpector, type SelectionControl } from "../docs/selection-spector";
import { usePhone } from "../docs/use-phone";
import { useShell } from "../shell/shell-context";
import { GOES_IN, GONE, UNSAVED, USE_IT } from "./card-words";
import { goToRead, putInReword } from "./reword-at";

const READS = "Spector reads this agreement and its client's own records, never the firm's notes. Bring in a document with @.";

/** Spector on what's selected in a draft (AI in Agreements, part 1): the card Docs has, whose rewording goes in as the lawyer's own edit. */
export function RewordCard({
  agreement,
  values,
  editor,
  control,
  editing,
  readerId,
  settle,
  onWrite = null,
  onPut,
  onAway,
}: {
  agreement: Pick<AgreementDetail, "id" | "recipients">;
  values: VariableValues;
  editor: Editor | null;
  control: Ref<SelectionControl>;
  /** The text can be changed and saved now: not in its preview, nor once someone else's save or its sending stopped this one's. */
  editing: boolean;
  readerId: string;
  /** Saves what's typed: false when it couldn't be. */
  settle: () => Promise<boolean>;
  /** Hands a request for new text after what's selected to the card for that; null where that's off. */
  onWrite?: ComponentProps<typeof SelectionSpector>["onWrite"];
  /** The changes that just went into the text from it. */
  onPut?: (pieces: readonly RewrittenPiece[]) => void;
  /** It was closed, or what it had went in. */
  onAway?: () => void;
}) {
  const { notify } = useShell();
  const phone = usePhone();
  const reads = { values, roles: partyNames(agreement.recipients) };
  return (
    <SelectionSpector
      editor={editor}
      docId={agreement.id}
      url={`/api/agreements/${agreement.id}/reword`}
      putIn={(into, pieces, spots) => {
        const went = putInReword(into, pieces, spots, reads);
        if (went) onPut?.(pieces);
        return went;
      }}
      acceptLabel={USE_IT}
      goesIn={GOES_IN}
      what="agreement"
      hint={READS}
      control={control}
      canRewrite={editing}
      onAsk={null}
      onWrite={onWrite}
      // A phone's own menu for a selection is there: the toolbar has it too.
      quiet={phone || !editing}
      author={{ id: readerId, name: "" }}
      settle={async () => ((await settle()) ? null : UNSAVED)}
      onRead={() => {}}
      onGoTo={(link) => {
        if (editor && !goToRead(editor, link, reads)) notify(GONE);
      }}
      onReturn={() => {
        onAway?.();
        if (editor) focusText(editor);
      }}
    />
  );
}
