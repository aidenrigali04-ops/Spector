"use client";

import { clsx } from "clsx";
import { Check, Clock, Copy, Eye, FileSignature, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageThumb } from "@/components/docs/page-thumb";
import { StatusPill } from "@/components/agreements/status-pill";
import { Badge, Button, Dialog, Field, Input, Select, buttonClass } from "@/components/ui";
import { AGREEMENT_TEMPLATES, CLAUSES } from "./data/templates";
import { memberName } from "./data/people";
import { termsFor } from "./data/work";
import { money, nearDate, shortDate } from "./dates";
import { DocView } from "./doc-view";
import { fill, firstLines, termLabel, toDoc, variablesIn } from "./markup";
import { add, clientName, current, matterName, newId, patch, remove, useDemo } from "./store";
import { NowYours } from "./own-work";
import type { Agreement, AgreementTemplate, Demo } from "./types";
import { Block, Crumbs, Fact, Missing, ModulePage, NothingHere, SearchField, TRY, textLink, useDemoShell, ViewTabs } from "./ui";

const filled = (a: Agreement) => toDoc(fill(a.body, a.terms));

/** A page's start with its signature boxes under it, as the real desk draws an agreement. */
function AgreementThumb({ body, signers }: { body: Parameters<typeof firstLines>[0]; signers: number }) {
  return (
    <span aria-hidden className="relative block h-full w-full overflow-hidden bg-paper">
      <PageThumb lines={firstLines(body, 6)} />
      <span className="absolute inset-x-0 bottom-0 flex gap-1.5 bg-paper px-3 pt-1 pb-2.5">
        <i className="h-3 flex-1 rounded-[2px] border border-dashed border-cta-line bg-cta-soft" />
        {signers > 1 ? <i className="h-3 flex-1 rounded-[2px] border border-dashed border-warn-line bg-warn-soft" /> : null}
      </span>
    </span>
  );
}

const TILE = "block h-40 w-full overflow-hidden rounded-lg border border-line-strong transition-[border-color,box-shadow] group-hover:border-cta-line group-hover:shadow-raise";

