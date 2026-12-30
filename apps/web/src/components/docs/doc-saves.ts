import { DOC_SCHEMA } from "@spector/core/docs";
import { keptKey, keptPrefix, textKeeper, type KeptText } from "./doc-keep";
import { hideSaveAlert, showSaveAlert, type SaveAlert } from "./save-alerts";

/*
 * Every document's unsaved text, kept for the tab rather than for the editor on screen. Next keeps a
 * page hidden for Back and later drops it, and a hidden page runs nothing; so what isn't saved, the
 * saving and the guard against closing the tab live here, one entry per document, whatever page is
 * on screen:
 *
 * - Saves go one at a time, each naming the revision the last one made, after a pause in typing (at
 *   most 5 seconds into a burst), and when the editor goes: another page of the app, another tab,
 *   closing.
 * - A save that fails keeps its text and tries again by itself (sooner at first, then every 15
 *   seconds), when the connection comes back, on the next change and on Retry. While the browser is
 *   offline it says Offline. A refusal that sending the same text again would get again (malformed,
 *   too large) doesn't try again by itself: only the next change, the connection coming back, or
 *   Retry do. Signed out says so, and tries again when the tab is shown again (signed in elsewhere).
 * - What can't be saved yet (offline, the server down, signed out, refused) is kept in the browser
 *   too (doc-keep.ts), bound to the person, their firm, the document and the revision it was typed
 *   on, so a tab closed before it saves loses nothing. An editor opened later offers it back to
 *   restore while its revision is still the document's; once someone has saved over it, as a
 *   conflict to compare, copy, save as a separate draft or discard (keptCopy). It's let go only once
 *   saved, or discarded.
 * - While anything isn't saved, the browser asks before the tab closes or reloads.
 * - If a document's save fails while its editor isn't on screen, a notice says so wherever the person
 *   is, with Open, which goes back to the document and its unsaved text.
 * - A save refused because someone saved since ("stale"), because someone else is editing ("locked"),
 *   because the document went to the trash ("removed"), or because it's gone for this person (deleted,
 *   or their access removed: "gone") stops saving and keeps the text for the person to copy, or to
 *   save after Restore. Reloading keeps it in the browser, where the reloaded editor offers it as a
 *   conflict. A gone document's text is let go once its editor leaves the screen: there's no
 *   document to go back to.
 * - A save refused because this person was made a viewer or commenter while it was open ("view_only") stops too: the
 *   text stays to copy, and in the browser, which offers it back once they can edit again.
 * - Every save says the document schema this build knows (DOC_SCHEMA). Refused because the server's is newer
 *   ("outdated": the tab was left open on an older build), it stops too, with the text kept in the browser: the
 *   person is told to reload for the new version, leaving doesn't ask, and the text is offered back.
 * - A save whose answer was lost may have landed: its attempt is remembered, and when the next save
 *   is refused for a newer revision made by that very attempt, the editor carries on from it.
 */

/** Where a document's text stands. */
export type SaveStatus =
  | "saved"
  | "saving"
  | "unsaved"
  | "error"
  | "offline"
  | "signed_out"
  | "stale"
  | "locked"
  | "removed"
  | "outdated"
  | "view_only"
  | "gone";

/**
 * Refused, with the text kept in the browser for the editor a reload opens: to compare, after Restore to save, or to
 * restore once this person can edit again.
 */
const KEPT_ON_RELOAD = new Set<SaveStatus>(["stale", "locked", "removed", "view_only"]);
/** Not saved, and not saving by itself until something changes: the connection, a sign-in, Retry. */
const WAITING_FOR_CHANCE = new Set<SaveStatus>(["error", "offline", "signed_out"]);
/** Saving stopped for good: the text stays to copy (or, in the trash, to save after Restore). */
const STOPPED = new Set<SaveStatus>(["stale", "locked", "removed", "outdated", "view_only", "gone"]);
/** Whether saving has stopped for good: the editor can't be edited, and holds no lease. */
export const savingStopped = (status: SaveStatus) => STOPPED.has(status);
/** The statuses a notice raises for while the editor isn't on screen. */
const ALERTED = new Set<SaveStatus>([
  "error",
  "offline",
  "signed_out",
  "stale",
  "locked",
  "removed",
  "outdated",
  "view_only",
]);

/** The document as the editor has it: ProseMirror's node, read as JSON only when it's sent. */
export interface Snapshot {
  toJSON(): unknown;
}

