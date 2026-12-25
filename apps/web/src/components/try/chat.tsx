"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AgreementAbout } from "@/components/composer/composer-parts";
import { SmartComposer } from "@/components/composer/smart/smart-composer";
import { ChatColumn } from "@/components/shell/chat-column";
import { ASKING_HEADING } from "@/components/shell/first-run";
import type { NamedRead } from "@/lib/smart/sent";
import { scrollWithin } from "@/lib/scroll-within";
import type { Recorded } from "./answers";
import { TurnView } from "./chat-turn";
import { CASE_FILE, CASE_PAGES } from "./data/case-file";
import { StartAgreement } from "./new-agreement";
import { citeOf } from "./office";
import { NowYours } from "./own-work";
import { PassagePanel, PassageSheet, useOpened } from "./passage";
import { askedOf, asTyped, checkAsked, examplesOf, keptOf } from "./sentence";
import { useDemo } from "./store";
import { addTurn, settled, useWriting } from "./turns";
import type { Asked, Chat } from "./types";
import { lineLink, Missing, TRY, useDemoShell } from "./ui";
import { useOffice } from "./use-office";

const ANSWERS_NOTE = "Recorded answers about a sample firm. Not legal advice.";
const CASE_PDF = { name: CASE_FILE.name, text: CASE_PAGES.join("\n\n") };

/** What a box starts with: the case PDF, and the documents the chat read last. */
interface Holds {
  file: boolean;
  reads: readonly NamedRead[];
}
const sameHolds = (a: Holds, b: Holds) => a.file === b.file && a.reads.length === b.reads.length && a.reads.every((r, i) => r.id === b.reads[i]!.id && r.part === b.reads[i]!.part);

/** The product's own question box, asking the sample firm. Whatever it would have sent to the server is answered here. */
function QuestionBox({ onAsk, holds, first = false, busy = false, onStop }: { onAsk: (asked: Asked) => void; holds: Holds; /** The opening page: the case is attached and the first question written. */ first?: boolean; busy?: boolean; onStop?: () => void }) {
  const d = useDemo();
  const router = useRouter();
  const smart = useOffice();
  const { own } = useDemoShell();
  const [about, setAbout] = useState<AgreementAbout | null>(null);
  const examples = useMemo(() => examplesOf(d), [d]);
  return (
    <>
      <SmartComposer
        firstRun={first}
        initialText={first ? CASE_FILE.prompt : undefined}
        onStart={async (input) => (onAsk(checkAsked(input, d)), true)}
        starting={busy}
        running={false}
        onStop={() => undefined}
        chat={{
          smart,
          sample: { examples, onOwnFile: () => own("docs"), cite: citeOf },
          onAsk: async (ask) => (onAsk(askedOf(ask)), true),
          onStartAgreement: (asked) => (asked ? setAbout(asked) : router.push(`${TRY}/agreements`)),
          initialDocument: holds.file ? CASE_PDF : null,
          initialReads: holds.reads,
          reads: !first,
          answering: busy,
          onStopAnswer: onStop,
        }}
      />
      {about ? <StartAgreement template={null} about={about} onClose={() => setAbout(null)} /> : null}
    </>
  );
}

export function DemoHome() {
  const { ask } = useDemoShell();
  const { opened, open, close } = useOpened();
  const [box, setBox] = useState(0);
  const sent = useRef(false);
  // This page is kept, out of sight, once its question has gone. New chat starts with the case again; words that weren't sent stay.
  useEffect(
    () => () => {
      if (sent.current) setBox((n) => n + 1);
      sent.current = false;
    },
    [],
  );
  return (
    <div className="flex h-full flex-col">
      <PassageSheet opened={opened} onClose={close} />
      <ChatColumn
        empty
        steady
        intro={
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="text-3xl font-semibold text-balance">{ASKING_HEADING}</h1>
            <p className="max-w-[62ch] text-base text-balance text-muted">
              You’re Dana Okafor, a partner at this sample firm. The other side wants your client’s case thrown out, and{" "}
              <button type="button" onClick={() => open({ doc: CASE_FILE.doc, quote: null })} className={`${lineLink} cursor-pointer text-ink`}>
                their motion
              </button>{" "}
              is attached.
            </p>
          </div>
        }
        composer={
          <QuestionBox
            key={box}
            first
            holds={{ file: true, reads: [] }}
            onAsk={(asked) => {
              sent.current = true;
              ask(asked);
            }}
          />
        }
        below={<p className="text-center text-xs text-muted">{ANSWERS_NOTE}</p>}
      />
    </div>
  );
}

export function DemoChat({ id }: { id: string }) {
  const d = useDemo();
  const chat = d.chats.find((c) => c.id === id);
  if (!chat) return <Missing what="chat" href={TRY} back="Start a new chat" />;
  return <Conversation key={chat.id} chat={chat} />;
}

function Conversation({ chat }: { chat: Chat }) {
  const d = useDemo();
  const { opened, open, close } = useOpened();
  const { now, busy, stop, again } = useWriting(chat);
  const latest = useRef<HTMLDivElement>(null);
  const count = chat.turns.length;
  const last = chat.turns[count - 1]!;
  const seen = useMemo(() => new Set(chat.turns.flatMap(({ said }) => (said.form === "note" ? [] : [said.id]))), [chat.turns]);
  const [box, setBox] = useState(() => ({ key: 0, holds: keptOf(last) }));

  // A new question, and then its answer, come to the top of the chat, so reading starts at the beginning. A chat that
  // is opened again stays where it was left.
  const shown = useRef("");
  useEffect(() => {
    const at = `${count} ${now.looking}`;
    if (shown.current === at) return;
    shown.current = at;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollWithin(latest.current, { block: "start", behavior: still ? "auto" : "smooth" });
  }, [count, now.looking]);

  const next = useCallback(
    (r: Recorded) => {
      const before = keptOf(last);
      const asked = asTyped(r.ask, d, before.reads, before.file || r.file === true);
      addTurn(chat.id, asked);
      // The box goes on holding what was read last. One that holds it already is left alone, with whatever is typed in it.
      const holds = keptOf(asked);
      if (!sameHolds(before, holds)) setBox((b) => ({ key: b.key + 1, holds }));
    },
    [chat.id, d, last],
  );

  return (
    <div className="flex h-full min-h-0">
      <h1 className="sr-only">{chat.title}</h1>
      <ChatColumn
        empty={false}
        className="min-w-0"
        composer={<QuestionBox key={box.key} holds={box.holds} busy={busy} onStop={stop} onAsk={(asked) => addTurn(chat.id, asked)} />}
        notice={<p className="px-3 text-xs text-muted">{ANSWERS_NOTE}</p>}
      >
        {chat.turns.map((t, i) => (
          <TurnView
            key={t.id}
            anchor={t === last ? latest : undefined}
            turn={t}
            now={t === last ? now : settled(t)}
            first={i === 0}
            roomy={t === last && i > 0}
            seen={seen}
            onNext={t === last && !busy ? next : undefined}
            onAgain={t === last ? again : undefined}
            onOpen={open}
            after={
              t === last && count >= 3 && !busy ? (
                <NowYours step="docs" action="Ask about your own case">
                  You’ve seen how Spector answers. Bring in a case of yours and ask it the same things.
                </NowYours>
              ) : null
            }
          />
        ))}
      </ChatColumn>
      <PassagePanel opened={opened} onClose={close} />
    </div>
  );
}
