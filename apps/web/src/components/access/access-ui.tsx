"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { accessAction } from "@/app/(paper)/(app)/settings/access/actions";
import type { AccessInput, AccessRequest, Share } from "@/server/access";
import { useShell } from "../shell/shell-context";
import { Badge, Button, Field, Input, Select, Textarea } from "../ui";

/*
 * Shares and access requests (firm setup, slice 4): the pieces the matter's file, its not-found page, a conflict
 * result and Settings → Access share. Each step is one server action; the database decides who may.
 */

export const ACCESS_COPY = {
  shared: (name: string) => `Shared with ${name}.`,
  revoked: "Share ended.",
  approved: { shared: "Approved. They can open the matter now.", team: "Approved and added to the team.", already: "Approved. They could already open it." },
  declined: "Request declined.",
  withdrawn: "Request taken back.",
  asked: "Asked. If you can't open it now, its lead will see your request.",
  askedConflicts: "Asked. Each matter's lead will see your request.",
  reviewed: "Access review recorded.",
  source: { link: "from a link", conflict: "from a conflict check" },
} as const;

/** Runs one access step, says how it went, and reads the page again. */
export function useAccessStep() {
  const router = useRouter();
  const { notify } = useShell();
  const [busy, start] = useTransition();
  const run = (input: AccessInput, done: string | ((data: unknown) => string), after?: () => void) =>
    start(async () => {
      const r = await accessAction(input);
      if (!r.ok) {
        notify(r.message);
        router.refresh();
        return;
      }
      notify(typeof done === "function" ? done(r.data) : done);
      after?.();
      router.refresh();
    });
  return { busy, run };
}

/** The last day it holds. A share ends with that day's last second, a cover as the next day starts: a second before either is that day. */
export function untilWords(iso: string | null, timeZone: string): string {
  if (!iso) return "Until ended";
  return `Until ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(Date.parse(iso) - 1000))}`;
}

/** A share on the list: who, until when, who granted it, and End share for those who may. */
export function ShareRow({ share, timeZone, canEnd, record }: { share: Share; timeZone: string; canEnd: boolean; record?: string }) {
  const { busy, run } = useAccessStep();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="font-medium text-ink">{record ?? share.grantee}</span>
        <span className="text-muted">
          {" "}
          · {untilWords(share.endsAt, timeZone)} · shared by {share.grantedBy}
        </span>
      </span>
      {canEnd ? (
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ op: "revoke", grant_id: share.id }, ACCESS_COPY.revoked)} aria-label={`End ${share.grantee}'s share`}>
          End share
        </Button>
      ) : null}
    </li>
  );
}

/** Share a matter or a client with a firm member, until a day or until someone ends it. */
export function ShareForm({
  target,
  people,
  clients,
  label = "Share",
}: {
  target: { op: "share_matter"; matterId: string } | { op: "share_client" };
  people: { id: string; name: string }[];
  clients?: { id: string; name: string }[];
  label?: string;
}) {
  const { busy, run } = useAccessStep();
  const [person, setPerson] = useState("");
  const [client, setClient] = useState("");
  const [until, setUntil] = useState("");
  const formId = useId();
  const ready = person !== "" && (target.op === "share_matter" || client !== "");
  return (
    <form
      id={formId}
      aria-label={target.op === "share_client" ? "Share a client" : "Share this matter"}
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        const name = people.find((p) => p.id === person)?.name ?? "them";
        const input: AccessInput =
          target.op === "share_matter"
            ? { op: "share_matter", matter_id: target.matterId, grantee_id: person, until: until || null }
            : { op: "share_client", client_id: client, grantee_id: person, until: until || null };
        run(input, ACCESS_COPY.shared(name), () => {
          setPerson("");
          setClient("");
          setUntil("");
        });
      }}
    >
      {target.op === "share_client" ? (
        <Field label="Client" className="w-56">
          {(ids) => <Select id={ids.id} value={client} onValueChange={setClient} placeholder="Choose a client" options={(clients ?? []).map((c) => ({ value: c.id, label: c.name }))} />}
        </Field>
      ) : null}
      <Field label="Person" className="w-56">
        {(ids) => <Select id={ids.id} value={person} onValueChange={setPerson} placeholder="Choose someone" options={people.map((p) => ({ value: p.id, label: p.name }))} />}
      </Field>
      <Field label="Until" optional hint="Left empty, it lasts until someone ends it." className="w-44">
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />}
      </Field>
      <Button type="submit" variant="primary" disabled={!ready || busy}>
        {label}
      </Button>
    </form>
  );
}

