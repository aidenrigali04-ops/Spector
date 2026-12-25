"use client";

import { clsx } from "clsx";
import { Copy, LayoutGrid, List, MoreHorizontal, Plus, Sparkles, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { PageThumb } from "@/components/docs/page-thumb";
import { Badge, Button, Dialog, Field, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger, Segmented, Select } from "@/components/ui";
import { ME, memberName } from "./data/people";
import { TEMPLATES } from "./data/templates";
import { termsFor } from "./data/work";
import { daysBetween, nearDate } from "./dates";
import { docText, fill, firstLines, toDoc } from "./markup";
import { add, clientName, current, matterName, newId, remove, useDemo } from "./store";
import type { Doc, Template } from "./types";
import { ModulePage, NothingHere, SearchField, TRY, textLink, useDemoShell } from "./ui";

export const DOC_TONE: Record<Doc["status"], "neutral" | "warn" | "ok" | "blue"> = { Draft: "neutral", "In review": "warn", Final: "ok", Received: "blue" };
const thumb = (body: Doc["body"]) => <PageThumb lines={firstLines(body)} />;
const TILE = "block h-40 w-full overflow-hidden rounded-lg border border-line-strong bg-paper transition-[border-color,box-shadow] group-hover:border-cta-line group-hover:shadow-raise";
/** The strip's own five; the gallery holds them all. */
const STRIP = ["t-demand", "t-memo", "t-lease", "t-diligence", "t-clientupdate"];

export function newDoc(fields: Partial<Doc> & Pick<Doc, "title" | "body">): Doc {
  return { id: newId("doc"), kind: "Document", client: null, matter: null, owner: ME, updated: current().today, status: "Draft", comments: [], suggestions: [], ...fields };
}

export function DocsHome() {
  const d = useDemo();
  const router = useRouter();
  const { ask, notify, own } = useDemoShell();
  const [text, setText] = useState("");
  const [client, setClient] = useState("all");
  const [view, setView] = useState<"list" | "grid">("list");
  const [gallery, setGallery] = useState(false);
  const [from, setFrom] = useState<Template | null>(null);

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = d.docs
    .filter((x) => client === "all" || x.client === client)
    .filter((x) => {
      if (words.length === 0) return true;
      const all = `${x.title} ${x.kind} ${clientName(d, x.client)} ${matterName(d, x.matter)} ${docText(x.body)}`.toLowerCase();
      return words.every((w) => all.includes(w));
    });
  const groups = [
    { name: "Today", in: (n: number) => n <= 0 },
    { name: "Previous 7 days", in: (n: number) => n > 0 && n <= 7 },
    { name: "Previous 30 days", in: (n: number) => n > 7 && n <= 30 },
    { name: "Earlier", in: (n: number) => n > 30 },
  ]
    .map((g) => ({ ...g, docs: shown.filter((x) => g.in(daysBetween(x.updated, d.today))) }))
    .filter((g) => g.docs.length > 0);

  const blank = () => {
    const doc = newDoc({ title: "Untitled document", body: { type: "doc", content: [{ type: "paragraph" }] } });
    add("docs", doc);
    router.push(`${TRY}/docs/${doc.id}`);
  };
  const act = {
    copy: (x: Doc) => {
      add("docs", { ...x, id: newId("doc"), title: `Copy of ${x.title}`, updated: d.today, status: "Draft", owner: ME });
      notify("Copy made");
    },
    drop: (x: Doc) => {
      remove("docs", x.id);
      notify(`“${x.title}” deleted`, { undo: { run: async () => (add("docs", x), true), done: "Document restored" } });
    },
  };

  return (
    <ModulePage product="docs" title="Docs" actions={<SearchField value={text} onChange={setText} label="Search titles and text" />}>
      <section aria-label="Start a new document" className="border-y border-line bg-desk px-4 pt-4 pb-6 md:px-6">
        <div className="mx-auto max-w-[1060px]">
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-md font-medium">Start a new document</h2>
            <Button variant="ghost" onClick={() => setGallery(true)}>
              All {TEMPLATES.length} templates
            </Button>
          </div>
          <ul className="scroll-quiet -mx-1 flex gap-4 overflow-x-auto px-1 pb-1">
            <StartTile label="Blank document" onClick={blank}>
              <Plus aria-hidden className="m-auto size-9 text-cta" strokeWidth={1.5} />
            </StartTile>
            <StartTile label="Draft with Spector" onClick={() => ask("Draft a letter to Harbor Point about repairs in the Pier 4 lease")}>
              <Sparkles aria-hidden className="m-auto size-9 text-cta" strokeWidth={1.5} />
            </StartTile>
            <StartTile label="Upload your own" onClick={() => own("docs")}>
              <Upload aria-hidden className="m-auto size-9 text-cta" strokeWidth={1.5} />
            </StartTile>
            {STRIP.map((id) => TEMPLATES.find((t) => t.id === id)!).map((t) => (
              <StartTile key={t.id} label={t.name} detail={t.source} onClick={() => setFrom(t)}>
                {thumb(toDoc(fill(t.body, {})))}
              </StartTile>
            ))}
          </ul>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[1108px] px-4 py-5 md:px-6">
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <h2 className="mr-auto text-md font-medium">
            {words.length > 0 || client !== "all" ? `${shown.length} ${shown.length === 1 ? "document" : "documents"}` : "Recent documents"}
          </h2>
          <Select aria-label="Client" value={client} onValueChange={setClient} className="w-52!" options={[{ value: "all", label: "All clients" }, ...d.clients.map((c) => ({ value: c.id, label: c.name }))]} />
          <Segmented aria-label="Layout" value={view} onValueChange={setView} options={[{ value: "list", label: <List aria-label="List" /> }, { value: "grid", label: <LayoutGrid aria-label="Grid" /> }]} />
        </div>
        {groups.length === 0 ? <NothingHere title="No documents match">Try another word, or choose all clients.</NothingHere> : null}
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name} className="pt-4">
            <h3 className="pb-2 text-sm font-medium text-muted">{g.name}</h3>
            {view === "list" ? (
              <ul className="border-t border-line">
                {g.docs.map((x) => (
                  <li key={x.id} className="group relative flex min-h-13 items-center gap-3 border-b border-line px-2 hover:bg-surface">
                    <ProductLogo product="docs" size={20} />
                    <span className="min-w-0 flex-1">
                      <Link href={`${TRY}/docs/${x.id}`} className={clsx(textLink, "block truncate font-medium after:absolute after:inset-0")}>
                        {x.title}
                      </Link>
                      <span className="block truncate text-muted">{matterName(d, x.matter) || "Not filed"}</span>
                    </span>
                    <span className="hidden w-24 lg:block">
                      <Badge tone={DOC_TONE[x.status]}>{x.status}</Badge>
                    </span>
                    <span className="hidden w-32 truncate text-muted md:block">{x.owner === ME ? "You" : memberName(x.owner)}</span>
                    <span className="w-20 shrink-0 text-right text-muted">{nearDate(x.updated, d.today)}</span>
                    <DocMenu doc={x} {...act} />
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
                {g.docs.map((x) => (
                  <li key={x.id} className="group relative">
                    <span className={TILE}>{thumb(x.body)}</span>
                    <Link href={`${TRY}/docs/${x.id}`} className={clsx(textLink, "mt-2 line-clamp-2 font-medium after:absolute after:inset-0")}>
                      {x.title}
                    </Link>
                    <span className="block text-muted">{nearDate(x.updated, d.today)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      <Dialog open={gallery} onOpenChange={setGallery} title="Templates" description="Spector’s starters, and the ones this sample firm made for itself." width={920}>
        <Gallery onPick={(t) => (setGallery(false), setFrom(t))} />
      </Dialog>
      {from ? <StartFrom template={from} onClose={() => setFrom(null)} /> : null}
    </ModulePage>
  );
}

function StartTile({ label, detail, onClick, children }: { label: string; detail?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <li className="w-[124px] shrink-0">
      <button type="button" onClick={onClick} className="group block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
        <span className={clsx(TILE, "flex")}>{children}</span>
        <span className="mt-2 block text-sm font-medium">{label}</span>
        {detail ? <span className="block text-xs text-muted">{detail}</span> : null}
      </button>
    </li>
  );
}

function Gallery({ onPick }: { onPick: (t: Template) => void }) {
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = TEMPLATES.filter((t) => words.every((w) => `${t.name} ${t.area} ${t.about} ${t.source}`.toLowerCase().includes(w)));
  return (
    <div className="flex flex-col gap-5">
      <SearchField value={text} onChange={setText} label="Search templates" />
      <div className="scroll-quiet flex max-h-[60vh] flex-col gap-6 overflow-y-auto pr-1">
        {[...new Set(list.map((t) => t.area))].map((area) => (
          <section key={area} aria-label={area}>
            <h3 className="pb-3 text-sm font-semibold">{area === "Any" ? "Any matter" : area}</h3>
            <ul className="grid grid-cols-2 gap-5 sm:grid-cols-4 lg:grid-cols-5">
              {list
                .filter((t) => t.area === area)
                .map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => onPick(t)} className="group block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
                      <span className={TILE}>{thumb(toDoc(fill(t.body, {})))}</span>
                      <span className="mt-2 block font-medium">{t.name}</span>
                      <span className="block text-xs text-muted">{t.about}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
        {list.length === 0 ? <p className="text-muted">No template matches “{text}”.</p> : null}
      </div>
    </div>
  );
}

/** A template, filed under a matter, with that matter's names already in it. */
function StartFrom({ template, onClose }: { template: Template; onClose: () => void }) {
  const d = useDemo();
  const router = useRouter();
  const fits = d.matters.filter((m) => m.stage !== "Closed");
  const [matter, setMatter] = useState((fits.find((m) => m.area === template.area) ?? fits[0])?.id ?? "");
  const [title, setTitle] = useState(template.name);
  const start = () => {
    const m = d.matters.find((x) => x.id === matter);
    const doc = newDoc({ title: title.trim() || template.name, kind: template.name, client: m?.client ?? null, matter: m?.id ?? null, body: toDoc(fill(template.body, m ? termsFor(d.today, m.client, m.id) : {})) });
    add("docs", doc);
    router.push(`${TRY}/docs/${doc.id}`);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`New ${template.name.toLowerCase()}`}
      description={template.about}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={start}>
            Create document
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title">{({ id }) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Matter" hint="Its client, names and dates are filled in for you.">
          {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={matter} onValueChange={setMatter} options={fits.map((m) => ({ value: m.id, label: m.name }))} />}
        </Field>
      </div>
    </Dialog>
  );
}

function DocMenu({ doc, copy, drop }: { doc: Doc; copy: (x: Doc) => void; drop: (x: Doc) => void }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton label={`More for ${doc.title}`} size="sm" className="z-[1]">
          <MoreHorizontal />
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => copy(doc)}>
          <Copy aria-hidden /> Make a copy
        </MenuItem>
        <MenuItem onSelect={() => drop(doc)}>
          <Trash2 aria-hidden /> Delete
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
