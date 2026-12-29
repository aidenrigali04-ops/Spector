"use client";

import { partyNames, type VariableValues } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import type { Ref } from "react";
import type { AgreementDetail } from "@/server/agreements/queries";
import { focusText } from "../docs/focus-next";
import { SelectionSpector, type SelectionControl } from "../docs/selection-spector";
import { usePhone } from "../docs/use-phone";
import { useShell } from "../shell/shell-context";
import { goToRead, putInReword } from "./reword-at";

export const USE_IT = "Use it";
const GOES_IN = "Goes into the text as your own edit. Undo takes it back.";
const READS = "Spector reads this agreement and its client's own records, never the firm's notes. Bring in a document with @.";
const UNSAVED = "Your latest changes aren't saved, so Spector can't read them. Try again in a moment.";

/** Spector on what's selected in a draft (AI in Agreements, part 1): the card Docs has, whose rewording goes in as the lawyer's own edit. */
export function RewordCard({
  agreement,
  values,
  editor,
  control,
  editing,
  readerId,
  settle,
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
}) {
  const { notify } = useShell();
  const phone = usePhone();
  const reads = { values, roles: partyNames(agreement.recipients) };
  return (
    <SelectionSpector
      editor={editor}
      docId={agreement.id}
      url={`/api/agreements/${agreement.id}/reword`}
      putIn={(into, pieces, spots) => putInReword(into, pieces, spots, reads)}
      acceptLabel={USE_IT}
      goesIn={GOES_IN}
      what="agreement"
      hint={READS}
      control={control}
      canRewrite={editing}
      onAsk={null}
      onWrite={null}
      // A phone's own menu for a selection is there: the toolbar has it too.
      quiet={phone || !editing}
      author={{ id: readerId, name: "" }}
      settle={async () => ((await settle()) ? null : UNSAVED)}
      onRead={() => {}}
      onGoTo={(link) => {
        if (editor && !goToRead(editor, link, reads)) notify("Those words aren't in the agreement's text now.");
      }}
      onReturn={() => editor && focusText(editor)}
    />
  );
}
