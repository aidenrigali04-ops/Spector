"use client";

import { BookmarkPlus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { chatById, clientById, type Chat, type ContextRef, type Message } from "@/lib/sample-data";
import { Composer, type ComposerMessage } from "../composer/composer";
import { useShell } from "../shell/shell-context";
import { MessageList } from "./messages";

let messageCounter = 0;

/** Your message, then the honest "not connected" reply, until the shell has a model behind it. */
export function localExchange({ text, refs }: ComposerMessage): Message[] {
  messageCounter += 1;
  return [
    { id: `local-u${messageCounter}`, role: "user", text, refs },
    { id: `local-a${messageCounter}`, role: "assistant", offline: true },
  ];
}

/** A conversation: its messages, the composer under them, and its work in the preview. */
export function ChatView({ chatId }: { chatId: string }) {
  const chat = chatById(chatId)!;
  const { setChat } = useShell();

  useEffect(() => {
    setChat(chat);
    return () => setChat(undefined);
  }, [chat, setChat]);

  const contextRefs: ContextRef[] = [
    ...(chat.clientId ? [{ kind: "client" as const, id: chat.clientId, label: clientById(chat.clientId)?.name ?? "" }] : []),
  ];

  return <Thread chat={chat} draftKey={`chat:${chat.id}`} initial={chat.messages} contextRefs={contextRefs} />;
}

export function Thread({
  chat,
  draftKey,
  initial,
  contextRefs,
}: {
  chat?: Chat;
  draftKey: string;
  initial: Message[];
  contextRefs: ContextRef[];
}) {
  const [messages, setMessages] = useState<Message[]>(initial);
  const [seed, setSeed] = useState<{ text: string; key: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const grew = useRef(false);

  useLayoutEffect(() => {
    if (!grew.current) return;
    grew.current = false;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = (m: ComposerMessage) => {
    grew.current = true;
    setMessages((prev) => [...prev, ...localExchange(m)]);
  };

  const prompt = useCallback((text: string) => setSeed({ text, key: Date.now() }), []);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[var(--thread-w)] flex-col gap-7 px-4 pt-4 pb-10 md:px-6">
          <MessageList messages={messages} chat={chat} onPrompt={prompt} />
          <div ref={endRef} />
        </div>
        {chat?.clientId ? <SaveSelection clientId={chat.clientId} container={scrollRef} /> : null}
      </div>
      <div className="shrink-0 px-4 pb-4 md:px-6">
        <div className="mx-auto flex max-w-[var(--thread-w)] justify-center">
          <Composer
            key={seed?.key ?? "composer"}
            draftKey={draftKey}
            placement="thread"
            initialRefs={contextRefs}
            seed={seed?.text}
            onSubmit={send}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Select text in an answer and a small "Save to Acme" button appears above it. Saved text
 * becomes client context: Specter uses it in every chat about that client, and the lawyer
 * can remove it from the client's record or by asking ("forget Acme's old fee").
 */
function SaveSelection({ clientId, container }: { clientId: string; container: React.RefObject<HTMLDivElement | null> }) {
  const { saveToClient, notify } = useShell();
  const client = clientById(clientId);
  const [pick, setPick] = useState<{ text: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const read = () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (!sel || sel.isCollapsed || text.length < 8) return setPick(null);
      const anchor = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
      // Only answers: your own messages and the composer aren't context.
      if (!anchor?.closest("[data-answer]") || !container.current?.contains(anchor)) return setPick(null);
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setPick({ text, x: rect.left + rect.width / 2, y: rect.top });
    };
    const clear = () => setPick(null);
    const scroller = container.current;
    document.addEventListener("selectionchange", read);
    scroller?.addEventListener("scroll", clear, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", read);
      scroller?.removeEventListener("scroll", clear);
    };
  }, [container]);

  if (!pick || !client) return null;

  return (
    <button
      type="button"
      // Keep the selection while clicking.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        saveToClient(client.id, pick.text);
        window.getSelection()?.removeAllRanges();
        setPick(null);
        notify(`Saved to ${client.short}. Specter will use it in future chats about ${client.short}.`);
      }}
      style={{ left: pick.x, top: pick.y - 8 }}
      className="fixed z-[var(--z-overlay)] flex h-8 -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-sm font-medium text-ink shadow-float animate-rise hover:bg-surface [&>svg]:size-4"
    >
      <BookmarkPlus aria-hidden className="text-cta" />
      Save to {client.short}
    </button>
  );
}
