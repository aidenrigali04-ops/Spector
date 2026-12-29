import type { MatterAccess } from "@spector/db";
import { ACCESS_ORDER, ACCESS_USES, ACCESS_WORDS } from "./access-label";
import { LEGEND, RadioRow } from "./form-bits";

/** The "Access" radio group, each option with its use line; the same on the new-matter form and a matter's page. */
export function AccessOptions({ value, joins }: { value: MatterAccess; joins?: string }) {
  return (
    <fieldset className="flex flex-col">
      <legend className={LEGEND}>Access</legend>
      {ACCESS_ORDER.map((a) => (
        <RadioRow
          key={a}
          name="access"
          value={a}
          label={ACCESS_WORDS[a]}
          use={a === "team" && joins ? `${ACCESS_USES[a]} ${joins}, the lead attorney, joins the team.` : ACCESS_USES[a]}
          defaultChecked={a === value}
        />
      ))}
    </fieldset>
  );
}
