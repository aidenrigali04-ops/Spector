"use client";

import { Briefcase, Building2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PersonSearch } from "../calendar/person-search";
import { Avatar, Button, Dialog, Select, Skeleton } from "../ui";
import type { DocFiling } from "./doc-title-bar";
import { DOC_ROLES, ROLE_LABELS, type DocRole } from "./roles";
import { askShares, SHARE_MESSAGES, type SharesView } from "./share-data";
import type { ShareOp } from "@/server/docs/shares";

/** A person's role, or taking their share away. */
const REMOVE = "remove";

const ROLE_OPTIONS = DOC_ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })).reverse();

/**
 * File > Share, as Google Docs' Share dialog has it (Slice 5b): add people, set each one's role, and set what
 * everyone else may do. Sharing never opens a wall, so Add people offers only those who can open the document;
 * everyone who can open it and isn't listed has the general access. Anyone who can open the document sees who has
 * which access; only editors change it.
 */
export function ShareDialog({
  docId,
  title,
  filing,
  viewerId,
  onClose,
  onRole,
  notify,
  unfinished,
}: {
  docId: string;
  title: string;
  filing: DocFiling;
  viewerId: string;
  onClose: () => void;
  /** What the signed-in person may do now, after a change (they may have changed their own). */
  onRole: (role: DocRole) => void;
  notify: (message: string, tone?: "danger") => void;
  /** What's left to do in it before anyone else reads it. */
  unfinished?: React.ReactNode;
}) {
  const [shares, setShares] = useState<SharesView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [addAs, setAddAs] = useState<DocRole>("editor");
  const say = useRef(notify);
  const tellRole = useRef(onRole);
  useEffect(() => {
    say.current = notify;
    tellRole.current = onRole;
  });

  useEffect(() => {
    let live = true;
    void askShares(docId).then((answer) => {
      if (!live) return;
      if ("error" in answer) setFailed(SHARE_MESSAGES[answer.error]);
      else {
        setShares(answer.shares);
        tellRole.current(answer.shares.you);
      }
    });
    return () => {
      live = false;
    };
  }, [docId]);

  const change = async (op: ShareOp) => {
    if (busy) return;
    setBusy(true);
    const answer = await askShares(docId, op);
    setBusy(false);
    if ("error" in answer) {
      say.current(SHARE_MESSAGES[answer.error], "danger");
      return;
    }
    setShares(answer.shares);
    tellRole.current(answer.shares.you);
  };

  const mayChange = shares?.you === "editor";
  const where =
    filing.kind === "matter" ? `documents on ${filing.label}` : `${filing.label}'s documents`;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      // An Esc while Add people's list shows closes the list, not the dialog.
      onEscapeKeyDown={(e) => {
        if ((e.target as HTMLElement | null)?.dataset?.listOpen) e.preventDefault();
      }}
      title={`Share “${title}”`}
      width={520}
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {failed}
        </p>
      ) : !shares ? (
        <div role="status" className="grid gap-3" aria-busy="true" aria-label="Loading who has access">
          <Skeleton className="h-9" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {unfinished}
          {mayChange ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <PersonSearch
                    members={shares.candidates}
                    exclude={new Set()}
                    onPick={(person) =>
                      void change({ op: "share", person: person.id, role: addAs })
                    }
                    label="Add people"
                    placeholder="Add people"
                  />
                </div>
                <div className="w-36 shrink-0">
                  <Select
                    aria-label="Add them as"
                    value={addAs}
                    onValueChange={(value) => setAddAs(value as DocRole)}
                    options={ROLE_OPTIONS}
                  />
                </div>
              </div>
              <p className="pl-6 text-xs text-muted">
                Only people who can open {where} are listed.
              </p>
            </div>
          ) : (
            <p className="text-sm text-ink-2">
              You&apos;re {shares.you === "commenter" ? "a commenter" : "a viewer"} here. Only
              editors can change who has access.
            </p>
          )}

          <section aria-labelledby="share-people" className="flex flex-col gap-1">
            <h3 id="share-people" className="text-sm font-medium text-ink">
              People with access
            </h3>
            <ul className="flex flex-col">
              <PersonRow name={shares.owner.name} you={shares.owner.id === viewerId}>
                <span className="px-2 text-sm text-ink-2">Owner</span>
              </PersonRow>
              {shares.people.map((p) => (
                <PersonRow key={p.id} name={p.name} you={p.id === viewerId}>
                  {mayChange ? (
                    <div className="w-36 shrink-0">
                      <Select
                        aria-label={`Access for ${p.name}`}
                        value={p.role}
                        disabled={busy}
                        onValueChange={(value) =>
                          void change({
                            op: "share",
                            person: p.id,
                            role: value === REMOVE ? null : (value as DocRole),
                          })
                        }
                        options={[
                          ...ROLE_OPTIONS,
                          { value: REMOVE, label: "Remove", hint: "Uses general access" },
                        ]}
                      />
                    </div>
                  ) : (
                    <span className="px-2 text-sm text-ink-2">{ROLE_LABELS[p.role]}</span>
                  )}
                </PersonRow>
              ))}
            </ul>
          </section>

          <section aria-labelledby="share-general" className="flex flex-col gap-1">
            <h3 id="share-general" className="text-sm font-medium text-ink">
              General access
            </h3>
            <div className="flex items-center gap-3 py-1.5">
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-icon">
                {filing.kind === "matter" ? (
                  <Briefcase aria-hidden className="size-4" />
                ) : (
                  <Building2 aria-hidden className="size-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink">Everyone else who can open {where}</p>
                <p className="text-xs text-muted">
                  The matter&apos;s walls decide who can open it. Sharing never changes that.
                </p>
              </div>
              {mayChange ? (
                <div className="w-36 shrink-0">
                  <Select
                    aria-label="General access"
                    value={shares.general}
                    disabled={busy}
                    onValueChange={(value) =>
                      void change({ op: "general", role: value as DocRole })
                    }
                    options={ROLE_OPTIONS}
                  />
                </div>
              ) : (
                <span className="px-2 text-sm text-ink-2">{ROLE_LABELS[shares.general]}</span>
              )}
            </div>
          </section>
        </div>
      )}
    </Dialog>
  );
}

function PersonRow({
  name,
  you,
  children,
}: {
  name: string;
  you: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 py-1.5">
      <Avatar name={name} size="md" />
      <span className="min-w-0 flex-1 truncate text-sm text-ink">
        {name}
        {you ? <span className="text-muted"> (you)</span> : null}
      </span>
      {children}
    </li>
  );
}
