"use client";

import { useEffect, useRef, useState } from "react";
import { photoPage, photoPdf, type PhotoPage } from "@/lib/photo-pdf";
import type { Looked, PortalFile, PortalRequest } from "@/server/portal/requests";
import { sendUpload, takeOut, type Trouble } from "./upload";

/*
 * The files on a request's page: what the server has, and over it what's on its way from this browser. Photos taken
 * together are one file, a page each, kept here so that a page can be added or taken again without the rest.
 */

export interface Photo {
  page: PhotoPage;
  /** To show it by, for as long as the page is open. */
  src: string;
}

export interface FileEntry {
  key: string;
  /** Its place on the server, once it has one. */
  id: string | null;
  name: string;
  /** What was found in it; null until it's there and was looked at. */
  looked: Looked | null;
  /**
   * reading: made ready here. sending, then checking: on its way, and being looked at. waiting: started before, and never
   * finished arriving. removing: on its way out.
   */
  step: "reading" | "sending" | "checking" | "ready" | "failed" | "waiting" | "removing";
  /** How much of it is there, while it's sent. */
  part: number;
  trouble: Trouble | null;
  sentAt: string | null;
  photos: Photo[] | null;
}
interface Held extends FileEntry {
  /** What to send, when it isn't photos. */
  file: File | null;
  /** Places it had before a page changed, to take out once the new one is there. */
  before: string[];
}

/** How many go at once: as many as the server looks at together. More would be told it's busy, and go unchecked. */
const AT_ONCE = 2;

const fromServer = (f: PortalFile): Held => ({
  key: f.id,
  id: f.id,
  name: f.name,
  step: f.state,
  part: 0,
  trouble: null,
  looked: f.state === "ready" ? { pages: f.pages, checks: f.checks } : null,
  sentAt: f.sent_at,
  photos: null,
  file: null,
  before: [],
});

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
/** What a phone or a scanner makes; some browsers don't know the type of the newest ones. */
const isPhoto = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|avif|tiff?|bmp|gif)$/i.test(f.name);

export interface RequestFiles {
  files: FileEntry[];
  /** Why what's here can't be sent yet: something is on its way in or out, or didn't finish. */
  hold: "busy" | "stuck" | null;
  /** What to tell someone who can't see it happen. */
  said: string;
  add: (chosen: File[]) => void;
  /** More pages for a file of photos; or, at `at`, another photo in place of that page. */
  addPages: (key: string, chosen: File[], at?: number) => void;
  dropPage: (key: string, at: number) => void;
  retry: (key: string) => void;
  remove: (key: string) => void;
}

