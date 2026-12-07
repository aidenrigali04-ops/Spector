import type { MatterAccess } from "@spector/db";
import { Lock, UserCheck, Users, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui-classic/badge";

/** The words for each access level, the same on every surface. */
export const ACCESS_WORDS: Record<MatterAccess, string> = {
  open: "Open to firm",
  team: "Team only",
  walled: "Walled",
};

/** The use line under each access option. */
export const ACCESS_USES: Record<MatterAccess, string> = {
  open: "Everyone at the firm can see it.",
  team: "The team, the owner and admins.",
  walled: "Only the team. No one else, admins included.",
};

export const ACCESS_ORDER: readonly MatterAccess[] = ["open", "team", "walled"];

const ACCESS_ICONS: Record<MatterAccess, LucideIcon> = { open: Users, team: UserCheck, walled: Lock };

/** Who can see a matter: a word and an icon, never colour alone. */
export function AccessLabel({ access }: { access: MatterAccess }) {
  const Icon = ACCESS_ICONS[access];
  return (
    <Badge variant="outline" data-access={access}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2.25} />
      {ACCESS_WORDS[access]}
    </Badge>
  );
}