/** A waiting request: who asked, from where, and Approve (with an optional end day) or Decline, in one click each. */
export function RequestRow({ request, timeZone, showMatter }: { request: AccessRequest; timeZone: string; showMatter?: boolean }) {
  const { busy, run } = useAccessStep();
  const [until, setUntil] = useState("");
  const asked = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(request.createdAt));
  return (
    <li className="flex flex-col gap-2 px-3 py-2.5 text-sm" aria-label={`${request.requester} asks for ${request.matterLabel ?? "a matter"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-medium text-ink">{request.requester}</span>
          <span className="text-muted">
            {" "}
            asked {ACCESS_COPY.source[request.source]}, {asked}
            {showMatter && request.matterLabel ? ` · ${request.matterLabel}` : ""}
          </span>
        </span>
      </div>
      {request.note ? <p className="text-ink-2">“{request.note}”</p> : null}
      <div className="flex flex-wrap items-end gap-2">
        <Input
          type="date"
          aria-label={`Until, for ${request.requester}`}
          value={until}
          onChange={(e) => setUntil(e.target.value)}
          className="w-40"
          title="Optional: the day the access ends"
        />
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            run({ op: "decide", request_id: request.id, approve: true, until: until || null }, (data) =>
              data === "team" ? ACCESS_COPY.approved.team : data === "already" ? ACCESS_COPY.approved.already : ACCESS_COPY.approved.shared,
            )
          }
        >
          Approve
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ op: "decide", request_id: request.id, approve: false, until: null }, ACCESS_COPY.declined)}>
          Decline
        </Button>
      </div>
    </li>
  );
}

const STATUS: Record<AccessRequest["status"], [string, "neutral" | "ok" | "warn" | "danger"]> = {
  pending: ["Waiting", "warn"],
  approved: ["Approved", "ok"],
  declined: ["Declined", "danger"],
  withdrawn: ["Taken back", "neutral"],
};

/** One of the member's own requests. A matter they still can't open isn't named. */
export function MyRequestRow({ request, timeZone }: { request: AccessRequest; timeZone: string }) {
  const { busy, run } = useAccessStep();
  const [word, tone] = STATUS[request.status];
  const asked = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(request.createdAt));
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
      <span className="min-w-0">
        <span className="font-medium text-ink">{request.matterLabel ?? "A matter you can't open yet"}</span>
        <span className="text-muted">
          {" "}
          · asked {ACCESS_COPY.source[request.source]}, {asked}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <Badge tone={tone}>{word}</Badge>
        {request.status === "pending" ? (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ op: "withdraw", request_id: request.id }, ACCESS_COPY.withdrawn)}>
            Take back
          </Button>
        ) : null}
      </span>
    </li>
  );
}

/** Ask for a matter from its link. The answer is the same whether or not the matter is there. */
export function AskForAccess({ matterId }: { matterId: string }) {
  const { busy, run } = useAccessStep();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) return <p role="status" className="text-sm text-ink-2">{ACCESS_COPY.asked}</p>;
  if (!open)
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Ask for access
      </Button>
    );
  return (
    <form
      aria-label="Ask for access"
      className="flex w-full max-w-md flex-col gap-3 text-left"
      onSubmit={(e) => {
        e.preventDefault();
        run({ op: "request", matter_id: matterId, note: note || null }, ACCESS_COPY.asked, () => setSent(true));
      }}
    >
      <Field label="Why you need it" optional>
        {(ids) => <Textarea id={ids.id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          Send request
        </Button>
        <Button type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** From a conflict result whose matches sit on matters the member can't open: ask each matter's lead. */
export function AskFromConflicts({ matterId }: { matterId: string }) {
  const { busy, run } = useAccessStep();
  const [sent, setSent] = useState(false);
  if (sent) return <span role="status">{ACCESS_COPY.askedConflicts}</span>;
  return (
    <Button size="xs" variant="link" disabled={busy} onClick={() => run({ op: "request_conflicts", matter_id: matterId, note: null }, ACCESS_COPY.askedConflicts, () => setSent(true))}>
      Ask for access
    </Button>
  );
}
