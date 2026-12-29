import { PhoneFacts } from "../crm/phone-list";

/*
 * Billing's lists on a phone (M5, slice 7), as the client and matter lists do it: under 640 pixels a row keeps its
 * amount, its status and its name, with what else it says under the name, and the whole row opens it. The columns
 * that hold those facts wait for a wider screen.
 */

/** On a column, its heading and its cells, that a phone leaves out. */
export const WIDE = "max-sm:hidden";

/** On the list: a phone gives the space between and beside its columns to the name. */
export const PHONE_LIST =
  "max-sm:[&_td]:px-1.5 max-sm:[&_td:first-child]:pl-0 max-sm:[&_td:last-child]:pr-0 max-sm:[&_th]:px-1.5 max-sm:[&_th:first-child]:pl-0 max-sm:[&_th:last-child]:pr-0";

/** On the row, so the link inside it can cover it. */
export const PHONE_ROW = "max-sm:relative";

/** On the row's one link: a phone opens the row from anywhere on it. */
export const PHONE_LINK = "max-sm:after:absolute max-sm:after:inset-0";

/** On the link in the cell with the name, which cuts short what doesn't fit. */
export const PHONE_CUT = "max-sm:block max-sm:truncate";

/** On the cell with the name: it takes the room that is left. */
export const PHONE_NAME = "max-sm:w-full max-sm:max-w-0";

export function RowFacts({ of }: { of: (string | null | false)[] }) {
  return <PhoneFacts>{of.filter(Boolean).join(" · ")}</PhoneFacts>;
}
