import type { Said } from "./judge";

/** A sentence about a citation, with the case names set as names. */
export function SaidText({ said }: { said: Said }) {
  return said.map((part, i) =>
    typeof part === "string" ? (
      part
    ) : (
      <em key={i} className="font-serif text-[1.06em]">
        {part.name}
      </em>
    ),
  );
}