/** Who saved the newer revision a save was refused for, and when; or who is editing (no time). */
export interface Newer {
  by: string | null;
  at: string | null;
}

/** Why a document is gone for this person: it isn't there for them (deleted, or behind a wall), or access was refused. */
export type GoneBecause = "missing" | "forbidden";

/**
 * Text kept in this browser that an opening editor offers: to restore, typed on the revision the document is at (or
 * on an older one that this person's own lost save brought up to it); or a conflict, typed on a revision someone has
 * since saved over, to compare, copy, save apart or discard, never to put back.
 */
export type KeptFind =
  | { kind: "restore"; key: string; text: KeptText }
  | { kind: "conflict"; key: string; text: KeptText };

type Answer =
  | { saved: true }
  | { stale: Newer }
  | { locked: string | null }
  | { removed: true }
  | { gone: GoneBecause }
  | { outdated: true }
  | { viewOnly: true }
  | { signedOut: true }
  /** Worth trying again (the connection, the server), or not until the text changes. */
  | { failed: "retry" | "final"; tooLarge?: true };

const DELAY_MS = 800;
const MAX_WAIT_MS = 5000;
/** How long a failed save waits before trying again, by how many have failed in a row. */
const RETRY_MS = [1000, 2000, 4000, 8000, 15_000];
/** A browser lets a request outlive its page only when it's small. */
const KEEPALIVE_MAX = 60_000;
/** The save route's refusals that the same text, sent again, would get again. */
const REFUSED = new Set([400, 413]);

/** Whether the browser says it has no connection. */
const browserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

export class DocSaves {
  readonly id: string;
  /** For the notice: the title as the editor last showed it. */
  title: string;
  /** The revision the last save made (or the document was read at): the next save names it. */
  revision: number;
  status: SaveStatus = "saved";
  newer: Newer | null = null;
  /** The last save was refused as too long (413): its own message, and no Retry, which would get the same. */
  tooLarge = false;
  /** Why it's gone, when it is. */
  goneBecause: GoneBecause | null = null;
  /** Outdated: what was typed is kept in the browser, where the page this one reloads into finds it. */
  keptForReload = false;

  /** Changed and not sent yet. */
  private waiting: Snapshot | null = null;
  /** On its way. */
  private sending: Snapshot | null = null;
  /** Refused (stale or removed): not saved, kept for the person. */
  private kept: Snapshot | null = null;
  /** The last text saved from this tab: what an editor made again shows if the page it read is older. */
  private lastSaved: { snapshot: Snapshot; revision: number } | null = null;
  /** Attempts whose answer never came: any of them may have landed. */
  private lost = new Map<string, Snapshot>();
  private since = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private running: Promise<void> | null = null;
  private stopped = false;
  private onScreen = 0;
  private listeners = new Set<() => void>();
  /** The save on its way, to call off on Reload. */
  private inflight: AbortController | null = null;
  /** The attempt of the save on its way, if one is. */
  private sendingAttempt: string | null = null;
  /** Where this tab keeps this person's unsaved text of it in the browser. */
  private readonly keptAt: string;
  /** Where every tab of this person keeps theirs. */
  private readonly keptUnder: string;
  private readonly person: string;
  private readonly firm: string;
  /** The attempt that made the revision the page read: a lost save of this person's own, if it's one of theirs. */
  private readonly readSaveId: string | null;
  /** Kept entries of other tabs restored here: let go once this tab's text saves. */
  private adopted = new Set<string>();