export function useRequestFiles(address: string, request: PortalRequest): RequestFiles {
  const [held, setHeld] = useState<Held[]>([]);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState("");
  const stops = useRef(new Map<string, AbortController>());
  /** Taken out by hand: whatever was still being done with one leaves it out. */
  const dropped = useRef(new Set<string>());
  const made = useRef(0);
  /** Waiting to go, and how many are going. */
  const line = useRef<Held[]>([]);
  const going = useRef(0);
  /** Which file here has each place on the server, and how those the server listed stand: the same file has the same place. */
  const places = useRef(new Map<string, string>());
  const listed = useRef(new Map<string, PortalFile["state"]>());
  useEffect(() => {
    listed.current = new Map(request.files.map((f) => [f.id, f.state]));
  }, [request.files]);

  // What this browser holds stands in for the server's copy, until that one is sent or sent back.
  const over = new Set(held.flatMap((h) => h.before));
  const known = new Map(request.files.map((f) => [f.id, f]));
  const mine = held.filter((h) => !(h.id && known.has(h.id)) || known.get(h.id!)!.sent_at === h.sentAt);
  const files: Held[] = [
    ...request.files.filter((f) => !gone.has(f.id) && !over.has(f.id)).map((f) => mine.find((h) => h.id === f.id) ?? fromServer(f)),
    ...mine.filter((h) => !(h.id && known.has(h.id))),
  ];
  const busy = files.some((f) => f.step === "reading" || f.step === "sending" || f.step === "checking" || f.step === "removing");
  const stuck = files.some((f) => f.step === "waiting" || (f.step === "failed" && (f.id !== null || f.before.length > 0)));

  // Leaving now would lose what's on its way.
  useEffect(() => {
    if (!busy) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [busy]);

  const patch = (key: string, changes: Partial<Held>) => setHeld((list) => list.map((h) => (h.key === key ? { ...h, ...changes } : h)));
  /** Where it was in the list, or at its end. */
  const keep = (h: Held) => setHeld((list) => (list.some((x) => x.key === h.key) ? list.map((x) => (x.key === h.key ? h : x)) : [...list, h]));

  /** Takes one from wherever it got to, to there and looked at. */
  const run = async (h: Held) => {
    const stop = new AbortController();
    stops.current.set(h.key, stop);
    let before = h.before;
    const set = (changes: Partial<Held>) => {
      if (!stop.signal.aborted) patch(h.key, changes);
    };
    if (!h.looked) {
      set({ step: "sending", part: 0, trouble: null });
      const r = await sendUpload(h.name, h.photos ? photoPdf(h.photos.map((p) => p.page)) : h.file!, {
        address,
        requestId: request.id,
        onPlace: (id) => {
          const other = places.current.get(id);
          if (other ? other !== h.key : listed.current.get(id) === "ready") return false;
          // Taken out while it was asking for one.
          if (stop.signal.aborted) void takeOut(address, id);
          else {
            places.current.set(id, h.key);
            // Its pages are what they were before a change: it stays where it was.
            before = before.filter((b) => b !== id);
            set({ id, before });
          }
          return true;
        },
        onPart: (part) => set({ part }),
        onThere: () => set({ step: "checking" }),
        stop: stop.signal,
      });
      if (stop.signal.aborted) return;
      if ("trouble" in r) {
        // One that doesn't open was taken out as it was looked at.
        set({ step: "failed", trouble: r.trouble, ...(r.trouble === "unreadable" ? { id: null } : {}) });
        setSaid(`${h.name} wasn't added.`);
        return;
      }
      set({ looked: { pages: r.pages, checks: r.checks } });
    }
    const out: string[] = [];
    for (const id of before) {
      const went = await takeOut(address, id);
      if (went === "offline") return set({ step: "failed", trouble: "offline" });
      // Sent meanwhile, it stays, and shows as what it is.
      if (went === "out") out.push(id);
    }
    setGone((ids) => new Set([...ids, ...out]));
    set({ step: "ready", before: [] });
    setSaid(`${h.name} is ready to send.`);
  };

  const next = () => {
    while (going.current < AT_ONCE && line.current.length) {
      going.current++;
      void run(line.current.shift()!).finally(() => {
        going.current--;
        next();
      });
    }
  };
  const start = (h: Held) => {
    if (dropped.current.has(h.key)) return;
    keep(h);
    line.current.push(h);
    next();
  };
  const fresh = (over: Partial<Held>): Held => ({
    key: `new-${++made.current}`,
    id: null,
    name: "",
    step: "reading",
    part: 0,
    trouble: null,
    looked: null,
    sentAt: null,
    photos: null,
    file: null,
    before: [],
    ...over,
  });
  const fail = (name: string, trouble: Trouble) => {
    keep(fresh({ name, step: "failed", trouble }));
    setSaid(`${name} wasn't added.`);
  };

  /** Photos as pages; one that doesn't open is said, and the rest go on. */
  const read = async (photos: File[]): Promise<Photo[]> => {
    const pages: Photo[] = [];
    for (const photo of photos) {
      const page = await photoPage(photo);
      if (page) pages.push({ page, src: URL.createObjectURL(new Blob([page.jpeg], { type: "image/jpeg" })) });
      else fail(photo.name, "photo");
    }
    return pages;
  };

  /** Named for what was asked: a phone calls every photo the same. */
  const nameFor = (): string => {
    const taken = new Set(files.map((f) => f.name));
    for (let n = 1; ; n++) {
      const name = `${request.what}${n > 1 ? ` ${n}` : ""}.pdf`;
      if (!taken.has(name)) return name;
    }
  };

  const add = (chosen: File[]) => {
    const pdfs = chosen.filter(isPdf);
    const photos = chosen.filter((f) => !isPdf(f) && isPhoto(f));
    for (const f of chosen) if (!isPdf(f) && !isPhoto(f)) fail(f.name, "kind");
    for (const file of pdfs) start(fresh({ name: file.name, file }));
    if (!photos.length) return;
    const h = fresh({ name: nameFor(), photos: [] });
    keep(h);
    void read(photos).then((pages) => {
      if (pages.length) start({ ...h, photos: pages });
      else setHeld((list) => list.filter((x) => x.key !== h.key));
    });
  };

  const change = (h: Held, photos: Photo[]) => start({ ...h, photos, id: null, step: "reading", looked: null, trouble: null, before: h.id ? [...h.before, h.id] : h.before });
  const find = (key: string) => files.find((f) => f.key === key);
  const addPages = (key: string, chosen: File[], at?: number) => {
    const h = find(key);
    if (!h?.photos || !chosen.length) return;
    patch(key, { step: "reading", trouble: null });
    void read(chosen).then((pages) => {
      const old = h.photos!;
      if (!pages.length) patch(key, { step: h.step, trouble: h.trouble });
      else if (at === undefined) change(h, [...old, ...pages]);
      else {
        URL.revokeObjectURL(old[at]!.src);
        change(h, old.toSpliced(at, 1, ...pages));
      }
    });
  };
  const dropPage = (key: string, at: number) => {
    const h = find(key);
    if (!h?.photos || h.photos.length < 2) return;
    URL.revokeObjectURL(h.photos[at]!.src);
    change(h, h.photos.toSpliced(at, 1));
  };

  const retry = (key: string) => {
    const h = find(key);
    if (h) start({ ...h, step: "reading", trouble: null });
  };

  const remove = (key: string) => {
    const h = find(key);
    if (!h) return;
    stops.current.get(key)?.abort();
    dropped.current.add(key);
    line.current = line.current.filter((x) => x.key !== key);
    const ids = [...h.before, ...(h.id ? [h.id] : [])];
    const out = () => {
      setHeld((list) => list.filter((x) => x.key !== key));
      setGone((all) => new Set([...all, ...ids]));
      h.photos?.forEach((p) => URL.revokeObjectURL(p.src));
    };
    if (!ids.length) return out();
    keep({ ...h, step: "removing", trouble: null });
    void Promise.all(ids.map((id) => takeOut(address, id))).then((went) => {
      if (went.every((w) => w === "out")) {
        out();
        setSaid(`${h.name} was removed.`);
        return;
      }
      // Still there, and it would go with the rest: that has to be seen.
      dropped.current.delete(key);
      patch(key, { step: h.looked ? "ready" : "failed", trouble: went.includes("offline") ? "kept" : "stays" });
    });
  };

  return { files, hold: busy ? "busy" : stuck ? "stuck" : null, said, add, addPages, dropPage, retry, remove };
}
