import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The home-screen icon: the Specter mark, full bleed, since iOS rounds the corners itself. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#2457f5" }}>
        <svg viewBox="0 0 24 24" width="180" height="180">
          <path d="M4.5 12C6.9 8.1 9.3 6.5 12 6.5s5.1 1.6 7.5 5.5c-2.4 3.9-4.8 5.5-7.5 5.5S6.9 15.9 4.5 12Z" fill="#ffffff" />
          <circle cx="12" cy="12" r="3.1" fill="#1a3fd1" />
          <circle cx="13.15" cy="10.85" r="0.95" fill="#ffffff" />
        </svg>
      </div>
    ),
    size,
  );
}