export function AgreementsHome() {
  const d = useDemo();
  const [text, setText] = useState("");
  const [show, setShow] = useState<"all" | "draft" | "out" | "completed" | "declined">("all");
  const [from, setFrom] = useState<AgreementTemplate | null>(null);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const is = { all: () => true, draft: (a: Agreement) => a.status === "draft", out: (a: Agreement) => a.status === "sent" || a.status === "viewed", completed: (a: Agreement) => a.status === "completed", declined: (a: Agreement) => a.status === "declined" };
  const list = [...d.agreements]
    .sort((a, b) => b.updated.localeCompare(a.updated))
    .filter(is[show])
    .filter((a) => words.every((w) => `${a.name} ${clientName(d, a.client)} ${matterName(d, a.matter)}`.toLowerCase().includes(w)));
  const mine = d.agreements.filter((a) => a.approval);
  const count = (k: keyof typeof is) => d.agreements.filter(is[k]).length;

  return (
    <ModulePage product="agreements" title="Agreements" actions={<SearchField value={text} onChange={setText} label="Search agreements" />}>
      <div className="mx-auto flex w-full max-w-[1108px] flex-col gap-8 px-4 pt-2 pb-10 md:px-6">
        <section aria-label="Start an agreement">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <h2 className="text-md font-semibold">Start an agreement</h2>
            <span className="flex gap-1">
              <Link href={`${TRY}/agreements/templates`} className={buttonClass("ghost")}>
                All templates
              </Link>
              <Link href={`${TRY}/agreements/clauses`} className={buttonClass("ghost")}>
                Clause library
              </Link>
            </span>
          </div>
          <ul className="scroll-quiet -mx-1 flex gap-4 overflow-x-auto px-1 pb-1">
            {AGREEMENT_TEMPLATES.slice(0, 7).map((t) => (
              <li key={t.id} className="w-[124px] shrink-0">
                <TemplateTile template={t} onPick={() => setFrom(t)} />
              </li>
            ))}
          </ul>
        </section>

        {mine.length > 0 ? (
          <section aria-label="Waiting on you">
            <h2 className="pb-3 text-md font-semibold">
              Waiting on you <span className="font-normal text-muted">{mine.length}</span>
            </h2>
            <ul className="grid gap-4 lg:grid-cols-2">
              {mine.map((a) => (
                <li key={a.id} className="flex gap-4 rounded-xl border border-cta-line p-4">
                  <span className="hidden h-28 w-22 shrink-0 overflow-hidden rounded-md border border-line-strong sm:block">
                    <AgreementThumb body={filled(a)} signers={a.signers.length} />
                  </span>
                  <div className="min-w-0">
                    <p className="font-medium">{a.name}</p>
                    <p className="truncate text-muted">{clientName(d, a.client)}</p>
                    <p className="mt-2 text-ink-2">
                      <span className="font-medium">{memberName(a.approval!.by)}:</span> “{a.approval!.note}”
                    </p>
                    <Link href={`${TRY}/agreements/${a.id}`} className={clsx(buttonClass("primary"), "mt-3")}>
                      Review and approve
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-label="All agreements">
          <div className="-mx-4 md:-mx-6">
            <ViewTabs
              label="Status"
              value={show}
              onChange={setShow}
              tabs={[
                { value: "all", label: "All", count: count("all") },
                { value: "draft", label: "Drafts", count: count("draft") },
                { value: "out", label: "Out for signature", count: count("out") },
                { value: "completed", label: "Completed", count: count("completed") },
                { value: "declined", label: "Declined", count: count("declined") },
              ]}
            />
          </div>
          {list.length === 0 ? <NothingHere title="No agreements here">Start one from a template above.</NothingHere> : null}
          <ul className="grid grid-cols-1 gap-5 pt-5 min-[460px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {list.map((a) => (
              <li key={a.id} className="group relative">
                <span className="flex h-36 justify-center overflow-hidden rounded-lg bg-desk pt-4 transition-colors group-hover:bg-surface-strong">
                  <span className="h-44 w-30 overflow-hidden rounded-t-md shadow-raise">
                    <AgreementThumb body={filled(a)} signers={a.signers.length} />
                  </span>
                </span>
                <Link href={`${TRY}/agreements/${a.id}`} className={clsx(textLink, "mt-3 block font-medium after:absolute after:inset-0")}>
                  {a.name}
                </Link>
                <p className="truncate text-muted">{clientName(d, a.client)}</p>
                <p className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusPill status={a.status} />
                  <span className="text-xs text-muted">{progress(a, d)}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {from ? <StartAgreement template={from} onClose={() => setFrom(null)} /> : null}
    </ModulePage>
  );
}

function progress(a: Agreement, d: Demo): string {
  if (a.status === "sent" || a.status === "viewed") return `${a.signers.filter((s) => s.status === "signed").length} of ${a.signers.length} signed`;
  return nearDate(a.updated, d.today);
}

function TemplateTile({ template: t, onPick }: { template: AgreementTemplate; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className="group block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta">
      <span className={TILE}>
        <AgreementThumb body={toDoc(fill(t.body, {}))} signers={t.roles.length} />
      </span>
      <span className="mt-2 block font-medium">{t.name}</span>
      <span className="block text-xs text-muted">{t.source}</span>
    </button>
  );
}

export function AgreementTemplates() {
  const [from, setFrom] = useState<AgreementTemplate | null>(null);
  const [kind, setKind] = useState<string>("All");
  const kinds = ["All", ...new Set(AGREEMENT_TEMPLATES.map((t) => t.category))];
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/agreements`, label: "Agreements" }, { label: "Templates" }]} />
      <ModulePage product="agreements" title="Agreement templates" count={AGREEMENT_TEMPLATES.length}>
        <ViewTabs label="Kind" value={kind} onChange={setKind} tabs={kinds.map((k) => ({ value: k, label: k }))} />
        <ul className="grid gap-x-10 px-4 py-4 md:px-6 lg:grid-cols-2">
          {AGREEMENT_TEMPLATES.filter((t) => kind === "All" || t.category === kind).map((t) => (
            <li key={t.id} className="flex gap-4 border-b border-line py-5">
              <span className="h-32 w-25 shrink-0 overflow-hidden rounded-md border border-line-strong">
                <AgreementThumb body={toDoc(fill(t.body, {}))} signers={t.roles.length} />
              </span>
              <div className="min-w-0">
                <h2 className="flex flex-wrap items-center gap-2 font-medium">
                  {t.name} <Badge tone={t.source === "Firm" ? "blue" : "neutral"}>{t.source}</Badge>
                </h2>
                <p className="mt-1 text-ink-2">{t.about}</p>
                <p className="mt-1 text-muted">Signed by {t.roles.map((r) => r.label.toLowerCase()).join(" and ")}</p>
                <Button className="mt-3" onClick={() => setFrom(t)}>
                  <Plus aria-hidden /> Use this template
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </ModulePage>
      {from ? <StartAgreement template={from} onClose={() => setFrom(null)} /> : null}
    </>
  );
}

export function ClauseLibrary() {
  const { notify } = useDemoShell();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const list = CLAUSES.filter((c) => words.every((w) => `${c.name} ${c.category} ${c.text}`.toLowerCase().includes(w)));
  return (
    <>
      <Crumbs items={[{ href: `${TRY}/agreements`, label: "Agreements" }, { label: "Clause library" }]} />
      <ModulePage product="agreements" title="Clause library" count={CLAUSES.length} actions={<SearchField value={text} onChange={setText} label="Search clauses" />}>
        <div className="flex max-w-[900px] flex-col gap-8 px-4 py-4 md:px-6">
          {[...new Set(list.map((c) => c.category))].map((k) => (
            <Block key={k} title={k}>
              <ul className="border-t border-line">
                {list
                  .filter((c) => c.category === k)
                  .map((c) => (
                    <li key={c.id} className="flex items-start gap-4 border-b border-line py-4">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-medium">{c.name}</h3>
                        <p className="mt-1 font-serif text-[15px] leading-relaxed text-ink-2">{c.text}</p>
                      </div>
                      <Button
                        size="sm"
                        aria-label={`Copy ${c.name}`}
                        onClick={() => {
                          navigator.clipboard.writeText(c.text).then(
                            () => notify("Clause copied"),
                            () => notify("Your browser didn’t allow copying", { tone: "danger" }),
                          );
                        }}
                      >
                        <Copy aria-hidden /> Copy
                      </Button>
                    </li>
                  ))}
              </ul>
            </Block>
          ))}
          {list.length === 0 ? <NothingHere title="No clause matches" /> : null}
        </div>
      </ModulePage>
    </>
  );
}

function StartAgreement({ template: t, onClose }: { template: AgreementTemplate; onClose: () => void }) {
  const d = useDemo();
  const router = useRouter();
  const open = d.matters.filter((m) => m.stage !== "Closed");
  const [matter, setMatter] = useState(open[0]?.id ?? "");
  const start = () => {
    const m = d.matters.find((x) => x.id === matter);
    const c = d.clients.find((x) => x.id === m?.client);
    if (!m || !c) return;
    const id = newId("ag");
    add("agreements", {
      id, name: t.name, template: t.id, client: c.id, matter: m.id, status: "draft", approval: null, value: null, updated: d.today, body: t.body, terms: termsFor(d.today, c.id, m.id),
      signers: t.roles.map((r) => ({ key: r.key, status: "pending", on: null, ...(r.key === "client" ? { name: c.contact, email: c.email } : r.key === "firm" ? { name: "Dana Okafor", email: "dana@marrowlisle.example" } : { name: m.other[0]?.name ?? r.label, email: "signer@otherside.example" }) })),
      history: [{ on: d.today, what: `You created this from ${t.name}` }],
    });
    router.push(`${TRY}/agreements/${id}`);
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t.name}
      description={t.about}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={start} disabled={!matter}>
            Create draft
          </Button>
        </>
      }
    >
      <Field label="Matter" hint="Names, dates and your usual rates are filled in for you.">
        {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={matter} onValueChange={setMatter} options={open.map((m) => ({ value: m.id, label: `${m.name} (${clientName(d, m.client)})` }))} />}
      </Field>
    </Dialog>
  );
}

const SIGNER_WORD = { pending: "Not sent", sent: "Sent", viewed: "Opened", signed: "Signed", declined: "Declined" } as const;

export function AgreementPage({ id }: { id: string }) {
  const d = useDemo();
  const { notify } = useDemoShell();
  const router = useRouter();
  const a = d.agreements.find((x) => x.id === id);
  if (!a) return <Missing what="agreement" href={`${TRY}/agreements`} back="Back to Agreements" />;
  const draft = a.status === "draft";
  const blanks = variablesIn(a.body).filter((k) => !a.terms[k]?.trim());
  // Names and dates come from the records; what's left is what a lawyer decides.
  const editable = variablesIn(a.body).filter((k) => /^(Fee|Nda|Engagement|Terms|Other)\./.test(k));
  const next = a.signers.find((s) => s.status !== "signed");
  const out = a.status === "sent" || a.status === "viewed";

  const send = () => {
    const first = a.signers[0]!;
    patch("agreements", a.id, (x): Partial<Agreement> => ({
      status: "sent", approval: null, updated: d.today,
      signers: x.signers.map((s, i) => (i === 0 ? { ...s, status: "sent", on: d.today } : s)),
      history: [...x.history, { on: d.today, what: `You approved and sent this to ${first.name}` }],
    }));
    notify("Sent in the sample. No real email goes out.");
  };
  const sign = () => {
    if (!next) return;
    const last = a.signers.filter((s) => s.status !== "signed").length === 1;
    patch("agreements", a.id, (x): Partial<Agreement> => {
      const at = x.signers.findIndex((s) => s.key === next.key);
      return {
        status: last ? "completed" : "viewed", updated: d.today,
        signers: x.signers.map((s, i) => (i === at ? { ...s, status: "signed", on: d.today } : i === at + 1 ? { ...s, status: "sent", on: d.today } : s)),
        history: [...x.history, { on: d.today, what: `${next.name} signed${last ? ". Everyone has signed" : ""}` }],
      };
    });
    notify(last ? "Everyone has signed" : `${next.name} signed`);
  };

  // They finished one themselves, today: the moment to offer the real thing.
  const finished = a.status === "completed" && a.updated === d.today;
  return (
    <div className="flex min-h-full flex-col">
      <Crumbs items={[{ href: `${TRY}/agreements`, label: "Agreements" }, { label: a.name }]} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 md:px-6">
        <h1 className="text-xl font-semibold tracking-headline">{a.name}</h1>
        <StatusPill status={a.status} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {draft ? (
            <Button
              variant="danger"
              onClick={() => {
                remove("agreements", a.id);
                router.push(`${TRY}/agreements`);
                notify("Draft deleted", { undo: { run: async () => (add("agreements", a), true), done: "Draft restored" } });
              }}
            >
              Delete draft
            </Button>
          ) : null}
          {draft ? (
            <Button variant="primary" onClick={send} disabled={blanks.length > 0} title={blanks.length > 0 ? "Fill in the blanks first" : undefined}>
              <Send aria-hidden /> Approve and send
            </Button>
          ) : null}
          {out && next ? (
            <Button variant="primary" onClick={sign}>
              <FileSignature aria-hidden /> Sign as {next.name}
            </Button>
          ) : null}
          {a.status === "declined" ? (
            <Button
              variant="primary"
              onClick={() => patch("agreements", a.id, (x): Partial<Agreement> => ({ status: "draft", updated: current().today, signers: x.signers.map((s) => ({ ...s, status: "pending", on: null })), history: [...x.history, { on: d.today, what: "You turned this back into a draft" }] }))}
            >
              Edit and send again
            </Button>
          ) : null}
        </div>
      </div>

      {finished ? (
        <div className="px-4 py-3 md:px-6">
          <NowYours step="agreements" action="Send your own">Everyone has signed, and the signed copy is filed with the client.</NowYours>
        </div>
      ) : null}
      <div className="flex flex-1 flex-col gap-6 bg-desk px-3 py-6 md:px-6 lg:flex-row lg:items-start lg:justify-center">
        <article aria-label={a.name} className="w-full max-w-[760px] bg-paper px-6 py-10 shadow-xs ring-1 ring-line md:px-16 md:py-14">
          <DocView body={filled(a)} />
          <div className="mt-10 grid gap-8 sm:grid-cols-2">
            {a.signers.map((s) => (
              <div key={s.key}>
                <p className={clsx("flex h-14 items-end border-b pb-1", s.status === "signed" ? "border-ink/40" : "border-dashed border-cta-line bg-cta-soft px-3")}>
                  {s.status === "signed" ? <span className="text-[28px] leading-none text-[#1b2f7a] [font-family:var(--font-dancing)] dark:text-ink">{s.name}</span> : <span className="text-sm text-cta-ink">Signature</span>}
                </p>
                <p className="mt-2 font-medium">{s.name}</p>
                <p className="text-muted">{s.status === "signed" && s.on ? `Signed ${shortDate(s.on)}` : SIGNER_WORD[s.status]}</p>
              </div>
            ))}
          </div>
        </article>

        <aside aria-label="Details" className="flex w-full max-w-[760px] shrink-0 flex-col gap-5 rounded-lg bg-paper p-5 shadow-xs ring-1 ring-line lg:w-[320px]">
          {a.approval ? (
            <div className="rounded-md bg-warn-soft p-3">
              <p className="font-medium">{memberName(a.approval.by)} needs your approval</p>
              <p className="mt-1 text-ink-2">“{a.approval.note}”</p>
            </div>
          ) : null}
          {out && next ? <p className="text-ink-2">In the demo you can sign for each person, to see how it ends.</p> : null}
          {draft && editable.length > 0 ? (
            <Block title="Terms">
              <div className="flex flex-col gap-3 pt-1">
                {editable.map((k) => (
                  <Field key={k} label={termLabel(k)}>
                    {({ id: field }) => <Input id={field} value={a.terms[k] ?? ""} invalid={!a.terms[k]?.trim()} onChange={(e) => patch("agreements", a.id, (x) => ({ terms: { ...x.terms, [k]: e.target.value }, updated: d.today }))} />}
                  </Field>
                ))}
              </div>
              {blanks.length > 0 ? <p className="mt-3 text-warn">Fill in {blanks.map((b) => termLabel(b).toLowerCase()).join(", ")} before you send this.</p> : null}
            </Block>
          ) : null}
          <Block title="Signing order">
            <ol className="flex flex-col gap-3 pt-1">
              {a.signers.map((s, i) => (
                <li key={s.key} className="flex items-start gap-3">
                  <span className={clsx("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", s.status === "signed" ? "bg-ok-soft text-ok" : "bg-surface-strong text-ink-2")}>{s.status === "signed" ? <Check aria-hidden className="size-3.5" /> : i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{s.name}</span>
                    <span className="block truncate text-muted">{s.email}</span>
                  </span>
                  <span className={clsx("flex items-center gap-1 text-xs [&_svg]:size-3.5", s.status === "signed" ? "text-ok" : s.status === "declined" ? "text-danger" : "text-muted")}>
                    {s.status === "viewed" ? <Eye aria-hidden /> : s.status === "sent" ? <Clock aria-hidden /> : null}
                    {SIGNER_WORD[s.status]}
                  </span>
                </li>
              ))}
            </ol>
          </Block>
          <dl className="border-t border-line pt-2">
            <Fact label="Client">
              <Link href={`${TRY}/clients/${a.client}`} className={textLink}>
                {clientName(d, a.client)}
              </Link>
            </Fact>
            {a.matter ? (
              <Fact label="Matter">
                <Link href={`${TRY}/matters/${a.matter}`} className={textLink}>
                  {matterName(d, a.matter)}
                </Link>
              </Fact>
            ) : null}
            {a.value ? <Fact label="Value">{money(a.value)}</Fact> : null}
          </dl>
          <Block title="History">
            <ol className="flex flex-col gap-2 pt-1">
              {[...a.history].reverse().map((h, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-ink-2">{h.what}</span>
                  <span className="shrink-0 text-muted">{nearDate(h.on, d.today)}</span>
                </li>
              ))}
            </ol>
          </Block>
        </aside>
      </div>
    </div>
  );
}
