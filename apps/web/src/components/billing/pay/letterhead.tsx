import { logoSize, type Letterhead } from "@/lib/billing-letterhead";

/* The payment page as the firm's own (M5, slice 7): its logo, color, font and contact lines, once it has published them. */

/** The firm's logo, or its name. A logo is drawn for a light background, so on a dark screen it keeps a white one. */
export function PayPageFirm({ token, name, letterhead }: { token: string; name: string; letterhead: Letterhead | null }) {
  if (!letterhead?.logo) return <p className="text-sm font-semibold text-ink">{name}</p>;
  const { width, height } = logoSize(letterhead.logo, 220, 48);
  return (
    <div className="-mx-2 -mt-2 mb-1 max-w-full self-start rounded-md p-2" style={{ background: "light-dark(transparent, white)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- served by the link, already small */}
      <img src={`/pay/${token}/logo?v=${letterhead.logo.id}`} alt={name} width={width} height={height} className="max-w-full object-contain" />
    </div>
  );
}

/** Who it is from, and how to reach them. */
export function PayPageFrom({ name, letterhead }: { name: string; letterhead: Letterhead | null }) {
  return (
    <dd className="min-w-0 text-ink">
      <p>{name}</p>
      {letterhead?.contact ? <p className="break-words whitespace-pre-line text-ink-2">{letterhead.contact}</p> : null}
    </dd>
  );
}