  constructor(doc: {
    id: string;
    revision: number;
    title: string;
    person?: string;
    firm?: string;
    saveId?: string | null;
  }) {
    this.id = doc.id;
    this.revision = doc.revision;
    this.title = doc.title;
    this.person = doc.person ?? "";
    this.firm = doc.firm ?? "";
    this.readSaveId = doc.saveId ?? null;
    this.keptUnder = keptPrefix(this.person, doc.id);
    this.keptAt = keptKey(this.person, doc.id, newAttempt());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getStatus = () => this.status;

  /** The title as the editor shows it now, for a notice raised while it's elsewhere. */
  retitle = (title: string) => {
    if (title === this.title) return;
    this.title = title;
    changed(this);
  };

  /** Whether something typed isn't saved: waiting, on its way, failed, or refused. */
  dirty = () => this.waiting !== null || this.sending !== null || this.kept !== null;

  /** Whether the browser asks before the tab closes or reloads: not for text the next page finds again. */
  asksBeforeLeaving = () => this.dirty() && !this.keptForReload;

  /**
   * What an editor made now should show instead of the page it read: text that isn't saved, or text
   * saved here since that page was read. Null when the page is current.
   */
  resumeFrom = (pageRevision: number): Snapshot | null => {
    const unsaved = this.waiting ?? this.kept ?? this.sending;
    if (unsaved) return unsaved;
    if (this.lastSaved && this.lastSaved.revision > pageRevision) return this.lastSaved.snapshot;
    this.adopt(pageRevision);
    return null;
  };

  /**
   * The page read a newer revision than any saved here (another tab saved, say): it's the one the
   * next save names, unless something here isn't saved, which that save then finds out about.
   */
  adopt = (pageRevision: number) => {
    if (pageRevision <= this.revision || this.dirty()) return false;
    this.revision = pageRevision;
    this.lastSaved = null;
    return true;
  };

  /** The content changed: it saves when typing pauses, and at the latest 5 seconds into a burst. */
  change = (snapshot: Snapshot) => {
    if (this.stopped) {
      // Typed in the moment before the editor reads only: what the reload offers back has it too.
      if (this.status === "outdated" || this.status === "view_only") {
        this.kept = snapshot;
        void this.keepInBrowser(snapshot);
      }
      return;
    }
    const now = Date.now();
    if (!this.waiting) this.since = now;
    this.waiting = snapshot;
    this.clearTimer();
    const wait = Math.max(0, Math.min(DELAY_MS, this.since + MAX_WAIT_MS - now));
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, wait);
    // Offline (or signed out) it stays said as that while typing, rather than flickering to Saving.
    if (browserOffline()) this.set("offline");
    else if (this.status === "signed_out") this.set("signed_out");
    else this.set(this.sending ? "saving" : "unsaved");
  };

  /** Saves what's waiting now, after the save in flight. Resolves once nothing is left, or saving failed or stopped. */
  flush = async () => {
    while (this.running) await this.running;
    this.clearTimer();
    this.clearRetry();
    if (!this.waiting || this.stopped) return;
    const run = this.drain();
    this.running = run;
    try {
      await run;
    } finally {
      if (this.running === run) this.running = null;
      changed(this);
    }
  };

  /**
   * Forgets what isn't saved and stops saving, so leaving doesn't ask: before a reload that replaces it. A save
   * already on its way comes to nothing here, whatever it's answered.
   */
  discard = () => {
    // Refused for someone else's newer text, or the trash: the browser's copy stays for the next editor to offer.
    const offerAgain = this.kept !== null && KEPT_ON_RELOAD.has(this.status);
    this.clearTimer();
    this.clearRetry();
    this.waiting = null;
    this.kept = null;
    this.stopped = true;
    this.inflight?.abort();
    if (!offerAgain) void this.forgetKept();
    entries.delete(this.id);
    changed(this);
  };

  /**
   * The text kept in this browser that an editor opening now offers, the newest first: to restore, while nothing
   * here is waiting to save; else a conflict. Never this tab's own (it has it already), never another person's,
   * firm's or document's, and never deleted for being older: text a lost save of this person's put in the document
   * is let go as saved, and anything else typed on an older revision is a conflict.
   */
  keptCopy = async (): Promise<KeptFind | null> => {
    const all = await textKeeper().readAll(this.keptUnder);
    const restore: KeptFind[] = [];
    const conflict: KeptFind[] = [];
    for (const { key, text } of all) {
      if (key === this.keptAt || !this.bound(text)) continue;
      const own = this.readSaveId !== null;
      if (own && text.sentAs?.includes(this.readSaveId!)) {
        // Its own lost save made this revision: it's saved.
        await textKeeper().forget(key);
        continue;
      }
      // Kept by a newer build than this one: it may hold what this one can't show, so this build neither puts it
      // back nor saves it apart; it stays for the newer build to offer.
      if ((text.schema ?? 0) > DOC_SCHEMA) continue;
      const current =
        text.revision === this.revision ||
        (own && text.revision < this.revision && text.attempts?.includes(this.readSaveId!));
      if (current)
        restore.push({ kind: "restore", key, text: { ...text, revision: this.revision } });
      else if (text.revision <= this.revision) conflict.push({ kind: "conflict", key, text });
    }
    const newest = (a: KeptFind, b: KeptFind) => b.text.at - a.text.at;
    if (restore.length && !this.dirty()) return restore.sort(newest)[0]!;
    return conflict.sort(newest)[0] ?? null;
  };

