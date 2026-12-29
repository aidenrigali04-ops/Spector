import { unstable_rethrow } from "next/navigation";
import { readPayPageLogo } from "@/server/billing/payments";

const COMMON = { "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

/**
 * The firm's logo on its payment page, for whoever has the link. The page asks for it by the logo's id, so a new logo
 * is a new address and this one can be kept. The sandboxing policy and nosniff keep an SVG opened on its own from
 * running anything, as in /api/brand/assets.
 */
export async function GET(_request: Request, { params }: RouteContext<"/pay/[token]/logo">) {
  const { token } = await params;
  try {
    const logo = await readPayPageLogo(token);
    if (!logo) return new Response("Not found", { status: 404, headers: { ...COMMON, "Cache-Control": "private, no-store" } });
    return new Response(new Uint8Array(logo.bytes), {
      headers: {
        ...COMMON,
        "Content-Type": logo.type,
        "Cache-Control": "private, max-age=86400",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not read a payment page's logo", error);
    return new Response("Couldn't get the logo.", { status: 500, headers: { ...COMMON, "Cache-Control": "private, no-store" } });
  }
}
