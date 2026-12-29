"use client";

import type { VariableValues } from "@spector/core/agreements";
import { partyNames } from "@spector/core/agreements";
import type { Editor } from "@tiptap/core";
import { useMemo, type Ref } from "react";
import type { AgreementDetail } from "@/server/agreements/queries";
import { focusText } from "../docs/focus-next";
import { HelpMeWrite, type WriteControl, type WriteInto, type WriteWords } from "../docs/help-me-write";
import { usePhone } from "../docs/use-phone";
import { useShell } from "../shell/shell-context";
import { GONE, GOES_IN, UNSAVED, USE_IT } from "./card-words";
import { goToRead } from "./reword-at";
import { IN_AN_AGREEMENT } from "./write-at";

export const WRITE_A_CLAUSE = "Write a clause";
const WORDS: WriteWords = {
  title: WRITE_A_CLAUSE,
  what: "agreement",
  accept: USE_IT,
  goesIn: GOES_IN,
  hint: "Your clause library comes first. Spector also reads this agreement and its client's own records, never the firm's notes. Bring in a document with @.",
  placeholder: "Say what it should cover, like “what happens if we disagree about fees”",
};

/** A clause for a draft (AI in Agreements, part 2): the card Docs has, which here offers the library's own first, and whose text goes in as the lawyer's own edit. */
export function WriteCard({
  agreement,
  values,
  editor,
  control,
  editing,
  settle,
  onPut,
  onAway,
}: {
  agreement: Pick<AgreementDetail, "id" | "recipients">;
  values: VariableValues;
  editor: Editor | null;
  control: Ref<WriteControl>;
  /** The text can be changed and saved now. */
  editing: boolean;
  /** Saves what's typed: false when it couldn't be. */
  settle: () => Promise<boolean>;
  /** What just went into the text from it. */
  onPut?: (writing: Parameters<WriteInto["putIn"]>[1]) => void;
  /** It was closed, or what it had went in. */
  onAway?: () => void;
}) {
  const { notify } = useShell();
  const phone = usePhone();
  const into = useMemo<WriteInto>(
    () => ({
      ...IN_AN_AGREEMENT,
      putIn: (into, writing, at) => {
        const went = IN_AN_AGREEMENT.putIn(into, writing, at);
        if (went) onPut?.(writing);
        return went;
      },
    }),
    [onPut],
  );
  return (
    <HelpMeWrite
      editor={editor}
      docId={agreement.id}
      url={`/api/agreements/${agreement.id}/write`}
      into={into}
      words={WORDS}
      control={control}
      canWrite={editing}
      quiet={phone}
      settle={async () => ((await settle()) ? null : UNSAVED)}
      onRead={() => {}}
      onGoTo={(link) => {
        if (editor && !goToRead(editor, link, { values, roles: partyNames(agreement.recipients) })) notify(GONE);
      }}
      onReturn={() => {
        onAway?.();
        if (editor) focusText(editor);
      }}
    />
  );
}
