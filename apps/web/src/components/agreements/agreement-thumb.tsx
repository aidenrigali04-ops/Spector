import { RECIPIENT_COLORS, type RecipientStatus } from "@spector/core/agreements";
import { Check } from "lucide-react";
import type { PreviewLine } from "@/server/docs/queries";
import { PageThumb } from "../docs/page-thumb";

/*
 * An agreement as a page on the desk: its first lines as Docs' thumbnails draw them, over the lines it's signed on,
 * one to a signer in their colour, solid once they've signed. Decoration: the words beside it say the same.
 */

export interface ThumbParty {
  key: string;
  color: number;
  signed: boolean;
}

/** An agreement's signers (and approvers), as its page marks them. */
export const thumbParties = (recipients: { id: string; role: string; status: RecipientStatus; color: number }[]): ThumbParty[] =>
  recipients
    .filter((r) => r.role !== "cc")
    .map((r) => ({ key: r.id, color: r.color, signed: r.status === "signed" || r.status === "approved" }));

const MOST = 3;

export function AgreementThumb({ lines, parties }: { lines: PreviewLine[]; parties: ThumbParty[] }) {
  return (
    <span aria-hidden className="relative block h-full w-full overflow-hidden bg-paper">
      <PageThumb lines={lines} />
      {parties.length > 0 ? (
        <span className="absolute inset-x-0 bottom-0 flex gap-1.5 bg-gradient-to-t from-paper from-65% to-transparent px-3 pt-7 pb-2.5">
          {parties.slice(0, MOST).map((p) => {
            const c = RECIPIENT_COLORS[p.color % RECIPIENT_COLORS.length]!;
            return (
              <span
                key={p.key}
                className="flex h-3 flex-1 items-center justify-center rounded-[2px] border"
                style={{ background: c.fill, borderColor: p.signed ? c.edge : `${c.edge}66`, borderStyle: p.signed ? "solid" : "dashed", color: c.ink }}
              >
                {p.signed ? <Check className="size-2" strokeWidth={4} /> : null}
              </span>
            );
          })}
        </span>
      ) : null}
    </span>
  );
}
