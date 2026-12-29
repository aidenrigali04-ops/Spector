"use client";

import { clsx } from "clsx";
import { Check, MoreHorizontal } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useRef, useState } from "react";
import { changePartyRole, removeParty, restoreParty, type PartyDone } from "@/app/(paper)/(app)/matters/actions";
import type { PartyRole } from "@/server/crm/conflicts";
import type { MatterParty } from "@/server/crm/matter-record";
import { OtherNamesDialog, type Named } from "./other-names";
import { useShell } from "../shell/shell-context";
import { floating, menuItem, menuItemDanger, menuLabel, menuSeparator, Tip } from "../ui";
import { ON_CARD_HOVER } from "./log-sheets";
import { PARTY_ROLE, PARTY_ROLE_ORDER } from "./record-parts";

/*
 * A party's ⋯ on a matter's Parties card: its role, changed in place, and Remove, which takes it off
 * the matter with Undo. Changes show at once and are put back if the server refuses them; each
 * action reads the record again when it's done.
 */

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

export interface PartyChanges {
  /** The parties still shown: one just removed is gone at once. */
  visible: (parties: MatterParty[]) => MatterParty[];
  /** Its role, including a change still on its way. */
  role: (party: MatterParty) => PartyRole;
  change: (party: MatterParty, role: PartyRole) => Promise<void>;
  /** `from` is the menu's button: the keyboard moves to the list (or Add, if it's the last), since the row is going. */
  remove: (party: MatterParty, from: HTMLElement | null) => Promise<void>;
}

/** The record's party changes: one for the record, though its cards show in two places. */
export function usePartyChanges(matter: { id: string; name: string }, parties: MatterParty[]): PartyChanges {
  const { notify } = useShell();
  const [roles, setRoles] = useState<ReadonlyMap<string, PartyRole>>(new Map());
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  // A fresh read of the record is the truth: what was waiting for it is done.
  const [read, setRead] = useState(parties);
  if (parties !== read) {
    setRead(parties);
    setRoles(new Map());
    setRemoved(new Set());
  }
  const shown = (id: string, show: boolean) =>
    setRemoved((all) => {
      const next = new Set(all);
      if (show) next.delete(id);
      else next.add(id);
      return next;
    });
  const attempt = async (work: () => Promise<PartyDone>): Promise<PartyDone> => {
    try {
      return await work();
    } catch {
      return { ok: false, message: OFFLINE };
    }
  };

  return {
    visible: (list) => list.filter((p) => !removed.has(p.id)),
    role: (party) => roles.get(party.id) ?? party.role,
    change: async (party, role) => {
      const before = roles.get(party.id) ?? party.role;
      if (role === before) return;
      setRoles((all) => new Map(all).set(party.id, role));
      const result = await attempt(() => changePartyRole({ id: party.id, expected: before, role }));
      if (!result.ok) {
        // Back to what the record says: a refusal because someone else changed it reads the record again,
        // and pinning the old role over that would send a stale one next time.
        setRoles((all) => {
          const next = new Map(all);
          next.delete(party.id);
          return next;
        });
        notify(result.message, { tone: "danger" });
        return;
      }
      notify("Role changed");
    },
    remove: async (party, from) => {
      const section = from?.closest("section");
      const others = parties.filter((p) => p.id !== party.id && !removed.has(p.id)).length;
      (others ? section?.querySelector<HTMLElement>("[data-parties-root]") : section?.querySelector<HTMLElement>('button[aria-label="Add party"]'))?.focus();
      shown(party.id, false);
      const result = await attempt(() => removeParty(party.id));
      if (!result.ok) {
        shown(party.id, true);
        notify(result.message, { tone: "danger" });
        return;
      }
      notify(`Removed from ${matter.name}`, {
        undo: {
          run: async () => {
            const back = await attempt(() => restoreParty(party.id));
            if (!back.ok) return false;
            shown(party.id, true);
            return true;
          },
          done: `Added back to ${matter.name}`,
        },
      });
    },
  };
}

/** A party row's ⋯: change its role, or take it off the matter. */
export function PartyMenu({ party, role, changes }: { party: MatterParty; role: PartyRole; changes: PartyChanges }) {
  const trigger = useRef<HTMLButtonElement>(null);
  /** The row is going: the menu doesn't hand focus back to its button. */
  const leaving = useRef(false);
  const [naming, setNaming] = useState(false);
  // An organization named only here keeps its other names on this matter; a client's or a person's go with them.
  const named: Named | null =
    party.kind === "organization" ? { kind: "party", id: party.id, name: party.name } : party.recordId ? { kind: party.kind, id: party.recordId, name: party.name } : null;
  return (
    <>
    {/* Not modal, as a contact's: the card behind it stays readable to a screen reader. */}
    <DropdownMenu.Root modal={false}>
      <Tip label="Role and more" side="left">
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={`Actions for ${party.name}, ${PARTY_ROLE[role]}`}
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
          <DropdownMenu.Label className={menuLabel}>Change role</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={role} onValueChange={(value) => void changes.change(party, value as PartyRole)}>
            {PARTY_ROLE_ORDER.map((r) => (
              <DropdownMenu.RadioItem key={r} value={r} className={clsx(menuItem, "relative pr-2 pl-8")}>
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {PARTY_ROLE[r]}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item className={clsx(menuItem, "pl-8")} onSelect={() => setNaming(true)}>
            Also known as…
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={clsx(menuItemDanger, "pl-8")}
            onSelect={() => {
              leaving.current = true;
              void changes.remove(party, trigger.current);
            }}
          >
            Remove from matter
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    {named ? <OtherNamesDialog of={named} names={party.aliases} open={naming} onOpenChange={setNaming} /> : null}
    </>
  );
}
