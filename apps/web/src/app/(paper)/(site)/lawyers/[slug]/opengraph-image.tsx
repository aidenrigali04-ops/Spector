import { placeLine } from "@spector/core";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { stateList, whoLine } from "@/components/directory/person";
import { profileAt } from "@/server/directory";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A lawyer's profile on Spector";

/** The picture a link to a lawyer's page shows: their name, where they work, and the checked admission. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const p = await profileAt("lawyer", (await params).slug);
  const place = p ? placeLine(p.content.city, p.content.state) : "";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#2457f5", color: "#fff", padding: 76 }}>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 600 }}>Spector</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 92, letterSpacing: -4, lineHeight: 1.05 }}>{p?.content.name ?? "Find a lawyer"}</div>
          <div style={{ display: "flex", marginTop: 22, fontSize: 36, opacity: 0.92 }}>{p ? [whoLine(p.content), place].filter(Boolean).join(", ") : "Every bar admission checked"}</div>
        </div>
        <div style={{ display: "flex", fontSize: 30 }}>{p && p.admissions.length > 0 ? `Bar admission verified in ${stateList(p.admissions.map((a) => a.state))}` : " "}</div>
      </div>
    ),
    size,
  );
}
