"use client";

import { agreementsHref, ago, lastStepText, money, until } from "@spector/core/agreements";
import { clsx } from "clsx";
import { Copy, MoreHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementRow } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import { Badge, Menu, MenuContent, MenuItem, MenuTrigger } from "../ui";
import { RecipientStack } from "./recipients";
import { StatusPill } from "./status-pill";

/** Recent agreements as a table: each with its client and matter, status, who it waits on, value, owner and last step. */
export function AgreementTable({ agreements, now, timeZone }: { agreements: AgreementRow[]; now: Date; timeZone: string }) {
  const router = useRouter();
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full min-w-[860px] border-collapse text-sm">
        <caption className="sr-only">Agreements</caption>
        <thead>
          <tr className="text-left">
            {["Name", "Status", "Recipients", "Value", "Owner", "Last activity", ""].map((h, i) => (
              <th
                key={h || i}
                scope="col"
                className={clsx(
                  "h-9 border-b border-line px-3 text-xs font-medium whitespace-nowrap text-muted first:pl-4 last:pr-2",
                  h === "Value" && "text-right",
                )}
              >
                {h || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {agreements.map((a) => (
            <tr
              key={a.id}
              className="group cursor-pointer hover:bg-surface/60"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a,button,[role=menu]")) return;
                router.push(`/agreements/${a.id}`);
              }}
            >
              <td className="max-w-[320px] border-b border-line py-2.5 pr-3 pl-4">
                <Link href={`/agreements/${a.id}`} title={a.title} className="block truncate font-medium text-ink hover:underline">
                  {a.title}
                </Link>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {a.client_name}
                  {a.matter_number ? ` · ${a.matter_number} ${a.matter_title}` : ""}
                </p>
              </td>
              <td className="border-b border-line px-3">
                <div className="flex flex-col items-start gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <StatusPill status={a.status} />
                    {/* The reader's to sign or approve now, as the database's turn rule says; or a draft's approval. */}
                    {a.approval_hold === "mine" ? (
                      <Badge tone="blue">Your approval</Badge>
                    ) : a.my_turn ? (
                      <Badge tone="blue">Your turn</Badge>
                    ) : a.approval_hold === "pending" ? (
                      <Badge>Awaiting approval</Badge>
                    ) : a.approval_hold === "changes" ? (
                      <Badge tone="warn">Changes asked</Badge>
                    ) : null}
                  </span>
                  {a.expires_at && (a.status === "sent" || a.status === "viewed") ? (
                    <span className="text-[11px] text-muted">Expires {until(a.expires_at, now, timeZone)}</span>
                  ) : null}
                </div>
              </td>
              <td className="border-b border-line px-3">
                <RecipientStack recipients={a.recipients} />
              </td>
              <td className="border-b border-line px-3 text-right tabular-nums">
                {a.value_cents !== null ? money(a.value_cents, a.currency) : <span className="text-faint">—</span>}
              </td>
              <td className="border-b border-line px-3 whitespace-nowrap text-ink-2">{a.owner_name ?? "—"}</td>
              <td className="max-w-[200px] border-b border-line px-3">
                <p className="truncate text-ink-2" title={lastStepText(a.last_event_kind, a.last_event_actor)}>
                  {lastStepText(a.last_event_kind, a.last_event_actor)}
                </p>
                <p className="text-xs text-muted">{ago(a.last_activity_at, now, timeZone)}</p>
              </td>
              <td className="border-b border-line pr-2 pl-1">
                <AgreementRowMenu agreement={a} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What can be done with an agreement from its row or card. */
export function AgreementRowMenu({ agreement, className }: { agreement: AgreementRow; className?: string }) {
  const router = useRouter();
  const { notify } = useShell();
  const remove = async () => {
    const r = await agreementAction("delete_agreement", { agreement_id: agreement.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Moved “${agreement.title}” to the trash`);
    router.refresh();
  };
  const duplicate = async () => {
    const r = await agreementAction("duplicate_agreement", { agreement_id: agreement.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made a copy of “${agreement.title}”`);
    router.push(`/agreements/${(r.data as { agreement_id: string }).agreement_id}`);
  };
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`More for ${agreement.title}`}
          className={clsx("inline-flex size-8 items-center justify-center rounded-md text-icon opacity-70 group-hover:opacity-100 hover:bg-surface-strong focus-visible:opacity-100", className)}
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => router.push(`/agreements/${agreement.id}`)}>Open</MenuItem>
        <MenuItem onSelect={() => router.push(agreementsHref({ client: agreement.client_id }))}>
          More for {agreement.client_name}
        </MenuItem>
        <MenuItem onSelect={duplicate}>
          <Copy aria-hidden />
          Duplicate
        </MenuItem>
        <MenuItem onSelect={remove} destructive>
          <Trash2 aria-hidden />
          Move to trash
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
