import { placeLine } from "@spector/core";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { firmAt } from "@/server/firm-page";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "A law firm's page on Spector";

/** The picture a link to a firm's page shows: its name on its own color, what it does and where. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const f = await firmAt((await params).slug);
  const name = f?.name ?? "Find a lawyer";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: f ? (f.color ?? "#14284a") : "#2457f5", color: "#fff", padding: 76 }}>
        <div style={{ display: "flex", fontSize: 30 }}>{f ? placeLine(f.city, f.state) || " " : " "}</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: name.length > 28 ? 76 : 104, letterSpacing: -4, lineHeight: 1.02 }}>{name}</div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 38, lineHeight: 1.3, opacity: 0.94 }}>{f ? (f.headline ?? "Law firm") : "Every bar admission checked"}</div>
        </div>
        <div style={{ display: "flex", fontSize: 28 }}>Spector</div>
      </div>
    ),
    size,
  );
}
