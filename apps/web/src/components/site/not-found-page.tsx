import Link from "next/link";
import { siteButton } from "./buttons";
import { SITE_LINKS } from "./links";

/** Where someone who took a wrong turn was most likely going. */
const DOORS = [
  ["Legal templates", SITE_LINKS.templates],
  ["Find a lawyer", SITE_LINKS.directory],
  ["Check a citation", SITE_LINKS.citations],
  ["Sign in", SITE_LINKS.signIn],
] as const;

/**
 * An address with no page behind it, anywhere but inside the app (which has its own). Next sends this along with every
 * page, so it draws nothing that needs a request, a script or a stylesheet of its own.
 */
export function NotFoundPage() {
  return (
    <main className="theme-light relative isolate flex min-h-dvh flex-col overflow-hidden bg-[linear-gradient(to_bottom,#0636c4,#1a58ec_46%,#3b7cf6_78%,#8cbcfb)] text-white [color-scheme:light]">
      <div className="mx-auto flex h-16 w-full max-w-[1240px] items-center px-5 md:px-8">
        <Link href="/" aria-label="Spector home" className="flex w-fit items-center gap-2 rounded-md text-[19px] font-semibold tracking-[-0.02em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
          <img src="/brand/spector-logo-white-112.png" alt="" width={28} height={28} />
          Spector
        </Link>
      </div>
      <div className="mx-auto w-full max-w-[1240px] px-5 pt-[14svh] pb-10 md:px-8">
        <h1 className="max-w-[13ch] text-[46px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[64px] md:text-[84px]">
          We couldn’t find <em className="font-serif font-normal tracking-[-0.03em]">that page</em>.
        </h1>
        <p className="mt-6 max-w-[42ch] text-[18px] leading-[1.55] text-white md:text-[20px]">And we’d rather say so than make one up. The address may be mistyped, or the page may have moved.</p>
        <div className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-5">
          <Link href="/" className={siteButton("white")}>
            Go to the home page
          </Link>
          <ul className="flex flex-wrap gap-x-7 gap-y-3 text-[16px] font-medium">
            {DOORS.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="rounded-sm underline decoration-white/50 underline-offset-[5px] hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {/* The clouds begin under the links, however tall the screen is, so nothing has to be read against them. */}
      <div aria-hidden="true" className="relative min-h-40 flex-1">
        <picture className="absolute top-0 left-1/2 -z-10 block aspect-video w-[max(115%,1500px,215svh)] -translate-x-1/2 -translate-y-[46%] [mask-image:linear-gradient(to_bottom,transparent_46%,#000_58%)]">
          <source type="image/avif" srcSet="/site/scenes/pricing-960.avif 960w, /site/scenes/pricing-1600.avif 1600w, /site/scenes/pricing-2400.avif 2400w" sizes="(max-width: 1300px) 1500px, 115vw" />
          <img src="/site/scenes/pricing-1600.webp" alt="" width={1600} height={900} decoding="async" className="size-full" />
        </picture>
      </div>
    </main>
  );
}
