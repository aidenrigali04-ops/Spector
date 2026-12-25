/*
 * The firm's onboarding checklists (Agreements, slice 27): who a step belongs to, and the key it's matched by. A
 * matter's own task with the same key is linked when an engagement is signed, never copied, so a key is made once,
 * from the step's first title, and kept when the title changes.
 */

export const ONBOARDING_OWNERS = ["intake", "lead", "sender"] as const;
export type OnboardingOwner = (typeof ONBOARDING_OWNERS)[number];

export const ONBOARDING_OWNER_LABELS: Record<OnboardingOwner, string> = {
  intake: "Intake owner",
  lead: "Matter's lead",
  sender: "Agreement's owner",
};

/** The most steps a checklist has, and the longest a step is given, in days. */
export const MAX_CHECKLIST_ITEMS = 40;
export const MAX_DUE_DAYS = 365;

export interface ChecklistItem {
  key: string;
  title: string;
  owner: OnboardingOwner;
  /** Days after the engagement is signed; null for no date. */
  due_days: number | null;
}

/** A step as it's edited: a new one has no key yet. */
export type ChecklistDraftItem = Omit<ChecklistItem, "key"> & { key: string | null };

const MAX_KEY = 60;
/** The steps every onboarding has already (conflicts, the staff, the move to Open), and the follow-up on an engagement nobody signed. */
const reserved = (key: string) => key === "conflicts" || key === "stage" || key === "engagement-follow-up" || key.startsWith("staff-");

/** A key from a step's title: "Send the litigation hold" is send-the-litigation-hold, numbered when it's taken. */
export function checklistKey(title: string, taken: ReadonlySet<string>): string {
  const words = title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_KEY - 4)
    .replace(/-+$/, "");
  const base = !words ? "step" : reserved(words) ? `step-${words}`.slice(0, MAX_KEY - 4) : words;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** The checklist as it's saved: titles trimmed, and a key for each step that had none. */
export function keyedItems(items: readonly ChecklistDraftItem[]): ChecklistItem[] {
  const taken = new Set(items.flatMap((i) => (i.key ? [i.key] : [])));
  return items.map((i) => {
    const key = i.key ?? checklistKey(i.title, taken);
    taken.add(key);
    return { key, title: i.title.trim(), owner: i.owner, due_days: i.due_days };
  });
}
