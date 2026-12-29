"use client";

import { findsWords, listTime, parseSearch, SEARCH_HAS, SEARCH_IS, searchText, type SearchHas, type SearchIs, type SearchKey, type SearchPart } from "@spector/core/messages";
import { ChevronDown, Hash, Lock, MessageCircle, Search as SearchIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { Avatar, Badge, Button, Chip, Kbd, Segmented, TabPanel, Tabs } from "@/components/ui";
import { openDirect } from "@/server/messages/people-actions";
import type { Found, FoundChannel, FoundFile, FoundMessage, FoundPerson, Search, SearchSort, SearchTab } from "@/server/messages/search";
import { moreFound } from "@/server/messages/search-actions";
import { useGo } from "./connection";
import { FoundAnswerCard, useFoundAnswer } from "./found-answer";
import { useLeft, useLeftAt } from "./left";
import { FileRow, fileSize } from "./message-files";
import { PresenceDot, usePersonState } from "./presence";
import { searchHref, useSearch } from "./search-box";
import { useClock } from "./use-clock";
import { offline } from "./use-messages";
import { ViewFrame, When } from "./view-frame";

const TABS: { value: SearchTab; label: string; none: string }[] = [
  { value: "messages", label: "Messages", none: "No messages match." },
  { value: "files", label: "Files", none: "No files match." },
  { value: "channels", label: "Channels", none: "No channels by that name." },
  { value: "people", label: "People", none: "No one by that name." },
];
const FILTERS: { label: string; key: SearchKey; also?: SearchKey[] }[] = [
  { label: "From", key: "from" },
  { label: "In", key: "in" },
  { label: "Date", key: "during", also: ["before", "after", "on"] },
  { label: "Has", key: "has" },
];
/** The tabs whose results are messages, so the filters and the order matter to them. */
const narrows = (tab: SearchTab) => tab === "messages" || tab === "files";

export interface SearchScreenProps {
  /** The words in the box, which are the whole search. */
  text: string;
  tab: SearchTab;
  sort: SearchSort;
  result: Search;
  timeZone: string;
  now: string;
  /** Whoever is searching, when they can ask Spector to answer from what's found. */
  asker?: string | null;
}

/** What a search found, by tab: messages, files, channels and people. Each search starts over. */
export function SearchScreen(props: SearchScreenProps) {
  const { bfcacheId } = useRouter();
  const { open } = useSearch();
  const { text, result } = props;
  const key = `${bfcacheId}:${text}`;
  return (
    <ViewFrame
      key={key}
      title="Search"
      back
      field={
        <button
          type="button"
          onClick={() => open(text)}
          className="flex h-8 max-w-2xl min-w-0 flex-1 items-center gap-2 rounded-md border border-line-strong bg-paper px-2.5 text-left text-sm shadow-xs outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SearchIcon aria-hidden className="size-4 shrink-0 text-icon" />
          <span className={text ? "truncate text-ink" : "truncate text-muted"}>
            {text ? <span className="sr-only">Change the search: </span> : null}
            {text || "Search messages, files, channels and people"}
          </span>
          {/* A hint, not a part of the button's name. */}
          <span aria-hidden className="ml-auto max-md:hidden">
            <Kbd>⌘G</Kbd>
          </span>
        </button>
      }
    >
      {result.state === "found" ? (
        <Results {...props} first={result.found} />
      ) : (
        <p className="px-5 py-6 text-sm text-muted">Look for words, a “phrase in quotes”, or a name. Add from:, in:, has: or before: to narrow it down.</p>
      )}
    </ViewFrame>
  );
}

const keyOf = (tab: SearchTab, sort: SearchSort) => (narrows(tab) ? `${tab} ${sort}` : tab);
/** The page that came, after what there was: once each, though a message sent meanwhile moves the rest along. */
const joined = <T extends { id: string }>(had: readonly T[], more: readonly T[]): T[] => [...had, ...more.filter((x) => !had.some((h) => h.id === x.id))];

function Results({ text, tab: firstTab, sort: firstSort, first, timeZone, now: loadedAt, asker = null }: SearchScreenProps & { first: Found }) {
  const now = useClock(loadedAt);
  const [{ tab, sort }, setView] = useLeft(`search ${text}`, { tab: firstTab, sort: firstSort });
  const [held, setHeld] = useState<ReadonlyMap<string, Found>>(() => new Map([[keyOf(firstTab, firstSort), first]]));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const scroll = useLeftAt<HTMLDivElement>();
  /** The first of the results that just came, which takes the keyboard: the button that asked for them moves away. */
  const from = useRef<number | null>(null);
  const found = held.get(keyOf(tab, sort));
  useEffect(() => {
    if (from.current === null) return;
    list.current?.children[from.current]?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    from.current = null;
  }, [found]);

  const load = async (asked: SearchTab, order: SearchSort, skip: number) => {
    setBusy(true);
    setProblem(null);
    const r = await moreFound(text, asked, order, skip).catch(offline("Nothing more was found."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    if (r.data.state !== "found") return;
    const more = r.data.found;
    if (skip) from.current = skip;
    setHeld((all) => {
      const at = keyOf(asked, order);
      const had = skip ? all.get(at) : undefined;
      // They were let go of while more of them came.
      if (skip && !had) return all;
      return new Map(all).set(at, had ? { ...more, messages: joined(had.messages, more.messages), files: joined(had.files, more.files) } : more);
    });
  };
  const { onAgain } = useSearch();
  const lookAgain = useEffectEvent(() => {
    setHeld(new Map());
    void load(tab, sort, 0);
  });
  useEffect(() => onAgain(() => lookAgain()), [onAgain]);
  // Come back to on a tab that isn't the one the page was read for.
  const catchUp = useEffectEvent(() => {
    if (!held.has(keyOf(tab, sort))) void load(tab, sort, 0);
  });
  useEffect(() => {
    const soon = setTimeout(() => catchUp());
    return () => clearTimeout(soon);
  }, []);
  const show = (to: { tab?: SearchTab; sort?: SearchSort }) => {
    const next = { tab, sort, ...to };
    setView(next);
    setProblem(null);
    // The address says what's on screen, to copy or come back to, without reading the page again.
    window.history.replaceState(null, "", searchHref(text, next.tab, next.sort));
    if (!held.has(keyOf(next.tab, next.sort))) void load(next.tab, next.sort, 0);
  };

  const parts = parseSearch(text);
  const counts = (found ?? first).counts;
  const has = found ? found[tab].length : 0;
  const props = { timeZone, now };
  return (
    <Tabs<SearchTab>
      aria-label="What was found"
      value={tab}
      onValueChange={(to) => show({ tab: to })}
      className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-5"
      tabs={TABS.map(({ value, label }) => ({ value, label, count: counts[value] }))}
    >
      <TabPanel value={tab} className="flex min-h-0 flex-1 flex-col">
        <div {...scroll} className="min-h-0 flex-1 overflow-y-auto">
          {narrows(tab) ? <Filters text={text} parts={parts} tab={tab} sort={sort} onSort={(to) => show({ sort: to })} /> : null}
          {first.unknown.map((u) => (
            <p key={`${u.key}:${u.value}`} role="status" className="px-5 pt-3 text-sm text-muted">
              {u.key === "in" ? "No channel or conversation" : "No one"} here is named “{u.value}”.
            </p>
          ))}
          {tab === "messages" && asker && counts.messages && findsWords(parts) ? <Answer asker={asker} text={text} timeZone={timeZone} /> : null}
          {!found ? (
            <p role="status" className="px-5 py-6 text-sm text-muted">
              {problem ? null : "Searching…"}
            </p>
          ) : has ? (
            <ul ref={list} aria-label={TABS.find((t) => t.value === tab)!.label}>
              {tab === "messages" ? found.messages.map((m) => <MessageResult key={m.id} message={m} {...props} />) : null}
              {tab === "files" ? found.files.map((f) => <FileResult key={f.id} file={f} {...props} />) : null}
              {tab === "channels" ? found.channels.map((c) => <ChannelResult key={c.id} channel={c} />) : null}
              {tab === "people" ? found.people.map((p) => <PersonResult key={p.id} person={p} onProblem={setProblem} />) : null}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-muted">
              {TABS.find((t) => t.value === tab)!.none}
              {narrows(tab) && parts.length > 1 ? " Try fewer words, or take a filter away." : ""}
            </p>
          )}
          {problem ? (
            <p role="alert" className="flex items-center gap-2 px-5 py-3 text-sm text-danger">
              {problem}
              {found ? null : (
                <Button variant="link" size="sm" onClick={() => void load(tab, sort, 0)}>
                  Try again
                </Button>
              )}
            </p>
          ) : null}
          {found && narrows(tab) && has < counts[tab] ? (
            <div className="px-5 py-4">
              <Button loading={busy} onClick={() => void load(tab, sort, has)}>
                Show more
              </Button>
            </div>
          ) : null}
        </div>
      </TabPanel>
    </Tabs>
  );
}

/** Offers an answer from the messages found, and shows it above them. */
function Answer({ asker, text, timeZone }: { asker: string; text: string; timeZone: string }) {
  const answer = useFoundAnswer(asker, text);
  const ask = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex max-w-4xl flex-col gap-3 px-5 pt-3">
      <Button ref={ask} size="sm" className="self-start" onClick={() => void answer.ask()}>
        <SpectorMark size={14} />
        Answer from these messages
      </Button>
      <FoundAnswerCard answer={answer} timeZone={timeZone} onDone={() => ask.current?.focus()} />
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A modifier in words: "From: Rachel Torres", "Has a file", "Not in: #firm-general". */
function says({ key, value, not }: SearchPart): string {
  if (key === "has") return `Has ${SEARCH_HAS[value.toLowerCase() as SearchHas].toLowerCase()}`;
  if (key === "is") return SEARCH_IS[value.toLowerCase() as SearchIs];
  return `${not ? `Not ${key}` : capital(key!)}: ${value.replace(/^@/, "")}`;
}

/** What narrows the search, each to take away, and what else could; and the order when words say what's relevant. */
function Filters({ text, parts, tab, sort, onSort }: { text: string; parts: SearchPart[]; tab: SearchTab; sort: SearchSort; onSort: (to: SearchSort) => void }) {
  const go = useGo();
  const { open } = useSearch();
  const said = parts.filter((p) => p.key);
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-5 py-2.5">
      {said.map((p) => (
        <Chip key={searchText([p])} label={says(p)} onRemove={() => go(searchHref(searchText(parts.filter((x) => x !== p)), tab, sort))} />
      ))}
      {FILTERS.filter((f) => !said.some((p) => !p.not && (p.key === f.key || f.also?.includes(p.key!)))).map((f) => (
        <Button key={f.key} size="sm" onClick={() => open(`${text.trim()} ${f.key}:`.trim(), true)}>
          {f.label}
          <ChevronDown aria-hidden />
        </Button>
      ))}
      {parts.some((p) => !p.key && !p.not) ? (
        <Segmented<SearchSort>
          aria-label="Order"
          size="sm"
          className="ml-auto max-sm:ml-0"
          value={sort}
          onValueChange={onSort}
          options={[
            { value: "relevant", label: "Most relevant" },
            { value: "newest", label: "Newest" },
          ]}
        />
      ) : null}
    </div>
  );
}

/** Text with what matched in it marked. */
function Marked({ text, marks }: { text: string; marks: readonly [number, number][] }) {
  return (
    <>
      {marks.map(([from, to], i) => (
        <span key={from}>
          {text.slice(marks[i - 1]?.[1] ?? 0, from)}
          <mark className="rounded-xs bg-warn-soft text-inherit">{text.slice(from, to)}</mark>
        </span>
      ))}
      {text.slice(marks.at(-1)?.[1] ?? 0)}
    </>
  );
}

/** Where it was said, after a name. */
const inPlace = (where: string) => (where.startsWith("#") ? `in ${where}` : where === "You" ? "in your own messages" : `in messages with ${where}`);

interface ResultProps {
  timeZone: string;
  now: Date;
}

const ROW = "border-b border-line";
const LINK = "outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function MessageResult({ message: m, timeZone, now }: ResultProps & { message: FoundMessage }) {
  return (
    <li className={ROW}>
      <Link href={`/messages/${m.channelId}?m=${m.id}`} className={`flex gap-3 px-5 py-3 ${LINK}`}>
        <Avatar name={m.author} size="lg" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2 text-sm">
            <span className="max-w-3/5 shrink-0 truncate font-semibold text-ink">{m.author}</span>
            <span className="min-w-0 truncate text-muted">
              {m.inThread ? "in a thread " : ""}
              {inPlace(m.where)}
            </span>
            <span className="ml-auto shrink-0">
              <When at={m.at} now={now} timeZone={timeZone} />
            </span>
          </span>
          {m.line.text ? (
            <span className="line-clamp-3 text-[15px] text-ink-2 [overflow-wrap:anywhere]">
              <Marked {...m.line} />
            </span>
          ) : null}
          {m.files.length ? <span className="truncate text-sm text-muted">{m.files.join(", ")}</span> : null}
          {m.replies ? (
            <span className="text-xs font-medium text-cta-ink">
              {m.replies} {m.replies === 1 ? "reply" : "replies"}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function FileResult({ file: f, timeZone, now }: ResultProps & { file: FoundFile }) {
  return (
    <li className={`${ROW} flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5`}>
      <FileRow
        className="w-[34rem]"
        file={f}
        name={<Marked text={f.name} marks={f.marks} />}
        detail={`${f.by} ${inPlace(f.where)}, ${listTime(f.at, now, timeZone)}, ${fileSize(f.size)}`}
      />
      <Link href={`/messages/${f.channelId}?m=${f.messageId}`} className="rounded-sm text-sm text-cta-ink outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        Go to message
      </Link>
    </li>
  );
}

function ChannelResult({ channel: c }: { channel: FoundChannel }) {
  const Icon = c.kind === "private" ? Lock : Hash;
  return (
    <li className={ROW}>
      <Link href={`/messages/${c.id}`} className={`flex items-center gap-3 px-5 py-3 ${LINK}`}>
        <Icon aria-hidden className="size-4 shrink-0 text-icon" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium text-ink">
              <Marked text={c.name} marks={c.marks} />
            </span>
            {c.archived ? <Badge>Archived</Badge> : null}
          </span>
          {c.topic ? <span className="truncate text-sm text-muted">{c.topic}</span> : null}
        </span>
        <span className="shrink-0 text-sm text-muted">
          {c.members} {c.members === 1 ? "member" : "members"}
        </span>
      </Link>
    </li>
  );
}

function PersonResult({ person: p, onProblem }: { person: FoundPerson; onProblem: (problem: string | null) => void }) {
  const router = useRouter();
  const { state } = usePersonState(p.id);
  const [busy, setBusy] = useState(false);
  const write = async () => {
    setBusy(true);
    const r = await openDirect([p.id]).catch(offline("The conversation wasn’t opened."));
    setBusy(false);
    if (!r.ok) return onProblem(r.error);
    router.push(`/messages/${r.data}`);
    // The sidebar has it from now on.
    router.refresh();
  };
  return (
    <li className={`${ROW} flex items-center gap-3 px-5 py-2.5`}>
      <span className="relative shrink-0">
        <Avatar name={p.name} size="lg" />
        <PresenceDot state={state} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-paper" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px] font-medium text-ink">
          <Marked text={p.name} marks={p.marks} />
          <span className="sr-only">, {state}</span>
        </span>
        <span className="truncate text-sm text-muted">{[p.role, p.email].filter(Boolean).join(", ")}</span>
      </span>
      <Button size="sm" loading={busy} onClick={() => void write()} aria-label={`Message ${p.name}`}>
        <MessageCircle aria-hidden />
        Message
      </Button>
    </li>
  );
}