  /** Whether kept text is this person's, of this firm and this document (builds before these were kept: by its key). */
  private bound(text: KeptText) {
    const doc = (text.content as { type?: unknown } | null)?.type === "doc";
    return (
      doc &&
      (text.person === undefined || text.person === this.person) &&
      (text.firm === undefined || text.firm === this.firm) &&
      (text.doc === undefined || text.doc === this.id)
    );
  }

  /** Kept text of another tab, restored here: it's let go once this tab's text saves, not before. */
  adoptKept = (key: string) => {
    if (key !== this.keptAt) this.adopted.add(key);
  };

  /** Lets go of one kept text: discarded, or saved apart as its own draft. */
  forgetKeptAt = (key: string) => textKeeper().forget(key);

  /** Lets go of this tab's text kept in this browser, and what it restored (saved, discarded, or nowhere to save it). */
  forgetKept = async () => {
    const adopted = [...this.adopted];
    this.adopted.clear();
    await Promise.all([this.keptAt, ...adopted].map((key) => textKeeper().forget(key)));
  };

  /** Keeps the text in this browser; whether it outlives the page. */
  private keepInBrowser(snapshot: Snapshot): Promise<boolean> {
    const lost = [...this.lost];
    return textKeeper().keep(this.keptAt, {
      revision: this.revision,
      schema: DOC_SCHEMA,
      content: snapshot.toJSON(),
      at: Date.now(),
      person: this.person,
      firm: this.firm,
      doc: this.id,
      attempts: lost.map(([attempt]) => attempt),
      sentAs: lost.filter(([, sent]) => sent === snapshot).map(([attempt]) => attempt),
    });
  }

  /**
   * This build is older than the document: text came that it can't show (an editor handed over from a newer build).
   * Nothing more is saved from it.
   */
  outdate = () => {
    if (this.stopped) return;
    this.clearTimer();
    this.clearRetry();
    this.stopped = true;
    // The text on its way too: its answer comes to nothing now, so it's kept with what's waiting.
    const text = this.waiting ?? this.sending;
    // The save on its way may still land: its attempt is kept with the text, so after a reload a revision it made
    // is known as this tab's own, not someone else's.
    if (this.sending && this.sendingAttempt) this.lost.set(this.sendingAttempt, this.sending);
    if (text) {
      this.kept = text;
      this.waiting = null;
      void this.keepInBrowser(text).then((lasts) => {
        if (this.kept !== text) return;
        this.keptForReload = lasts;
        changed(this);
      });
    }
    this.set("outdated");
  };

  /** Saving again after a removal was undone (Restore): what was kept goes first. */
  resume = () => {
    if (this.status !== "removed") return;
    this.stopped = false;
    this.waiting = this.kept;
    this.kept = null;
    this.set(this.waiting ? "unsaved" : "saved");
    void this.flush();
  };

  /** An editor shows this document. Returns what to call when it goes (another page, hidden, gone). */
  attach = () => {
    this.onScreen += 1;
    // Its notice, if it had one, is on screen now as the editor's own status.
    hideSaveAlert(this.id);
    // Something failed while it was away: try again now that it's back.
    if (WAITING_FOR_CHANCE.has(this.status)) void this.flush();
    return () => {
      this.onScreen -= 1;
      // Gone for this person: there's no document to go back to, so what was typed goes with the editor.
      if (this.status === "gone" && this.onScreen === 0) {
        this.kept = null;
        changed(this);
        return;
      }
      // Leaving: save on the way out. A failure from here on shows wherever the person is.
      void this.flush();
      changed(this);
    };
  };

  get visible() {
    return this.onScreen > 0;
  }

