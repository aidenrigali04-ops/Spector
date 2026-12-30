"use client";

import { useId, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar, Badge, Button, Callout, Dialog, DialogClose, Field, Input, Select, TBody, TD, TH, THead, Table } from "@/components/ui";
import { cancelInvite, changeRole, inviteMember, removeMember, resendInvite, type TeamResult } from "./actions";

/** A person on the team as the screen shows them. */
export interface TeamRow {
  userId: string;
  name: string;
  email: string;
  title: string | null;
  role: string;
  roleLabel: string;
  invited: boolean;
  /** The invitation can't be taken up any more: sending it again starts a new 7 days. */
  ended: boolean;
}

export interface RoleOption {
  value: string;
  label: string;
}

/**
 * The team: everyone at the firm, their role and whether they've joined. Owners and admins change roles, resend or
 * cancel an invite and remove people; only an owner touches an owner. Nobody changes their own row.
 */
export function TeamTable({
  members,
  viewerId,
  viewerIsOwner,
  canManage,
  roles,
}: {
  members: TeamRow[];
  viewerId: string;
  viewerIsOwner: boolean;
  canManage: boolean;
  /** The roles the viewer may give (an owner's include Owner). */
  roles: RoleOption[];
}) {
  const { notify } = useShell();
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TeamRow | null>(null);

  const run = async (key: string, action: () => Promise<TeamResult>) => {
    setBusy(key);
    let result: TeamResult;
    try {
      result = await action();
    } catch {
      result = { ok: false, error: "Something went wrong. Try again." };
    }
    setBusy(null);
    notify(result.ok ? result.message : result.error, result.ok ? undefined : { tone: "danger" });
    return result.ok;
  };

  const manages = (m: TeamRow) => canManage && m.userId !== viewerId && (m.role !== "owner" || viewerIsOwner);

  return (
    <div className="rounded-lg border border-line bg-card">
      <Table label="Team">
        <THead>
          <tr>
            <TH>Name</TH>
            <TH>Role</TH>
            <TH>Status</TH>
            {canManage ? (
              <TH>
                <span className="sr-only">Actions</span>
              </TH>
            ) : null}
          </tr>
        </THead>
        <TBody>
          {members.map((m) => {
            const name = m.name || m.email || "Former member";
            const mine = manages(m);
            // An invite's role is changed by cancelling and inviting again.
            const roleEditable = mine && !m.invited;
            // Someone keeps a role they already hold even when it isn't offered (Member, or Owner to an admin).
            const options = roles.some((r) => r.value === m.role) ? roles : [{ value: m.role, label: m.roleLabel, disabled: true }, ...roles];
            return (
              <tr key={m.userId}>
                <TD>
                  <span className="flex items-center gap-2.5">
                    <Avatar name={name} size="sm" />
                    <span className="flex min-w-0 flex-col leading-tight">
                      <span className="truncate font-medium text-ink">
                        {name}
                        {m.userId === viewerId ? <span className="ml-1.5 font-normal text-muted">(you)</span> : null}
                      </span>
                      <span className="truncate text-xs text-muted">
                        {m.email}
                        {m.title ? ` · ${m.title}` : ""}
                      </span>
                    </span>
                  </span>
                </TD>
                <TD>
                  {roleEditable ? (
                    <Select
                      aria-label={`Role for ${name}`}
                      className="w-36"
                      value={m.role}
                      options={options}
                      disabled={busy !== null}
                      onValueChange={(role) => {
                        if (role !== m.role) void run(`role:${m.userId}`, () => changeRole(m.userId, role));
                      }}
                    />
                  ) : (
                    <Badge tone={m.role === "owner" || m.role === "admin" ? "blue" : "neutral"}>{m.roleLabel}</Badge>
                  )}
                </TD>
                <TD>{m.ended ? <Badge tone="neutral">Invite ended</Badge> : m.invited ? <Badge tone="warn">Invited</Badge> : <Badge tone="ok">Active</Badge>}</TD>
                {canManage ? (
                  <TD align="right" className="whitespace-nowrap">
                    {mine && m.invited ? (
                      <span className="inline-flex gap-1">
                        <Button size="sm" variant="ghost" loading={busy === `resend:${m.userId}`} disabled={busy !== null} onClick={() => void run(`resend:${m.userId}`, () => resendInvite(m.userId))}>
                          Resend
                        </Button>
                        <Button size="sm" variant="ghost" loading={busy === `cancel:${m.userId}`} disabled={busy !== null} onClick={() => void run(`cancel:${m.userId}`, () => cancelInvite(m.userId))}>
                          Cancel invite
                        </Button>
                      </span>
                    ) : mine ? (
                      <Button size="sm" variant="ghost" className="text-danger" disabled={busy !== null} onClick={() => setRemoving(m)}>
                        Remove
                      </Button>
                    ) : null}
                  </TD>
                ) : null}
              </tr>
            );
          })}
        </TBody>
      </Table>
      <Dialog
        open={removing !== null}
        onOpenChange={(open) => (open ? undefined : setRemoving(null))}
        title={removing ? `Remove ${removing.name || removing.email}?` : "Remove"}
        description="They lose access to the firm at once. What they did stays, under their name. If they join again, they start on no matter's team."
        footer={
          <>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              loading={removing !== null && busy === `remove:${removing.userId}`}
              onClick={async () => {
                if (!removing) return;
                const done = await run(`remove:${removing.userId}`, () => removeMember(removing.userId));
                if (done) setRemoving(null);
              }}
            >
              Remove
            </Button>
          </>
        }
      />
    </div>
  );
}

/** "Invite someone": an email and a role. */
export function InviteButton({ roles }: { roles: RoleOption[] }) {
  const { notify } = useShell();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(roles.some((r) => r.value === "staff") ? "staff" : (roles[0]?.value ?? ""));
  const [saving, setSaving] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const reset = () => {
    setEmail("");
    setEmailError(null);
    setFailed(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
      trigger={<Button variant="primary">Invite someone</Button>}
      title="Invite someone"
      description="Someone new gets an email to set a password, then joins when they first sign in."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving}>
            Send invite
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          setSaving(true);
          setEmailError(null);
          setFailed(null);
          let result: TeamResult;
          try {
            result = await inviteMember({ email, role });
          } catch {
            result = { ok: false, error: "Couldn't send the invite. Try again." };
          }
          setSaving(false);
          if (result.ok) {
            setOpen(false);
            reset();
            notify(result.message);
          } else if (result.field === "email") {
            setEmailError(result.error);
          } else {
            setFailed(result.error);
          }
        }}
      >
        <Field label="Email" error={emailError}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              type="email"
              autoComplete="off"
              autoFocus
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
            />
          )}
        </Field>
        <Field label="Role">
          {({ id, describedBy }) => <Select id={id} aria-describedby={describedBy} value={role} options={roles} onValueChange={setRole} />}
        </Field>
        {failed ? <Callout tone="danger">{failed}</Callout> : null}
      </form>
    </Dialog>
  );
}
