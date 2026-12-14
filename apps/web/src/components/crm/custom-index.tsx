"use client";

import {
  customFilterProperties,
  withCustomColumns,
  type CustomProperty,
  type EditableObject,
  type FilterProperty,
  type PropertyValue,
  type TableColumns,
} from "@spector/core";
import { createContext, useContext, useMemo } from "react";
import type { IndexColumn } from "./index-table";
import { EditableCell, NO_VALUE, type PropertyChoices, type PropertyDef } from "./properties";
import { customDef } from "./record-custom";

/*
 * The firm's own properties in an index, as HubSpot's custom properties are: columns after Spector's own in Edit
 * columns, properties in More filters and Advanced filters, and choices in bulk Edit. The page reads the live ones
 * once and gives them here; the toolbar, the table and the bulk bar read them from here.
 */

export interface Person {
  value: string;
  label: string;
}

interface FirmProperties {
  /** The live properties of the index's kind of record, in their groups' order. */
  defs: readonly CustomProperty[];
  /** Everyone at the firm: who a person property can be. */
  members: readonly Person[];
}

const Context = createContext<FirmProperties>({ defs: [], members: [] });

export function FirmPropertiesProvider({ defs, members, children }: FirmProperties & { children: React.ReactNode }) {
  const value = useMemo(() => ({ defs: defs.filter((d) => !d.archived), members }), [defs, members]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useFirmProperties = () => useContext(Context);

/** More filters' and Advanced filters' properties: the index's own, then the firm's. A person property offers anyone at the firm. */
export function useFilterProperties(own: readonly FilterProperty[]): FilterProperty[] {
  const { defs, members } = useFirmProperties();
  return useMemo(
    () => [...own, ...customFilterProperties(defs).map((p) => (p.type === "member" ? { ...p, options: [...members] } : p))],
    [own, defs, members],
  );
}

/** The table's columns with the firm's after its own. What it shows by default doesn't change. */
export function useCustomTable(table: TableColumns): TableColumns {
  const { defs } = useFirmProperties();
  return useMemo(() => withCustomColumns(table, defs), [table, defs]);
}

/** Who a person property can be, as an editor offers them. */
const peopleChoices = (members: readonly Person[]): PropertyChoices => ({ attorneys: [...members], practices: [] });

/**
 * Each custom column's cell: the row's value, edited where it is, checked as its type and kept with its history,
 * as the record edits it. A row `fixed` says can't hold the firm's properties of this kind (an individual client
 * among People) shows nothing to edit. Each sorts from its header: money, numbers and dates largest or newest first,
 * as Last activity does; text, a choice and a person A to Z first. The server sorts by it while it's live.
 */
export function useCustomCells<R extends { id: string; custom: Record<string, unknown> }>(
  object: EditableObject,
  nameOf: (row: R) => string,
  timeZone: string,
  fixed?: (row: R) => boolean,
): Record<string, Pick<IndexColumn<R>, "render" | "sort">> {
  const { defs, members } = useFirmProperties();
  return useMemo(() => {
    const choices = peopleChoices(members);
    const cells: Record<string, Pick<IndexColumn<R>, "render" | "sort">> = {};
    for (const d of defs) {
      const def = customDef(d);
      cells[def.key] = {
        sort: { key: def.key, first: d.type === "money" || d.type === "number" || d.type === "date" ? "desc" : "asc" },
        render: (r) =>
          fixed?.(r) ? (
            <span className="text-muted" aria-label="Not used for this record">
              —
            </span>
          ) : (
            <EditableCell object={object} id={r.id} rowName={nameOf(r)} def={def} value={(r.custom[d.key] ?? null) as PropertyValue} choices={choices} timeZone={timeZone} />
          ),
      };
    }
    return cells;
  }, [defs, members, object, nameOf, timeZone, fixed]);
}

/**
 * The firm's properties as bulk Edit offers them, after Spector's own: a choice offers its live options and Not set,
 * and a person anyone at the firm.
 */
export function useBulkProperties(): { defs: PropertyDef[]; choicesFor: (def: PropertyDef, own: PropertyChoices) => PropertyChoices } {
  const { defs, members } = useFirmProperties();
  return useMemo(() => {
    const keys = new Set<string>();
    const list = defs.map((d) => {
      const def = customDef(d);
      keys.add(def.key);
      return d.type === "choice"
        ? { ...def, options: [...d.options.filter((o) => !o.archived).map(({ value, label }) => ({ value, label })), { value: NO_VALUE, label: "Not set" }] }
        : def;
    });
    const people = peopleChoices(members);
    return { defs: list, choicesFor: (def, own) => (keys.has(def.key) ? { ...people, names: own.names } : own) };
  }, [defs, members]);
}
