"use client";

import type { DocJSON } from "@spector/core/docs";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { clsx } from "clsx";
import { AlignCenter, AlignLeft, AlignRight, Bold, Check, Highlighter, Italic, List, ListOrdered, MessageSquarePlus, Redo2, Sparkles, Strikethrough, Underline, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { Avatar, Badge, Button, buttonClass, IconButton, Select, Textarea } from "@/components/ui";
import { scrollWithin } from "@/lib/scroll-within";
import { ME, memberName } from "./data/people";
import { CASE_FILE } from "./data/case-file";
import { nearDate } from "./dates";
import { PdfPages } from "./doc-view";
import { marksKey, PageMarks, type PageMark } from "./marks";
import { docText, replaceText } from "./markup";
import { matterName, newId, patch, useDemo } from "./store";
import type { Doc, Suggestion } from "./types";
import { Missing, TRY, textLink, useDemoShell } from "./ui";

const PAGE = clsx(
  "prose-legal min-h-[60vh] outline-none [&>*+*]:mt-3",
  "[&_h1]:text-[1.5em] [&_h1]:leading-tight [&_h1]:font-semibold [&_h2]:mt-6! [&_h2]:text-[1.1em] [&_h2]:font-semibold [&_h3]:font-semibold",
  "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li+li]:mt-1.5 [&_mark]:bg-[#fff2a8] [&_mark]:text-[#0a0e18] [&_strong]:font-semibold",
);

export default function DocScreen({ id }: { id: string }) {
  const d = useDemo();
  const doc = d.docs.find((x) => x.id === id);
  if (!doc) return <Missing what="document" href={`${TRY}/docs`} back="Back to Docs" />;
  return doc.pdf ? <Filing doc={doc} pdf={doc.pdf} /> : <DocEditor key={doc.id} doc={doc} />;
}

/** A PDF that arrived from outside: read, asked about and downloaded, never edited. */
function Filing({ doc, pdf }: { doc: Doc; pdf: NonNullable<Doc["pdf"]> }) {
  const d = useDemo();
  const { ask } = useDemoShell();
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-[var(--z-sticky)] flex flex-wrap items-center gap-3 border-b border-line bg-paper px-4 py-3 md:px-6">
        <Link href={`${TRY}/docs`} aria-label="Back to Docs" className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
          <ProductLogo product="docs" size={26} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{doc.title}</h1>
          <p className="truncate text-muted">
            {matterName(d, doc.matter)}, {pdf.pages.length} pages
          </p>
        </div>
        <Badge tone="blue">Received</Badge>
        <a href={pdf.href} download={pdf.name} className={buttonClass("secondary")}>
          Download PDF
        </a>
        <Button variant="primary" onClick={() => ask(CASE_FILE.prompt, true)}>
          <Sparkles aria-hidden /> Ask Spector
        </Button>
      </div>
      <div className="flex flex-1 justify-center bg-desk px-3 py-6 md:px-6">
        <div className="w-full max-w-[816px]">
          <PdfPages pages={pdf.pages} wide />
        </div>
      </div>
    </div>
  );
}

