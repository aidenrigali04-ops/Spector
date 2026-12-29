"use client";

import {
  changedAgo,
  daysInStage,
  DEFAULT_CARD_FIELDS,
  dueLabel,
  ENGAGEMENT_STATUSES,
  matterQueryToParams,
  REQUIRABLE_PROPERTIES,
  type MatterCardField,
  type MatterQuery,
  type RequirableProperty,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowRightLeft, Briefcase, CalendarCheck, Check, FileSignature, Landmark, ListTodo, X } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { NextStepButton } from "./next-step";
import { useKeptScroll } from "./kept-scroll";
import { moreCards, moveMatter, type MoveResult } from "@/app/(paper)/(app)/matters/actions";
import type { Board, BoardStage, Card } from "@/server/crm/board";
import { useShell } from "../shell/shell-context";
import { Avatar, Badge, Button, buttonClass, floating, IconButton, menuItem, menuLabel, Skeleton, Spinner, Tip } from "../ui";
import { rememberList } from "./list-memory";
import { RecordAnnouncer, useAnnounce, type PropertyChoices } from "./properties";
import { opensElsewhere, useIndexState } from "./record-index";
import { dateOnly } from "./record-parts";
import { RequiredDialog, type RequiredAsk } from "./required-dialog";
import { closesOrReopens, closingHref } from "@/lib/closing";
import { VIEW_ONLY } from "@/lib/view-only";
import { toRefusal, useOpenBlockers, type Refusal } from "./stage-track";

/*
 * Matters as HubSpot's deals board: a column for each stage of one pipeline, its cards longest-waiting
 * first. A card moves by dragging it to another column, from its Move menu (or m), or a stage at a time
 * with Shift+← and Shift+→. A move that will likely go through shows at once; one the database will
 * likely refuse (Open before the matter is ready, a stage that needs a property) waits for its answer,
 * so a refusal never flickers. A refusal says why on the card; a stage that only needs a property asks
 * for it. A click previews the matter; Enter opens its record.
 */

const BOARD_PAGE = 20;

/** A column as the board shows it: the server's first cards, those loaded since, and any moved in here. */
interface Shown {
  stage: BoardStage;
  count: number;
  cards: Card[];
  /** Where "Show more" goes on from: how many of the column's cards are shown in the server's order. */
  offset: number;
}

const LABEL = Object.fromEntries(REQUIRABLE_PROPERTIES.map((p) => [p.value, p.label.toLowerCase()])) as Record<RequirableProperty, string>;

/**
 * The columns to show. The server's first cards come first, then those loaded with "Show more"; a card
 * this person moved into a column past what's loaded is kept in view there, until a read includes it.
 */
function merge(board: Board, pages: Record<string, Card[]>, pinned: Record<string, Card[]>): Shown[] {
  const seen = new Set(board.columns.flatMap((c) => c.cards.map((k) => k.id)));
  const fresh = (list: Card[] = []) =>
    list.filter((k) => {
      if (seen.has(k.id)) return false;
      seen.add(k.id);
      return true;
    });
  const loaded = board.columns.map((c) => fresh(pages[c.stage.id]));
  return board.columns.map((c, i) => {
    const more = loaded[i]!;
    const moved = fresh(pinned[c.stage.id]);
    // At intake's ends nothing waits, so the latest comes first: a matter just moved there is it.
    const cards = c.stage.kind === "active" ? [...c.cards, ...more, ...moved] : [...moved, ...c.cards, ...more];
    return { stage: c.stage, count: c.count, cards, offset: c.cards.length + more.length };
  });
}

/** A card moved to another column, as it will likely be once the database has it: just arrived, not stalled. */
function placeCard(columns: Shown[], move: { id: string; to: string; at: string }): Shown[] {
  const from = columns.find((c) => c.cards.some((k) => k.id === move.id));
  if (!from || from.stage.id === move.to) return columns;
  const card = { ...from.cards.find((k) => k.id === move.id)!, enteredAt: move.at, stalled: false, nextStep: false };
  return columns.map((c) => {
    if (c === from) return { ...c, count: c.count - 1, cards: c.cards.filter((k) => k.id !== move.id) };
    if (c.stage.id !== move.to) return c;
    return { ...c, count: c.count + 1, cards: c.stage.kind === "active" ? [...c.cards, card] : [card, ...c.cards] };
  });
}

