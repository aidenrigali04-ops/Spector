import type { Metadata } from "next";
import { ClientNotFound } from "@/components/firm/client-screens";
import { membersOnly } from "@/components/shell/signed-in";

export const metadata: Metadata = { title: "Client not found" };

/** `/clients/<id>` for a client that doesn't exist or that the member can't read: the same page for both. */
export default function ClientNotFoundPage() {
  return (
    <>
      {membersOnly(<ClientNotFound />, "Clients")}
    </>
  );
}
