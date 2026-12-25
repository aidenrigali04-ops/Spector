"use client";

import { PlainPage } from "@/components/portal/portal-frame";

/** A portal page that couldn't be read. Whose it is isn't known here, so it has no brand; never the error's own message. */
export default function PortalError({ retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  return (
    <PlainPage title="This page couldn't be shown" said="The problem is on our side, not with your sign-in. Try again in a moment. If it keeps happening, contact your law firm.">
      <button
        type="button"
        onClick={() => (retry ?? reset)?.()}
        className="mt-2 h-11 rounded-md border border-[#cfd4dc] bg-white px-4 text-base font-medium outline-none hover:bg-[#f1f3f6] focus-visible:shadow-[0_0_0_3px_rgb(36_87_245/0.3)]"
      >
        Try again
      </button>
    </PlainPage>
  );
}