function DocEditor({ doc }: { doc: Doc }) {
  const d = useDemo();
  const { notify, ask } = useDemoShell();
  const [title, setTitle] = useState(doc.title);
  const [note, setNote] = useState<string | null>(null);
  const openComments = doc.comments.filter((c) => !c.done);
  const marks = useMemo<PageMark[]>(
    () => [
      ...doc.suggestions.map((s) => ({ id: s.id, text: s.find, kind: "suggestion" as const })),
      ...doc.comments.filter((c) => !c.done && c.quote).map((c) => ({ id: c.id, text: c.quote, kind: "comment" as const })),
    ],
    [doc.suggestions, doc.comments],
  );

  const editor = useEditor({
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), Highlight, TextAlign.configure({ types: ["heading", "paragraph"] }), PageMarks],
    content: doc.body,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps: { attributes: { class: PAGE, role: "textbox", "aria-multiline": "true", "aria-label": "Document text" } },
    onUpdate: ({ editor }) => patch("docs", doc.id, { body: editor.getJSON() as DocJSON, updated: d.today }),
  });
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(marksKey, marks));
  }, [editor, marks]);

  const showMark = (markId: string) => {
    const el = editor?.view.dom.querySelector<HTMLElement>(`[data-mark="${markId}"]`);
    scrollWithin(el, { block: "center", behavior: "smooth" });
  };
  const rename = () => {
    const next = title.trim() || "Untitled document";
    setTitle(next);
    if (next !== doc.title) patch("docs", doc.id, { title: next });
  };
  const settle = (s: Suggestion, accept: boolean) => {
    const before = editor?.getJSON() as DocJSON;
    const rest = doc.suggestions.filter((x) => x.id !== s.id);
    if (accept) {
      const body = replaceText(before, s.find, s.replace);
      if (!body) {
        notify("Those words aren’t in the document any more", { tone: "info" });
        return;
      }
      patch("docs", doc.id, { suggestions: rest, body, updated: d.today });
      editor?.commands.setContent(body, { emitUpdate: false });
    } else patch("docs", doc.id, { suggestions: rest });
    notify(accept ? "Edit accepted" : "Edit turned down", {
      undo: {
        run: async () => {
          patch("docs", doc.id, { suggestions: doc.suggestions, body: before });
          if (editor && !editor.isDestroyed) editor.commands.setContent(before, { emitUpdate: false });
          return true;
        },
        done: "Put back",
      },
    });
  };
  const addComment = () => {
    const { from, to } = editor!.state.selection;
    setNote(from === to ? "" : editor!.state.doc.textBetween(from, to, " ").slice(0, 160));
  };

  const words = docText(doc.body).split(/\s+/).filter(Boolean).length;
  const question = QUESTIONS[doc.id];
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-[var(--z-sticky)] border-b border-line bg-paper">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-3 md:px-6">
          <Link href={`${TRY}/docs`} aria-label="Back to Docs" className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
            <ProductLogo product="docs" size={26} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="sr-only">{doc.title}</h1>
            <input
              aria-label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="-ml-1.5 w-full max-w-[560px] truncate rounded-sm px-1.5 py-0.5 text-lg font-semibold outline-none hover:bg-surface focus:bg-paper focus:shadow-focus"
            />
            <p className="flex flex-wrap items-center gap-x-2 text-muted">
              {doc.matter ? (
                <Link href={`${TRY}/matters/${doc.matter}`} className={clsx(textLink, "inline-flex min-h-6 items-center hover:text-ink")}>
                  {matterName(d, doc.matter)}
                </Link>
              ) : (
                "Not filed"
              )}
              <span>{words} words</span>
              <span className="hidden sm:inline">Saved in this tab</span>
            </p>
          </div>
          <Select
            aria-label="Status"
            className="w-32!"
            value={doc.status}
            onValueChange={(v) => patch("docs", doc.id, { status: v as Doc["status"] })}
            options={(["Draft", "In review", "Final", "Received"] as const).map((v) => ({ value: v, label: v }))}
          />
          {question ? (
            <Button onClick={() => ask(question)}>
              <Sparkles aria-hidden /> Ask Spector
            </Button>
          ) : null}
        </div>
        {editor ? <Toolbar editor={editor} onComment={addComment} /> : <div className="h-11" />}
      </div>

      <div className="flex flex-1 flex-col items-center gap-6 bg-desk px-3 py-6 md:px-6 xl:flex-row xl:items-start xl:justify-center">
        <div className="w-full max-w-[816px] bg-paper px-6 py-10 shadow-xs ring-1 ring-line md:px-20 md:py-16">
          <EditorContent editor={editor} />
        </div>
        {doc.suggestions.length + openComments.length > 0 || note !== null ? (
          <aside aria-label="Edits and comments" className="flex w-full max-w-[816px] flex-col gap-3 xl:sticky xl:top-32 xl:w-[300px]">
            {doc.suggestions.length > 0 ? (
              <h2 className="flex items-center gap-2 font-medium">
                <Sparkles aria-hidden className="size-4 text-cta" /> Suggested edits <span className="text-muted">{doc.suggestions.length}</span>
              </h2>
            ) : null}
            {doc.suggestions.map((s) => (
              <Note key={s.id} onOpen={() => showMark(s.id)}>
                <p className="font-serif text-[14px] leading-snug text-muted line-through">{s.find}</p>
                <p className="mt-1.5 font-serif text-[14px] leading-snug text-ink">{s.replace}</p>
                <p className="mt-2 text-ink-2">{s.why}</p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="primary" onClick={() => settle(s, true)}>
                    <Check aria-hidden /> Accept
                  </Button>
                  <Button size="sm" onClick={() => settle(s, false)}>
                    <X aria-hidden /> Turn down
                  </Button>
                </div>
              </Note>
            ))}
            {openComments.length > 0 || note !== null ? <h2 className="pt-2 font-medium">Comments</h2> : null}
            {note !== null ? (
              <NewComment
                quote={note}
                onCancel={() => setNote(null)}
                onAdd={(text) => {
                  patch("docs", doc.id, (x) => ({ comments: [...x.comments, { id: newId("c"), by: ME, on: d.today, quote: note, text }] }));
                  setNote(null);
                }}
              />
            ) : null}
            {openComments.map((c) => (
              <Note key={c.id} onOpen={() => showMark(c.id)}>
                <p className="flex items-center gap-2">
                  <Avatar name={memberName(c.by)} size="sm" />
                  <span className="font-medium">{memberName(c.by)}</span>
                  <span className="text-muted">{nearDate(c.on, d.today)}</span>
                </p>
                {c.quote ? <p className="mt-2 border-l-2 border-warn-line pl-2 font-serif text-[14px] text-ink-2">{c.quote}</p> : null}
                <p className="mt-2 text-ink">{c.text}</p>
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    patch("docs", doc.id, (x) => ({ comments: x.comments.map((y) => (y.id === c.id ? { ...y, done: true } : y)) }));
                    notify("Comment resolved");
                  }}
                >
                  Resolve
                </Button>
              </Note>
            ))}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