  private set(status: SaveStatus) {
    if (status !== this.status) {
      this.status = status;
      for (const listener of this.listeners) listener();
    }
    changed(this);
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private clearRetry() {
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  /** Saves what's waiting, one save after another, until nothing is left or a newer change is still settling. */
  private async drain() {
    while (this.waiting && !this.stopped && this.timer === undefined) {
      const snapshot = this.waiting;
      this.waiting = null;
      this.sending = snapshot;
      this.set("saving");
      const answer = await this.send(snapshot);
      this.sending = null;
      // Discarded (Reload) while it was on its way: whatever the answer, nothing is kept or tried again.
      if (this.stopped) return;
      if ("saved" in answer) {
        this.failures = 0;
        this.tooLarge = false;
        this.lastSaved = { snapshot, revision: this.revision };
        continue;
      }
      if (
        "stale" in answer ||
        "locked" in answer ||
        "removed" in answer ||
        "viewOnly" in answer ||
        "gone" in answer
      ) {
        // Nothing more is saved; what wasn't is kept until it's discarded or, after Restore, saved.
        this.stopped = true;
        this.kept = this.waiting ?? snapshot;
        this.waiting = null;
        this.clearTimer();
        this.newer =
          "stale" in answer
            ? answer.stale
            : "locked" in answer
              ? { by: answer.locked, at: null }
              : null;
        this.goneBecause = "gone" in answer ? answer.gone : null;
        // Kept in the browser, where a reload offers it to compare (or, after Restore, to put back); a document
        // that's gone has nowhere to go back to.
        if ("gone" in answer) void this.forgetKept();
        else void this.keepInBrowser(this.kept);
        this.set(
          "stale" in answer
            ? "stale"
            : "locked" in answer
              ? "locked"
              : "removed" in answer
                ? "removed"
                : "viewOnly" in answer
                  ? "view_only"
                  : "gone",
        );
        return;
      }
      if ("outdated" in answer) {
        // Kept in the browser before it's said, with what's typed meanwhile: a reload offers it back.
        this.waiting ??= snapshot;
        let kept: Snapshot;
        let lasts: boolean;
        do {
          kept = this.waiting;
          lasts = await this.keepInBrowser(kept);
        } while (this.waiting !== kept && this.waiting !== null && !this.stopped);
        if (this.stopped) return;
        this.stopped = true;
        this.kept = kept;
        this.waiting = null;
        this.clearTimer();
        this.keptForReload = lasts;
        this.set("outdated");
        return;
      }
      // Kept to try again, unless something newer is already waiting; and in the browser, should the tab close.
      this.waiting ??= snapshot;
      void this.keepInBrowser(this.waiting);
      this.failures += 1;
      if ("signedOut" in answer) {
        this.tooLarge = false;
        this.set("signed_out");
        return;
      }
      this.tooLarge = "tooLarge" in answer && answer.tooLarge === true;
      this.set(browserOffline() ? "offline" : "error");
      if (answer.failed === "retry") this.scheduleRetry();
      return;
    }
    if (this.stopped) return;
    if (!this.waiting) {
      // All saved: the browser's copy isn't needed.
      void this.forgetKept();
      this.set("saved");
    } else this.set(this.failures ? (browserOffline() ? "offline" : "error") : "unsaved");
  }

  private scheduleRetry() {
    this.clearRetry();
    const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length) - 1] ?? RETRY_MS.at(-1)!;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.flush();
    }, wait);
  }

  /** One save, as the route handler takes it: the schema this build knows, the revision it read, an attempt id, and the content. */
  private async send(snapshot: Snapshot): Promise<Answer> {
    const attempt = newAttempt();
    const body = JSON.stringify({
      schema: DOC_SCHEMA,
      revision: this.revision,
      attempt,
      // Who typed it: once someone else signs in to this browser, it isn't saved as theirs.
      ...(this.person ? { person: this.person } : {}),
      content: snapshot.toJSON(),
    });
    const inflight = new AbortController();
    this.inflight = inflight;
    this.sendingAttempt = attempt;
    let res: Response;
    let data: Record<string, unknown> | null;
    try {
      res = await fetch(`/api/docs/${this.id}/save`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
        // Small saves can outlive the page, so closing the tab right after typing still saves.
        keepalive: body.length < KEEPALIVE_MAX,
        signal: inflight.signal,
      });
      data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    } catch {
      // Gone before an answer: it may have landed.
      this.noteLost(attempt, snapshot);
      return { failed: "retry" };
    } finally {
      if (this.inflight === inflight) this.inflight = null;
      if (this.sendingAttempt === attempt) this.sendingAttempt = null;
    }

    if (res.ok && typeof data?.revision === "number") {
      this.revision = data.revision;
      this.lost.clear();
      return { saved: true };
    }
    if (res.status === 409 && data?.stale && typeof data.stale === "object") {
      const stale = data.stale as Record<string, unknown>;
      const own = typeof stale.save_id === "string" ? this.lost.get(stale.save_id) : undefined;
      this.lost.clear();
      if (own && typeof stale.revision === "number") {
        // The newer revision is this tab's own save, whose answer was lost: carry on from it.
        this.revision = stale.revision;
        if (own === snapshot) return { saved: true };
        // Discarded (Reload) meanwhile: nothing more goes out.
        return this.stopped ? { failed: "final" } : this.send(snapshot);
      }
      return {
        stale: {
          by: typeof stale.updated_by_name === "string" ? stale.updated_by_name : null,
          at: typeof stale.updated_at === "string" ? stale.updated_at : null,
        },
      };
    }
    if (res.status === 410) {
      this.lost.clear();
      return { removed: true };
    }
    if (res.status === 423) {
      this.lost.clear();
      const locked = data?.locked as Record<string, unknown> | undefined;
      return { locked: typeof locked?.holder_name === "string" ? locked.holder_name : null };
    }
    if (res.status === 400 && data?.error === "outdated") return { outdated: true };
    // Signed out: a sign-in elsewhere (another tab) lets the same text save.
    if (res.status === 401) return { signedOut: true };
    // Not there for this person (deleted, or now behind a wall), or refused outright: nothing will save it.
    if (res.status === 404) return { gone: "missing" };
    // Made a viewer or commenter since it opened: they still read it, and what they typed is kept.
    if (res.status === 403 && data?.error === "read_only") return { viewOnly: true };
    if (res.status === 403) return { gone: "forbidden" };
    if (res.status === 413) return { failed: "final", tooLarge: true };
    // The server failed partway: it may have saved before it did.
    if (res.status >= 500) this.noteLost(attempt, snapshot);
    // Refused as it is (too large, not a document): trying again by itself won't help. The text stays, and the
    // next change or Retry tries.
    return { failed: REFUSED.has(res.status) ? "final" : "retry" };
  }

  /**
   * Remembers an attempt that may have landed. Any of them can be the one that did (those that never
   * reached the server didn't), so all are kept until the server next answers; during an outage that's
   * one id per retry, the text itself shared.
   */
  private noteLost(attempt: string, snapshot: Snapshot) {
    this.lost.set(attempt, snapshot);
  }
}

