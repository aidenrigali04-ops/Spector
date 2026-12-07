"use client";

import { moduleBySlug } from "@/lib/modules";
import { CHATS, CLIENTS, MATTERS, clientById } from "@/lib/sample-data";
import { useShell } from "./shell/shell-context";
import { ProductLogo } from "./brand/logos";
import { Button, EmptyState, Monogram } from "./ui";

/** A workspace page. Clients and Matters list the sample firm; the rest explain what arrives there. */
export function ModuleView({ slug }: { slug: string }) {
  const mod = moduleBySlug(slug)!;
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1040px] px-4 pt-4 pb-12 md:px-8">
        <header className="flex items-center gap-3.5">
          <ProductLogo product={mod.product} size={32} />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">{mod.label}</h1>
            <p className="mt-0.5 text-sm text-muted">{mod.blurb}</p>
          </div>
        </header>
        <div className="mt-6">
          {slug === "clients" ? <ClientsTable /> : slug === "matters" ? <MattersTable /> : <Empty slug={slug} />}
        </div>
      </div>
    </div>
  );
}

const th = "h-9 px-3 text-left text-xs font-medium text-muted";
const td = "h-12 px-3 text-sm text-ink-2";

/** The row whose record is open in the preview stays marked, so you can see what you're looking at. */
function useOpenRecord(kind: "client" | "matter") {
  const { preview } = useShell();
  return preview.open && preview.tab === "record" && preview.record?.kind === kind ? preview.record.id : undefined;
}

function ClientsTable() {
  const { openRecord } = useShell();
  const openId = useOpenRecord("client");
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full min-w-[640px] border-collapse">
        <thead className="border-b border-line">
          <tr>
            <th className={th}>Client</th>
            <th className={th}>Primary contact</th>
            <th className={th}>Open matters</th>
            <th className={th}>Last activity</th>
          </tr>
        </thead>
        <tbody>
          {CLIENTS.map((c) => (
            <tr
              key={c.id}
              onClick={() => openRecord({ kind: "client", id: c.id, label: c.name })}
              aria-selected={openId === c.id}
              className="cursor-pointer border-line transition-colors not-first:border-t hover:bg-surface aria-selected:bg-cta-soft"
            >
              <td className={td}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openRecord({ kind: "client", id: c.id, label: c.name });
                  }}
                  className="flex items-center gap-2.5 rounded-sm font-medium text-ink"
                >
                  <Monogram letter={c.name[0]!} />
                  {c.name}
                </button>
              </td>
              <td className={td}>{c.contact.name}</td>
              <td className={`${td} tabular-nums`}>{MATTERS.filter((m) => m.clientId === c.id).length}</td>
              <td className={td}>{c.lastActivity}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MattersTable() {
  const { openRecord } = useShell();
  const openId = useOpenRecord("matter");
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full min-w-[720px] border-collapse">
        <thead className="border-b border-line">
          <tr>
            <th className={th}>Matter</th>
            <th className={th}>Client</th>
            <th className={th}>Area</th>
            <th className={th}>Status</th>
            <th className={th}>Next</th>
          </tr>
        </thead>
        <tbody>
          {MATTERS.map((m) => (
            <tr
              key={m.id}
              onClick={() => openRecord({ kind: "matter", id: m.id, label: m.title })}
              aria-selected={openId === m.id}
              className="cursor-pointer border-line transition-colors not-first:border-t hover:bg-surface aria-selected:bg-cta-soft"
            >
              <td className={td}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openRecord({ kind: "matter", id: m.id, label: m.title });
                  }}
                  className="rounded-sm font-medium text-ink"
                >
                  {m.title}
                </button>
              </td>
              <td className={td}>{clientById(m.clientId)?.name}</td>
              <td className={td}>{m.area}</td>
              <td className={td}>
                <span className="rounded-xs bg-surface-strong px-1.5 py-0.5 text-xs text-ink-2">{m.status}</span>
              </td>
              <td className={td}>{m.next ? `${m.next.label} ${m.next.date}` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-3 py-2.5 text-xs text-muted">
        {CHATS.length} chats across these matters. Open a matter to see its chats and start a new one.
      </p>
    </div>
  );
}

function Empty({ slug }: { slug: string }) {
  const { startChat } = useShell();
  const mod = moduleBySlug(slug)!;
  return (
    <div className="rounded-lg border border-dashed border-line-ink">
      <EmptyState
        art={<ProductLogo product={mod.product} size={44} />}
        title={`Nothing in ${mod.label} yet`}
        action={
          mod.start ? (
            <Button variant="primary" onClick={() => startChat(mod.start!.prompt)}>
              {mod.start.label}
            </Button>
          ) : null
        }
      >
        {mod.label} is on its way. You can start the work in chat now, and it will be filed here when {mod.label} opens.
      </EmptyState>
    </div>
  );
}
