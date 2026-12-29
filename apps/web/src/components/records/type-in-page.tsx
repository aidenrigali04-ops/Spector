"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { typeInPage } from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { Button, Field, Textarea } from "@/components/ui";

/**
 * Typing in what a page says that nobody could read (Case Review). It stays on the page once the text is saved, to say
 * so: by then the page has its text and the checking of it beside this.
 */
export function TypeInPage({ pageId, pageNo, revision, unread, against }: { pageId: string; pageNo: number; revision: number; /** The page still has no text. */ unread: boolean; against: "image" | "original" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Canceling puts focus back on the button that opened the form; saving, on the line that says it's saved.
  const opener = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLParagraphElement>(null);
  const wasTyping = useRef(false);
  useEffect(() => {
    if (wasTyping.current && !typing) (saved ? done : opener).current?.focus();
    wasTyping.current = typing;
  }, [typing, saved]);

  function save() {
    setProblem(null);
    start(async () => {
      const r = await typeInPage({ pageId, revision, text });
      if (!r.ok) return setProblem(r.message);
      setSaved(true);
      setTyping(false);
      router.refresh();
    });
  }

  if (saved) {
    return (
      <p ref={done} tabIndex={-1} role="status" className="text-sm text-ink-2 focus:outline-none">
        Saved. Search, chat and reviews now use this text, and say that a person typed it.
      </p>
    );
  }
  if (!unread) return null;
  if (!typing) {
    return (
      <Button ref={opener} size="sm" variant="secondary" className="self-start" onClick={() => setTyping(true)}>
        Type in what it says
      </Button>
    );
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field
        label={`What page ${pageNo} says`}
        hint={`Copy the words from the ${against === "image" ? "page image" : "original"}. Wherever they're quoted, it says a person typed them. Your name and the date are kept.`}
      >
        {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={10} autoFocus value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <p role="alert" className="text-sm text-danger empty:hidden">
        {problem}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending || !text.trim()}>
          Save the text
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setTyping(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