/** A save's own id: a UUID, from the browser's crypto (a secure page) or, failing that, its random bytes. */
function newAttempt(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/* ───────────────────────────── the tab's documents ───────────────────────────── */

const entries = new Map<string, DocSaves>();

/**
 * The saves of one document in this tab, made on first use. One per document for the tab's life, so
 * an editor shown again, or made again after its page was dropped, picks up where the last one was.
 * On the server (the editor's first render) each is made fresh and kept nowhere.
 */
export function savesFor(doc: {
  id: string;
  revision: number;
  title: string;
  /** Who is signed in, and their firm: what they type and don't save is kept in the browser as theirs. */
  person?: string;
  firm?: string;
  /** The attempt that made the revision read. */
  saveId?: string | null;
}): DocSaves {
  if (typeof window === "undefined") return new DocSaves(doc);
  let saves = entries.get(doc.id);
  if (!saves) {
    saves = new DocSaves(doc);
    entries.set(doc.id, saves);
    listen();
  }
  return saves;
}

/** Saves every document's waiting text now. */
function flushAll() {
  for (const saves of entries.values()) void saves.flush();
}

/** Back in this tab: a save refused as signed out tries again, in case the person signed in elsewhere. */
function retrySignedOut() {
  for (const saves of entries.values()) if (saves.status === "signed_out") void saves.flush();
}

const asksBeforeLeaving = () => [...entries.values()].some((s) => s.asksBeforeLeaving());

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!asksBeforeLeaving()) return;
  flushAll();
  event.preventDefault();
  // Older browsers ask only when this is set.
  event.returnValue = "";
}

let listening = false;
let guarded = false;

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAll();
    else retrySignedOut();
  });
  window.addEventListener("pagehide", flushAll);
  window.addEventListener("online", flushAll);
}

/** After any change to a document's saves: the close guard, and its notice when its editor isn't on screen. */
function changed(saves: DocSaves) {
  if (typeof window === "undefined") return;
  // The guard is there only while something isn't saved: a page with it can't be kept for Back by the browser.
  const asks = asksBeforeLeaving();
  if (asks && !guarded) window.addEventListener("beforeunload", onBeforeUnload);
  else if (!asks && guarded) window.removeEventListener("beforeunload", onBeforeUnload);
  guarded = asks;

  if (saves.visible) return;
  if (ALERTED.has(saves.status) && saves.dirty())
    showSaveAlert({
      id: saves.id,
      title: saves.title,
      status: saves.status as SaveAlert["status"],
      tooLarge: saves.status === "error" && saves.tooLarge,
    });
  else hideSaveAlert(saves.id);
}
