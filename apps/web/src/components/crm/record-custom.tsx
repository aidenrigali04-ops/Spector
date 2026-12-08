"use client";

import { checkCustomValue, customName, type CustomProperty, type CustomPropertyType, type EditableObject, type PropertyValue } from "@spector/core";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { Member } from "@/server/crm/members";
import type { RecordCustom } from "@/server/crm/record-custom";
import { Button, Input, Sheet } from "../ui";
import { EditableProperty, NO_VALUE, ReadOnlyProperty, type PropertyChoices, type PropertyDef, type PropertyInput } from "./properties";

/*
 * The firm's own properties on a record, as HubSpot shows a record's custom properties: those the firm's layout
 * picks in About, after Spector's own, and every property in All properties ("View all properties"), each in
 * its group and found by name. They edit where they are, with history, as the built-in ones do.
 */

const INPUT: Record<CustomPropertyType, PropertyInput> = { text: "text", number: "number", money: "money", date: "date", choice: "choice", person: "member" };


/** One of the firm's properties as a record edits it, named `properties.<key>` as update_property and the history name it. */
export function customDef(d: CustomProperty): PropertyDef {
  return {
    key: customName(d.key),
    label: d.label,
    input: INPUT[d.type],
    ...(d.type === "choice" ? { options: [...d.options, { value: NO_VALUE, label: "Not set" }] } : {}),
    ...(d.type === "person" ? { empty: "No one" } : {}),
    ...(d.description ? { description: d.description } : {}),
    check: (value) => checkCustomValue(d, value),
  };
}

/** Who a person property can be: anyone at the firm. */
export function memberChoices(members: readonly Member[]): PropertyChoices {
  return { attorneys: members.map((m) => ({ value: m.id, label: m.name })), practices: [] };
}

const valueOf = (custom: RecordCustom, key: string) => (custom.values[key] ?? null) as PropertyValue;

interface Shared {
  object: EditableObject;
  id: string;
  custom: RecordCustom;
  members: readonly Member[];
  timeZone: string;
  readOnly: boolean;
  onSaved: () => void;
}

/** The properties of the firm's that About shows, in the layout's order. */
export function CustomAbout({ object, id, custom, members, timeZone, readOnly, onSaved }: Shared) {
  const choices = useMemo(() => memberChoices(members), [members]);
  const byKey = new Map(custom.defs.map((d) => [d.key, d]));
  return custom.about.map((key) => {
    const d = byKey.get(key);
    if (!d) return null;
    const def = customDef(d);
    return readOnly ? (
      <ReadOnlyProperty key={def.key} def={def} value={valueOf(custom, key)} choices={choices} />
    ) : (
      <EditableProperty key={def.key} object={object} id={id} def={def} value={valueOf(custom, key)} choices={choices} timeZone={timeZone} onSaved={onSaved} />
    );
  });
}

/** One of Spector's own properties as All properties lists it, with its value. */
export interface BuiltInProperty {
  def: PropertyDef;
  value: PropertyValue;
}

const NOUN: Record<EditableObject, string> = { client: "Client", person: "Contact", matter: "Matter" };

/**
 * "All properties": a sheet of every property the record has, Spector's own first and then the firm's in their
 * groups, found by name, each editable where it is.
 */
export function AllProperties({
  name,
  builtIn,
  choices,
  ...shared
}: Shared & {
  /** The record's name, for the sheet's title. */
  name: string;
  builtIn: BuiltInProperty[];
  /** Who and what Spector's own properties can be. */
  choices: PropertyChoices;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const people = useMemo(() => memberChoices(shared.members), [shared.members]);
  const { object, id, custom, timeZone, readOnly, onSaved } = shared;

  const needle = query.trim().toLowerCase();
  const matches = (label: string) => !needle || label.toLowerCase().includes(needle);
  const groups: { name: string; items: { def: PropertyDef; value: PropertyValue; choices: PropertyChoices; description?: string }[] }[] = [
    { name: `${NOUN[object]} information`, items: builtIn.map((p) => ({ ...p, choices })) },
  ];
  for (const d of custom.defs) {
    const item = { def: customDef(d), value: valueOf(custom, d.key), choices: people, description: d.description ?? undefined };
    const group = groups.find((g) => g.name === d.group && g !== groups[0]);
    if (group) group.items.push(item);
    else groups.push({ name: d.group, items: [item] });
  }
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => matches(i.def.label)) })).filter((g) => g.items.length);

  return (
    <>
      <Button variant="link" size="sm" className="mt-3" onClick={() => setOpen(true)}>
        All properties
      </Button>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
        title="All properties"
        description={name}
        width={480}
      >
        <Input
          aria-label="Search properties"
          autoFocus
          type="search"
          leading={<Search aria-hidden className="size-3.5" />}
          placeholder="Search properties"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        {shown.length ? (
          shown.map((g) => (
            <section key={g.name} aria-label={g.name} className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-muted">{g.name}</h3>
              <div className="flex flex-col gap-3">
                {g.items.map((i) => (
                  <div key={i.def.key}>
                    <dl>
                      {readOnly ? (
                        <ReadOnlyProperty def={i.def} value={i.value} choices={i.choices} />
                      ) : (
                        <EditableProperty object={object} id={id} def={i.def} value={i.value} choices={i.choices} timeZone={timeZone} onSaved={onSaved} />
                      )}
                    </dl>
                    {i.description ? <p className="mt-0.5 text-xs text-muted">{i.description}</p> : null}
                  </div>
                ))}
              </div>
            </section>
          ))
        ) : (
          <p className="mt-5 text-sm text-muted">No property is called that.</p>
        )}
      </Sheet>
    </>
  );
}
