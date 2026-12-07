"use client";

import { CONTACT_ROLES } from "@spector/core";
import { clsx } from "clsx";
import { Check, MoreHorizontal } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { linkPerson, setContactRoles, unlinkPerson, type ContactRole, type Done } from "@/app/(paper)/(app)/clients/connect-actions";
import type { PersonSummary } from "@/server/crm/client-record";
import { useShell } from "../shell/shell-context";
import { floating, menuItem, menuItemDanger, menuLabel, menuSeparator, Tip } from "../ui";
import { ON_CARD_HOVER } from "./log-sheets";
import { ROLE_LABEL } from "./record-parts";

/*
 * A contact's ⋯ on a client's People card: their roles at the client, checked on and off in place,
 * and Remove, which takes them off the client (they stay in People) with Undo. Changes show at once
 * and are put back if the server refuses them.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

export interface ContactChanges {
  /** The people still shown: someone just removed is gone at once. */
  visible: (people: PersonSummary[]) => PersonSummary[];
  /** Their roles, including a change still on its way. */
  roles: (person: PersonSummary) => ContactRole[];
  toggle: (person: PersonSummary, role: ContactRole, on: boolean) => Promise<void>;
  /** `from` is the menu's button: the keyboard moves to its list, since the row is going. */
  remove: (person: PersonSummary, from: HTMLElement | null) => Promise<void>;
}

/** The record's contact changes: one for the record, though its cards show in two places. */
export function useContactChanges(client: { id: string; name: string }, people: PersonSummary[], onChanged: () => void): ContactChanges {
  const { notify } = useShell();
  const [pending, setPending] = useState<ReadonlyMap<string, ContactRole[]>>(new Map());
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  // A fresh read of the record is the truth: what was waiting for it is done.
  const [read, setRead] = useState(people);
  if (people !== read) {
    setRead(people);
    setPending(new Map());
    setRemoved(new Set());
  }
  const shown = (id: string, show: boolean) =>
    setRemoved((all) => {
      const next = new Set(all);
      if (show) next.delete(id);
      else next.add(id);
      return next;
    });
  const attempt = async (work: () => Promise<Done>): Promise<Done> => {
    try {
      return await work();
    } catch {
      return { ok: false, message: OFFLINE };
    }
  };

  return {
    visible: (list) => list.filter((p) => !removed.has(p.id)),
    roles: (person) => pending.get(person.id) ?? person.roles,
    toggle: async (person, role, on) => {
      const before = pending.get(person.id) ?? person.roles;
      const after = CONTACT_ROLES.filter((r) => (r === role ? on : before.includes(r)));
      setPending((all) => new Map(all).set(person.id, after));
      const result = await attempt(() => setContactRoles({ clientId: client.id, personId: person.id, roles: after }));
      if (!result.ok) {
        setPending((all) => new Map(all).set(person.id, before));
        notify(result.message, { tone: "danger" });
        return;
      }
      onChanged();
    },
    remove: async (person, from) => {
      const roles = pending.get(person.id) ?? person.roles;
      from?.closest<HTMLElement>("[data-people-root]")?.focus();
      shown(person.id, false);
      const result = await attempt(() => unlinkPerson({ clientId: client.id, personId: person.id }));
      if (!result.ok) {
        shown(person.id, true);
        notify(result.message, { tone: "danger" });
        return;
      }
      onChanged();
      notify(`Removed from ${client.name}`, {
        undo: {
          run: async () => {
            const back = await attempt(() => linkPerson({ clientId: client.id, personId: person.id, roles }));
            if (!back.ok) return false;
            shown(person.id, true);
            onChanged();
            return true;
          },
          done: `Added back to ${client.name}`,
        },
      });
    },
  };
}

/** A contact row's ⋯: their roles at the client, then Remove from the client. */
export function ContactMenu({ person, clientName, changes }: { person: PersonSummary; clientName: string; changes: ContactChanges }) {
  const trigger = useRef<HTMLButtonElement>(null);
  /** The row is going: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  const roles = changes.roles(person);
  return (
    // Not modal: it stays open while roles are set, and the card behind it, which shows each one,
    // stays readable to a screen reader (a modal menu hides the page from it).
    <DropdownMenu.Root modal={false}>
      {/* To the left: above, it would cover the card's + Add once Esc hands the keyboard back. */}
      <Tip label="Roles and more" side="left">
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={`Actions for ${person.name}`}
            className={clsx(
              "-my-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon transition-opacity duration-[var(--dur-fast)] hover:bg-surface-strong hover:text-ink data-[state=open]:bg-surface-strong [&>svg]:size-4",
              ON_CARD_HOVER,
            )}
          >
            <MoreHorizontal aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(floating, "min-w-52")}
          onCloseAutoFocus={(e) => {
            if (leaving.current) e.preventDefault();
            leaving.current = false;
          }}
        >
          <DropdownMenu.Label className={menuLabel}>Roles at {clientName}</DropdownMenu.Label>
          {CONTACT_ROLES.map((role) => (
            <DropdownMenu.CheckboxItem
              key={role}
              checked={roles.includes(role)}
              onCheckedChange={(on) => void changes.toggle(person, role, on)}
              // Roles are set one after another: the menu stays open.
              onSelect={(e) => e.preventDefault()}
              className={clsx(menuItem, "relative pr-2 pl-8")}
            >
              <span className="absolute left-2 flex size-4 items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-4 text-cta" />
                </DropdownMenu.ItemIndicator>
              </span>
              {ROLE_LABEL[role]}
            </DropdownMenu.CheckboxItem>
          ))}
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item
            className={clsx(menuItemDanger, "pl-8")}
            onSelect={() => {
              leaving.current = true;
              void changes.remove(person, trigger.current);
            }}
          >
            Remove from {clientName}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
