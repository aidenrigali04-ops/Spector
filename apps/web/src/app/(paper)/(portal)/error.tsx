"use client";

import { PlainPage } from "@/components/portal/portal-frame";

/** A portal page that couldn't be read. Whose it is isn't known here, so it has no brand; never the error's own message. */
export default function PortalError({ retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  return (
    <PlainPage title="This page couldn't be shown" said="The problem is on our side, not with your sign-in. Try again in a moment. If it keeps happening, contact your law firm.">
      <button
        type="button"
        onClick={() => (retry ?? reset)?.()}
        className="mt-2 min-h-[50px] rounded-md border-[1.5px] border-[#c4cad5] bg-white px-5 text-[16px] font-semibold outline-offset-2 outline-[#161a24] hover:bg-[#f1f3f6] focus-visible:outline-2"
      >
        Try again
      </button>
    </PlainPage>
  );
}