/** The recorded question a document answers best. */
const QUESTIONS: Record<string, string> = {
  pier4lease: "What are the risks in the Pier 4 lease?",
  opposition: "Check the citations in our opposition brief",
  separation: "What’s wrong with Halden’s separation offer?",
  consentmemo: "Which Northgate contracts need consent?",
  quaysidenda: "Is the Quayside NDA fair to Tidewater?",
  supply: "Did we give Coastline proper notice?",
  termsheet: "What does Fathom get to approve?",
};

function Note({ children, onOpen }: { children: ReactNode; onOpen: () => void }) {
  return (
    <div className="rounded-lg bg-paper p-4 shadow-xs ring-1 ring-line" onPointerDown={onOpen}>
      {children}
    </div>
  );
}

function NewComment({ quote, onAdd, onCancel }: { quote: string; onAdd: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <form
      className="rounded-lg bg-paper p-4 shadow-raise ring-1 ring-cta-line"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onAdd(text.trim());
      }}
    >
      {quote ? <p className="mb-2 border-l-2 border-warn-line pl-2 font-serif text-[14px] text-ink-2">{quote}</p> : null}
      <Textarea ref={box} aria-label="Comment" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={!text.trim()}>
          Comment
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Toolbar({ editor, onComment }: { editor: Editor; onComment: () => void }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      highlight: e.isActive("highlight"),
      bullets: e.isActive("bulletList"),
      numbers: e.isActive("orderedList"),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      style: e.isActive("heading", { level: 1 }) ? "1" : e.isActive("heading", { level: 2 }) ? "2" : e.isActive("heading", { level: 3 }) ? "3" : "0",
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const tool = (label: string, icon: ReactNode, act: () => void, pressed?: boolean, disabled?: boolean) => (
    <IconButton label={label} size="sm" aria-pressed={pressed} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={act} className={clsx(pressed && "bg-cta-soft! text-cta-ink!")}>
      {icon}
    </IconButton>
  );
  const gap = <span aria-hidden className="mx-1.5 h-5 w-px shrink-0 bg-line-strong" />;
  return (
    <div role="toolbar" aria-label="Formatting" className="scroll-quiet flex h-11 items-center gap-0.5 overflow-x-auto px-3 md:px-5">
      {tool("Undo", <Undo2 />, () => run().undo().run(), undefined, !on.undo)}
      {tool("Redo", <Redo2 />, () => run().redo().run(), undefined, !on.redo)}
      {gap}
      <Select
        aria-label="Text style"
        className="w-32!"
        value={on.style}
        onValueChange={(v) => (v === "0" ? run().setParagraph().run() : run().setHeading({ level: Number(v) as 1 | 2 | 3 }).run())}
        options={[{ value: "0", label: "Normal text" }, { value: "1", label: "Title" }, { value: "2", label: "Heading" }, { value: "3", label: "Subheading" }]}
      />
      {gap}
      {tool("Bold", <Bold />, () => run().toggleBold().run(), on.bold)}
      {tool("Italic", <Italic />, () => run().toggleItalic().run(), on.italic)}
      {tool("Underline", <Underline />, () => run().toggleUnderline().run(), on.underline)}
      {tool("Strikethrough", <Strikethrough />, () => run().toggleStrike().run(), on.strike)}
      {tool("Highlight", <Highlighter />, () => run().toggleHighlight().run(), on.highlight)}
      {gap}
      {tool("Align left", <AlignLeft />, () => run().setTextAlign("left").run(), !on.center && !on.right)}
      {tool("Center", <AlignCenter />, () => run().setTextAlign("center").run(), on.center)}
      {tool("Align right", <AlignRight />, () => run().setTextAlign("right").run(), on.right)}
      {gap}
      {tool("Bulleted list", <List />, () => run().toggleBulletList().run(), on.bullets)}
      {tool("Numbered list", <ListOrdered />, () => run().toggleOrderedList().run(), on.numbers)}
      {gap}
      {tool("Add a comment", <MessageSquarePlus />, onComment)}
    </div>
  );
}
