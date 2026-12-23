"use client";

import { upgradeLegacyIndents, type DocJSON } from "@spector/core/docs";
import { EditorContent, useEditor } from "@tiptap/react";
import { useState } from "react";
import { BLOCKS, DOC_EXTENSIONS, TEXT } from "./doc-body";
import { Indent, setIndentTextWidth } from "./extensions/indent";
import { DocChips } from "./extensions/mention";
import { styleVariables, stylesOf } from "./extensions/styles";

/*
 * A version's text as the document draws it (version-history.tsx): the same schema and styles as the editor, read
 * only, pageless. Its chips are only text here: the history covers the page, so nothing opens from them.
 */
export default function VersionText({
  content,
  textWidth,
}: {
  content: DocJSON;
  textWidth: number;
}) {
  const [extensions] = useState(() => [
    ...DOC_EXTENSIONS,
    Indent.configure({ types: BLOCKS }),
    DocChips({ onOpen: () => undefined, items: () => [], render: () => ({}) }),
  ]);
  const editor = useEditor({
    extensions,
    content: upgradeLegacyIndents(content),
    editable: false,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: (state) => ({
        "aria-label": "Version text",
        "aria-readonly": "true",
        tabindex: "0",
        class: TEXT,
        style: styleVariables(stylesOf(state.doc)),
      }),
    },
    onCreate: ({ editor }) => setIndentTextWidth(editor, textWidth),
  });
  return <EditorContent editor={editor} data-version-text="" />;
}
