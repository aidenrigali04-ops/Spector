import type { Control } from "./types";

/** Short ways to name a control, so an article's steps read as they'd be said aloud. */
type More = Omit<Control, "role" | "name">;
const as =
  (role: Control["role"]) =>
  (name: string, more: More = {}): Control => ({ role, name, ...more });

export const button = as("button");
export const link = as("link");
/** A box to type in. */
export const field = as("textbox");
/** A box for a number. */
export const amount = as("spinbutton");
/** A list to choose from, or a box that finds as you type. */
export const picker = as("combobox");
export const option = as("option");
export const item = as("menuitem");
/** One of a menu's choices, with a tick beside the one in use. */
export const pick = as("menuitemradio");
export const tab = as("tab");
export const toggle = as("switch");
export const tick = as("checkbox");
export const choice = as("radio");
export const heading = as("heading");
export const region = as("region");
export const dialog = as("dialog");
export const row = as("row");
export const status = as("status");
export const search = as("searchbox");
export const group = as("group");
export const table = as("table");
export const card = as("article");
/** Words on the page that aren't a control. */
export const words = as("text");