const focusTarget = (root: HTMLElement | null, id: string) => root?.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"] [data-card-focus]`) ?? null;

export function MattersBoard(props: { board: Board; now: string; timeZone: string; choices: PropertyChoices }) {
  return (
    <RecordAnnouncer>
      <BoardView {...props} />
    </RecordAnnouncer>
  );
}

function BoardView({ board, now, timeZone, choices }: { board: Board; now: string; timeZone: string; choices: PropertyChoices }) {
  const { query, pending: navigating } = useIndexState<MatterQuery>();
  const { preview, openRecord } = useShell();
  const announce = useAnnounce();
  const search = matterQueryToParams(query).toString();
  // The record's "Matters" link comes back to this board as it is now.
  useEffect(() => rememberList("matters", search ? `/matters?${search}` : "/matters"), [search]);

  const [pages, setPages] = useState<Record<string, Card[]>>({});
  const [pinned, setPinned] = useState<Record<string, Card[]>>({});
  const [notes, setNotes] = useState<Record<string, { what: Refusal; n: number }>>({});
  /** Cards whose moves wait for the database's answer before they show. */
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  const [ask, setAsk] = useState<(RequiredAsk & { card: Card; to: BoardStage }) | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ id: string; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [moving, startMove] = useTransition();
  const [, startMore] = useTransition();
  const root = useRef<HTMLElement>(null);
  // Back returns to where the board was scrolled across its stages (Task 45).
  useKeptScroll(root);
  /** The card the keyboard stays on while it moves between columns. */
  const keep = useRef<string | null>(null);
  /** A card the keyboard goes to once it's on the board: the first that "Show more" brought. */
  const focusNext = useRef<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const counter = useRef(0);

  const columns = useMemo(() => merge(board, pages, pinned), [board, pages, pinned]);
  const [shown, place] = useOptimistic(columns, placeCard);

  // A card that moved columns is a new element there, and the keyboard lost its place with the old one: it
  // follows the card. Only when lost: never away from a menu or a field the person went to since.
  useEffect(() => {
    const id = keep.current;
    if (!id) return;
    const active = document.activeElement;
    if (!active || active === document.body) focusTarget(root.current, id)?.focus();
    if (!moving) keep.current = null;
  });
  useEffect(() => {
    const id = focusNext.current;
    const link = id ? focusTarget(root.current, id) : null;
    if (!link) return;
    focusNext.current = null;
    link.focus();
  });

  const ids = shown.flatMap((c) => c.cards.map((k) => k.id));
  const tabStop = active && ids.includes(active) ? active : (ids[0] ?? null);
  const openId = preview.open && preview.tab === "record" && preview.record?.kind === "matter" ? preview.record.id : undefined;

  const previewCard = (card: Card) => openRecord({ kind: "matter", id: card.id, label: card.name });
  const note = (card: Card, what: Refusal) => setNotes((n) => ({ ...n, [card.id]: { what, n: ++counter.current } }));
  const dismiss = (id: string) =>
    setNotes((n) => {
      if (!(id in n)) return n;
      const rest = { ...n };
      delete rest[id];
      return rest;
    });

  /** The database has the card in `to` now: it stays in view there, and leaves wherever else it was loaded. */
  const settle = (card: Card, to: string, at = new Date().toISOString()) => {
    const arrived = { ...card, enteredAt: at, stalled: false };
    const without = (lists: Record<string, Card[]>) => Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.filter((c) => c.id !== card.id)]));
    setPages(without);
    setPinned((p) => {
      const rest = without(p);
      return { ...rest, [to]: [...(rest[to] ?? []), arrived] };
    });
  };

  const move = (card: Card, from: BoardStage, to: BoardStage, how: "drag" | "menu" | "key") => {
    if (from.id === to.id || inFlight.current.has(card.id)) return;
    dismiss(card.id);
    setActive(card.id);
    if (how !== "drag") keep.current = card.id;
    // As on the record: only a move that will likely go through shows before the answer. Closing an open matter, or
    // opening a closed one again, is a page of its own: the card says so and links there.
    const status = from.kind === "active" ? "intake" : from.kind;
    const elsewhere = board.pipeline.kind === "intake" && closesOrReopens({ status, openedOn: card.openedOn }, to.kind);
    const likely = !elsewhere && !(to.kind === "open" && card.blockers.length) && to.required.every((p) => card.filled.includes(p));
    const settled = () => setAsking((a) => (a.has(card.id) ? new Set([...a].filter((k) => k !== card.id)) : a));
    if (!likely) setAsking((a) => new Set(a).add(card.id));
    inFlight.current.add(card.id);
    startMove(async () => {
      if (likely) place({ id: card.id, to: to.id, at: new Date().toISOString() });
      let result: MoveResult;
      try {
        result = await moveMatter({ id: card.id, stageId: to.id, expectedStageId: from.id });
      } catch {
        result = { ok: false, reason: "failed" };
      }
      inFlight.current.delete(card.id);
      settled();
      if (result.ok) {
        settle(card, to.id);
        announce(`Moved ${card.name} to ${to.name}`);
      } else if (result.reason === "required") {
        setAsk({ key: ++counter.current, stage: { id: to.id, name: to.name }, missing: result.missing, expected: from.id, card, to });
      } else {
        // Moved by someone else first: it stays in view where it is now, past its column's first page if
        // that's where it sorts, and nowhere else, with the note on it.
        if (result.reason === "changed" && result.stage) settle(card, result.stage.id, result.at ?? undefined);
        note(card, toRefusal(result));
      }
    });
  };

  const more = (column: Shown, button: HTMLButtonElement) => {
    const hadFocus = document.activeElement === button;
    setLoading(column.stage.id);
    startMore(async () => {
      const result = await moreCards({ search, stageId: column.stage.id, offset: column.offset }).catch(() => ({ ok: false as const, reason: "failed" as const }));
      setLoading(null);
      if (!result.ok) {
        announce(`Couldn't load more of ${column.stage.name}. Try again.`);
        return;
      }
      setPages((p) => ({ ...p, [column.stage.id]: [...(p[column.stage.id] ?? []), ...result.cards] }));
      // The keyboard goes on to the first card it brought, which becomes the board's tab stop.
      const first = result.cards[0];
      if (hadFocus && first) {
        focusNext.current = first.id;
        setActive(first.id);
      }
      announce(`Showing ${Math.min(column.count, column.cards.length + result.cards.length)} of ${column.count} in ${column.stage.name}`);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (!target.matches("[data-card-focus]") || e.altKey || e.ctrlKey || e.metaKey) return;
    const id = target.closest<HTMLElement>("[data-card]")?.dataset.card;
    const col = shown.findIndex((c) => c.cards.some((k) => k.id === id));
    if (col < 0) return;
    const list = shown[col]!.cards;
    const row = list.findIndex((k) => k.id === id);
    const card = list[row]!;
    const go = (next: Card | undefined) => {
      e.preventDefault();
      if (!next) return;
      setActive(next.id);
      focusTarget(root.current, next.id)?.focus();
    };
    switch (e.key) {
      case "ArrowDown":
        return go(list[row + 1]);
      case "ArrowUp":
        return go(list[row - 1]);
      case "Home":
        return go(list[0]);
      case "End":
        return go(list.at(-1));
      case "ArrowLeft":
      case "ArrowRight": {
        const step = e.key === "ArrowLeft" ? -1 : 1;
        if (e.shiftKey) {
          e.preventDefault();
          const to = shown[col + step]?.stage;
          if (to) move(card, shown[col]!.stage, to, "key");
          return;
        }
        // The nearest card across: the same place in the next column that has any.
        for (let c = col + step; c >= 0 && c < shown.length; c += step) {
          const cards = shown[c]!.cards;
          if (cards.length) return go(cards[Math.min(row, cards.length - 1)]);
        }
        e.preventDefault();
        return;
      }
      case " ":
        e.preventDefault();
        return previewCard(card);
      case "m":
      case "M":
        if (e.shiftKey) return;
        e.preventDefault();
        setMenuFor(card.id);
        return;
    }
  };

  return (
    <>
      <section
        ref={root}
        aria-label={`${board.pipeline.name} board`}
        aria-busy={navigating || undefined}
        onKeyDown={onKeyDown}
        className={clsx(
          // On a phone a swipe lands on a whole column.
          "scroll-quiet flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto border-t border-line px-4 pt-3 pb-4 transition-opacity duration-[var(--dur-slow)] max-md:snap-x max-md:snap-mandatory max-md:scroll-px-4 md:px-6",
          navigating && "opacity-55",
        )}
      >
        {shown.map((column) => (
          <Column
            key={column.stage.id}
            column={column}
            dropping={over === column.stage.id && drag?.from !== column.stage.id}
            loading={loading === column.stage.id}
            onMore={(button) => more(column, button)}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== column.stage.id) setOver(column.stage.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === column.stage.id ? null : o));
            }}
            onDrop={(e) => {
              e.preventDefault();
              const dragged = drag;
              setDrag(null);
              setOver(null);
              if (!dragged) return;
              const from = shown.find((c) => c.stage.id === dragged.from);
              const card = from?.cards.find((k) => k.id === dragged.id);
              if (from && card) move(card, from.stage, column.stage, "drag");
            }}
          >
            {column.cards.map((card) => (
              <BoardCard
                key={card.id}
                card={card}
                fields={query.card ?? DEFAULT_CARD_FIELDS}
                stage={column.stage}
                stages={shown.map((c) => c.stage)}
                now={now}
                timeZone={timeZone}
                tabStop={tabStop === card.id}
                open={openId === card.id}
                dragging={drag?.id === card.id}
                asking={asking.has(card.id)}
                note={notes[card.id]}
                menuOpen={menuFor === card.id}
                onMenuOpen={(o) => setMenuFor(o ? card.id : null)}
                onFocus={() => setActive(card.id)}
                onPreview={() => previewCard(card)}
                onMove={(to) => move(card, column.stage, to, "menu")}
                onDismiss={() => dismiss(card.id)}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", card.name);
                  setDrag({ id: card.id, from: column.stage.id });
                }}
                onDragEnd={() => {
                  setDrag(null);
                  setOver(null);
                }}
                returnFocus={() => focusTarget(root.current, card.id)?.focus()}
              />
            ))}
          </Column>
        ))}
      </section>

      <RequiredDialog
        matter={{ id: ask?.card.id ?? "", name: ask?.card.name ?? "" }}
        ask={ask}
        choices={choices}
        returnTo={() => (ask ? focusTarget(root.current, ask.card.id) : null)}
        onAsk={(missing) => setAsk((a) => (a ? { ...a, missing } : a))}
        onClose={() => setAsk(null)}
        onMoved={(stage) => {
          if (ask) {
            settle(ask.card, ask.to.id);
            announce(`Moved ${ask.card.name} to ${stage}`);
          }
          setAsk(null);
        }}
        onRefused={(result) => {
          if (ask) {
            if (result.reason === "changed" && result.stage) settle(ask.card, result.stage.id, result.at ?? undefined);
            note(ask.card, toRefusal(result));
          }
          setAsk(null);
        }}
      />
    </>
  );
}

