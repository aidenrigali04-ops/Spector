import type { Metadata } from "next";
import { ClientNotFound } from "@/components/firm/client-screens";
import { SIDEBAR_BOOT_SCRIPT } from "@/components/shell/layout-constants";
import { membersOnly } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "Client not found" };

/** `/clients/<id>` for a client that doesn't exist or that the member can't read: the same page for both. */
export default function ClientNotFoundPage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(<ClientNotFound />, "Clients")}
    </>
  );
}