function Column({
  column,
  dropping,
  loading,
  onMore,
  onDragOver,
  onDragLeave,
  onDrop,
  children,
}: {
  column: Shown;
  dropping: boolean;
  loading: boolean;
  onMore: (button: HTMLButtonElement) => void;
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDragLeave: (e: React.DragEvent<HTMLElement>) => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
  children: React.ReactNode;
}) {
  const heading = useId();
  const left = Math.max(0, column.count - column.cards.length);
  // And each stage to where it was scrolled down.
  const cardsBox = useRef<HTMLDivElement>(null);
  useKeptScroll(cardsBox);
  return (
    <section
      aria-labelledby={heading}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={clsx(
        "flex w-64 shrink-0 snap-start flex-col rounded-md border transition-colors duration-[var(--dur-fast)]",
        dropping ? "border-dashed border-cta bg-cta-soft" : "border-transparent bg-desk",
      )}
    >
      <h2 id={heading} className="flex min-w-0 items-baseline gap-1.5 px-3 pt-2.5 pb-2 text-[13px] font-semibold text-ink">
        <span className="truncate">{column.stage.name}</span>
        <span className="text-xs font-normal text-muted tabular-nums"> {column.count}</span>
      </h2>
      <div ref={cardsBox} className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {column.cards.length ? (
          <ol className="flex flex-col gap-2">{children}</ol>
        ) : (
          <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-xs text-muted">No matters</p>
        )}
        {left ? (
          <Button size="sm" variant="ghost" className="mt-2 w-full" loading={loading} onClick={(e) => onMore(e.currentTarget)}>
            Show {Math.min(BOARD_PAGE, left)} more
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function BoardCard({
  card,
  fields,
  stage,
  stages,
  now,
  timeZone,
  tabStop,
  open,
  dragging,
  asking,
  note,
  menuOpen,
  onMenuOpen,
  onFocus,
  onPreview,
  onMove,
  onDismiss,
  onDragStart,
  onDragEnd,
  returnFocus,
}: {
  card: Card;
  /** What it shows besides its name and number: Card fields, up to four. */
  fields: readonly MatterCardField[];
  stage: BoardStage;
  stages: BoardStage[];
  now: string;
  timeZone: string;
  /** The card the board's one tab stop is on. */
  tabStop: boolean;
  open: boolean;
  dragging: boolean;
  asking: boolean;
  note: { what: Refusal; n: number } | undefined;
  menuOpen: boolean;
  onMenuOpen: (open: boolean) => void;
  onFocus: () => void;
  onPreview: () => void;
  onMove: (to: BoardStage) => void;
  onDismiss: () => void;
  onDragStart: (e: React.DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
  returnFocus: () => void;
}) {
  const details = useId();
  const at = new Date(now);
  const shows = (field: MatterCardField) => fields.includes(field);
  const due = card.nextTask?.dueAt ? dueLabel(new Date(card.nextTask.dueAt), at, timeZone) : null;
  return (
    <li
      data-card={card.id}
      data-open={open ? "true" : undefined}
      draggable={!asking}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-busy={asking || undefined}
      onClick={(e) => {
        // A click on the card itself, not on its link, button or note's controls, nor in its menu (a portal).
        if (!e.currentTarget.contains(e.target as Node) || (e.target as HTMLElement).closest("a, button")) return;
        onPreview();
      }}
      className={clsx(
        "group/card relative cursor-grab rounded-md border bg-card p-3 shadow-[0_1px_2px_rgb(14_20_34/0.06)] transition-[border-color,box-shadow,opacity] duration-[var(--dur-fast)] select-none active:cursor-grabbing",
        "has-[[data-card-focus]:focus-visible]:outline-2 has-[[data-card-focus]:focus-visible]:outline-offset-2 has-[[data-card-focus]:focus-visible]:outline-cta",
        open ? "border-cta ring-1 ring-cta" : "border-line hover:border-line-strong",
        dragging && "opacity-50",
      )}
    >
      <div className="flex items-start gap-2">
        <Link
          href={`/matters/${card.id}`}
          data-card-focus
          tabIndex={tabStop ? 0 : -1}
          draggable={false}
          aria-describedby={details}
          onFocus={onFocus}
          onClick={(e) => {
            // A click previews; Enter (a click with no pointer) and a new tab follow the link to the record.
            if (opensElsewhere(e) || e.detail === 0) return;
            e.preventDefault();
            onPreview();
          }}
          className="line-clamp-2 min-w-0 flex-1 rounded-sm text-sm leading-snug font-medium break-words text-ink outline-none hover:underline hover:underline-offset-2"
        >
          {card.name}
        </Link>
        {asking ? (
          <Spinner className="mt-0.5 size-3.5!" />
        ) : (
          <MoveMenu card={card} stage={stage} stages={stages} tabStop={tabStop} open={menuOpen} onOpenChange={onMenuOpen} onMove={onMove} returnFocus={returnFocus} />
        )}
      </div>
      <div id={details}>
        <p className="mt-0.5 truncate text-xs text-muted">
          <span className="tabular-nums">{card.number}</span>
          {shows("client") ? <> · {card.clientName}</> : null}
        </p>
        {shows("conflicts") && card.review !== null ? (
          <p className="mt-2">
            {/* A conflict search waits for a lawyer: a new search when a name joined after it ran, its hits to
                judge, or nothing found and only the clearing left. */}
            <Badge tone={card.stale || card.review ? "warn" : "blue"}>
              {card.stale ? "Search again" : card.review ? `Review ${card.review} ${card.review === 1 ? "hit" : "hits"}` : "Ready to clear"}
            </Badge>
          </p>
        ) : null}
        {shows("next_task") && card.nextTask ? (
          <p className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
            <ListTodo aria-hidden className="size-3.5 shrink-0 text-icon" />
            <span className="truncate">{card.nextTask.title}</span>
            {/* Spaces between the pieces, so a screen reader doesn't run them into one word. */}{" "}
            {due ? (
              <span className={clsx("ml-auto shrink-0 tabular-nums", due.overdue ? "font-medium text-warn" : "text-muted")}>
                <span aria-hidden>{shortDue(due.text)}</span> <span className="sr-only">{due.text}</span>
              </span>
            ) : null}
          </p>
        ) : null}
        {shows("practice") && card.practiceArea ? <CardLine icon={Briefcase} label="Practice area" value={card.practiceArea} /> : null}
        {shows("engagement") ? <CardLine icon={FileSignature} label="Engagement" value={ENGAGEMENT_LABEL[card.engagementStatus]} /> : null}
        {shows("jurisdiction") && card.jurisdiction ? <CardLine icon={Landmark} label="Jurisdiction" value={card.jurisdiction} /> : null}
        {shows("opened") && card.openedOn ? <CardLine icon={CalendarCheck} label="Opened" value={dateOnly(card.openedOn)} /> : null}
        {shows("lead") || card.stalled ? (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            {!shows("lead") ? (
              <span />
            ) : card.leadName ? (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
                <Avatar name={card.leadName} size="xs" />
                <span aria-hidden className="truncate">
                  {shortName(card.leadName)}
                </span>{" "}
                <span className="sr-only">Led by {card.leadName}</span>
              </span>
            ) : (
              <span className="text-xs text-muted">No lead attorney</span>
            )}{" "}
            {card.stalled ? (
              <span className="flex shrink-0 items-center gap-1.5">
                {card.nextStep ? <NextStepButton matterId={card.id} name={card.name} tabStop={tabStop} onOpen={onPreview} className="-my-1" /> : null}
                <StalledDays card={card} stage={stage} now={at} timeZone={timeZone} />
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      {note ? <CardNote key={note.n} what={note.what} card={card} timeZone={timeZone} onDismiss={onDismiss} /> : null}
    </li>
  );
}

const ENGAGEMENT_LABEL = Object.fromEntries(ENGAGEMENT_STATUSES.map((e) => [e.value, e.label])) as Record<Card["engagementStatus"], string>;

/** A card field as a line: its icon, and its name for a screen reader. */
function CardLine({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>; label: string; value: string }) {
  return (
    <p className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
      <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />
      <span className="sr-only">{label}: </span>
      <span className="truncate" title={value}>
        {value}
      </span>
    </p>
  );
}

/** "Rachel L.": a card is narrow. */
function shortName(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]}.` : (first ?? name);
}

/** "Dec 4", "Today", "Tomorrow": the day of "Due Dec 4" or "Overdue, due Dec 4". */
function shortDue(text: string): string {
  const day = text.replace(/^(Overdue, due|Due) /, "");
  return day.charAt(0).toUpperCase() + day.slice(1);
}

/** "12d" once it has sat in its stage past the stage's limit, with the whole of it for a screen reader. */
function StalledDays({ card, stage, now, timeZone }: { card: Card; stage: BoardStage; now: Date; timeZone: string }) {
  const days = daysInStage(card.enteredAt, now, timeZone);
  const limit = stage.stalledAfterDays ?? 0;
  const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return (
    <Tip label={`In ${stage.name} for ${plural(days)}. Matters stall in ${stage.name} after ${plural(limit)}.`} side="top">
      <span className="shrink-0 text-xs font-medium text-warn tabular-nums">
        <span aria-hidden>{days}d</span>{" "}
        <span className="sr-only">
          Stalled, {plural(days)} in {stage.name}
        </span>
      </span>
    </Tip>
  );
}

function MoveMenu({
  card,
  stage,
  stages,
  tabStop,
  open,
  onOpenChange,
  onMove,
  returnFocus,
}: {
  card: Card;
  stage: BoardStage;
  stages: BoardStage[];
  tabStop: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMove: (to: BoardStage) => void;
  returnFocus: () => void;
}) {
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={onOpenChange}>
      <Tip label="Move to…" shortcut="M" side="top">
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`Move ${card.name}`}
            tabIndex={tabStop ? 0 : -1}
            className="-my-0.5 -mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon opacity-0 transition-opacity duration-[var(--dur-fast)] group-hover/card:opacity-100 group-focus-within/card:opacity-100 hover:bg-surface-strong hover:text-ink focus-visible:opacity-100 data-[state=open]:bg-surface-strong data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100 [&>svg]:size-3.5"
          >
            <ArrowRightLeft aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "min-w-48")}
          onCloseAutoFocus={(e) => {
            // Back to the card, which may be in another column by now.
            e.preventDefault();
            returnFocus();
          }}
        >
          <DropdownMenu.Label className={menuLabel}>Move to</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={stage.id}
            onValueChange={(id) => {
              const to = stages.find((s) => s.id === id);
              if (to) onMove(to);
            }}
          >
            {stages.map((s) => (
              <DropdownMenu.RadioItem key={s.id} value={s.id} className={clsx(menuItem, "relative pr-2 pl-8")}>
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {s.name}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Why the card didn't move, on the card: what Open waits for, or who moved it first. */
function CardNote({ what, card, timeZone, onDismiss }: { what: Refusal; card: Card; timeZone: string; onDismiss: () => void }) {
  const ago = (at: string | null, seen: string) => (at ? ` ${changedAgo(new Date(at), new Date(seen), timeZone)}` : "");
  const missing = useOpenBlockers(card.blockers, what.reason === "not_ready" ? what.blockers : card.blockers);
  let tone: "warn" | "info" | "danger" = "info";
  let body: React.ReactNode;
  switch (what.reason) {
    case "not_ready":
      tone = "warn";
      body = (
        <>
          <p className="font-medium text-ink">Can&apos;t open yet.</p>
          {missing.length ? (
            // Lines, not a list: the column's list counts cards.
            <div className="mt-0.5 flex flex-col text-ink-2">
              {missing.includes("conflicts") ? <p>Conflicts aren&apos;t cleared.</p> : null}
              {missing.includes("engagement") ? <p>The engagement isn&apos;t signed.</p> : null}
            </div>
          ) : (
            <p className="mt-0.5 text-ink-2">Everything it needs is in place now: move it to Open again.</p>
          )}
          <Link href={`/matters/${card.id}`} className={clsx(buttonClass("link", "sm"), "mt-1")}>
            Open record
          </Link>
        </>
      );
      break;
    case "changed":
      body = (
        <p className="text-ink">
          {what.by ?? "Someone else"} moved it{what.stage ? ` to ${what.stage}` : ""}
          {ago(what.at, what.seen)}.
        </p>
      );
      break;
    case "taken":
      body = (
        <p className="text-ink">
          {what.by ?? "Someone else"} set the {LABEL[what.property]}
          {ago(what.at, what.seen)}, so the matter didn&apos;t move. Check it, then move it again.
        </p>
      );
      break;
    case "stale":
      body = <p className="text-ink">That stage changed while you were here. The board is up to date now.</p>;
      break;
    case "closing":
    case "reopening":
      body = (
        <>
          <p className="text-ink">{what.reason === "closing" ? "An open matter closes through its checklist." : "A closed matter opens again with a reason."}</p>
          <Link href={closingHref(card.id)} className={clsx(buttonClass("link", "sm"), "mt-1")}>
            {what.reason === "closing" ? "Go to the checklist" : "Go to its closing"}
          </Link>
        </>
      );
      break;
    case "view_only":
      body = <p className="text-ink">{VIEW_ONLY.matter}</p>;
      break;
    case "missing":
      tone = "danger";
      body = <p className="text-ink">This matter was deleted, or you no longer have access to it.</p>;
      break;
    case "failed":
      tone = "danger";
      body = <p className="text-ink">Couldn&apos;t move the matter. Try again.</p>;
      break;
  }
  return (
    <div
      role="alert"
      className={clsx(
        "mt-2.5 flex cursor-auto items-start gap-1.5 rounded-md border py-1.5 pr-1 pl-2.5 text-xs select-text animate-fade",
        tone === "warn" ? "border-warn-line bg-warn-soft" : tone === "danger" ? "border-[#f3c6cf] bg-danger-soft" : "border-line bg-surface",
      )}
    >
      <div className="min-w-0 flex-1">{body}</div>
      <IconButton label="Dismiss" size="xs" onClick={onDismiss}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}

/** The board's shape while it loads: the intake pipeline's six columns. */
export function MatterBoardSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 gap-3 overflow-hidden border-t border-line px-4 pt-3 pb-4 md:px-6">
      <span role="status" className="sr-only">
        Loading
      </span>
      {[3, 2, 3, 3, 4, 4].map((cards, i) => (
        <div key={i} className="flex w-64 shrink-0 flex-col gap-2 rounded-md bg-desk p-2">
          <Skeleton className="mx-1 mt-1 mb-1 h-4 w-28" />
          {Array.from({ length: cards }, (_, j) => (
            <Skeleton key={j} className="h-24" />
          ))}
        </div>
      ))}
    </div>
  );
}
