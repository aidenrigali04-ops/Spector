import { cn } from "@/lib/cn";
import type { ReactNode } from "react";
import type { Integration } from "./integrations";

/**
 * Each tool's logo, redrawn simply on a 24-unit tile so it stays clear at 24px. The marks belong to their owners (the
 * overlay says so). A tool with no drawing shows its initials. Decorative: the tool's name is always beside it or in
 * the control's name.
 */
const ART: Readonly<Record<string, ReactNode>> = {
  gmail: (
    <>
      <rect x=".4" y=".4" width="23.2" height="23.2" rx="5.6" fill="#fff" stroke="#dfe3ea" strokeWidth=".8" />
      <path d="M4.5 18.5V9l3 2.2v7.3H5.6a1.1 1.1 0 0 1-1.1-1.1z" fill="#4285F4" />
      <path d="M16.5 18.5v-7.3l3-2.2v8.4a1.1 1.1 0 0 1-1.1 1.1z" fill="#34A853" />
      <path d="M16.5 11.2 19.5 9V7.4a1.4 1.4 0 0 0-2.2-1.1l-.8.6z" fill="#FBBC04" />
      <path d="M7.5 11.2V6.9l4.5 3.4 4.5-3.4v4.3L12 14.6z" fill="#EA4335" />
      <path d="M4.5 7.4V9l3 2.2V6.9l-.8-.6a1.4 1.4 0 0 0-2.2 1.1z" fill="#C5221F" />
    </>
  ),
  outlook: (
    <>
      <rect width="24" height="24" rx="6" fill="#0078D4" />
      <rect x="11" y="7" width="9.5" height="10.5" rx="1.3" fill="#50A6F0" />
      <path d="M11 9.2l4.75 3.3 4.75-3.3" fill="none" stroke="#fff" strokeWidth="1.1" strokeLinejoin="round" />
      <rect x="3.5" y="5.8" width="10.5" height="12.4" rx="1.8" fill="#0A4E9B" />
      <ellipse cx="8.75" cy="12" rx="2.6" ry="3.1" fill="none" stroke="#fff" strokeWidth="1.8" />
    </>
  ),
  sheets: (
    <>
      <rect x=".4" y=".4" width="23.2" height="23.2" rx="5.6" fill="#fff" stroke="#dfe3ea" strokeWidth=".8" />
      <path d="M7.2 3.8h7.2L18.8 8.2v11a1.1 1.1 0 0 1-1.1 1.1H7.2a1.1 1.1 0 0 1-1.1-1.1V4.9a1.1 1.1 0 0 1 1.1-1.1z" fill="#0F9D58" />
      <path d="M14.4 3.8v4.4h4.4z" fill="#87CEAC" />
      <rect x="8.6" y="11" width="7.6" height="6.4" rx=".4" fill="#fff" />
      <path d="M8.6 13.1h7.6M8.6 15.3h7.6M11.4 11v6.4" stroke="#0F9D58" strokeWidth=".9" />
    </>
  ),
  hubspot: (
    <>
      <rect width="24" height="24" rx="6" fill="#FF7A59" />
      <circle cx="14.2" cy="13.6" r="3.5" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M14.2 10.1V7M11.6 16.1l-3.7 2.8M11.2 11.8 7.6 9.4" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="14.2" cy="6.1" r="1.5" fill="#fff" />
      <circle cx="7.3" cy="19.3" r="1.3" fill="#fff" />
      <circle cx="7" cy="9" r="1.2" fill="#fff" />
    </>
  ),
  stripe: (
    <>
      <rect width="24" height="24" rx="6" fill="#635BFF" />
      <path d="M11.1 9.9c0-.6.5-.9 1.3-.9 1.2 0 2.6.4 3.7 1V6.8a9.7 9.7 0 0 0-3.7-.7c-3 0-5 1.6-5 4.2 0 4.1 5.6 3.4 5.6 5.2 0 .7-.6.9-1.4.9-1.3 0-2.9-.5-4.1-1.2v3.3c1.4.6 2.8.8 4.1.8 3.1 0 5.2-1.5 5.2-4.2 0-4.4-5.7-3.6-5.7-5.2z" fill="#fff" />
    </>
  ),
  quickbooks: (
    <>
      <rect width="24" height="24" rx="6" fill="#2CA01C" />
      <circle cx="12" cy="12" r="7.6" fill="none" stroke="#fff" strokeWidth="1.2" />
      <path d="M9.9 8.4v7.2a.9.9 0 0 1-.9.9 2.9 2.9 0 0 1 0-5.8h.9M14.1 15.6V8.4a.9.9 0 0 1 .9-.9 2.9 2.9 0 0 1 0 5.8h-.9" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  drive: (
    <>
      <rect x=".4" y=".4" width="23.2" height="23.2" rx="5.6" fill="#fff" stroke="#dfe3ea" strokeWidth=".8" />
      <path d="M9 5 3.6 14.4l3 5.1L12 10.1z" fill="#00AC47" />
      <path d="M9 5h6l5.4 9.4h-6z" fill="#FFBA00" />
      <path d="M6.6 19.5h10.8l3-5.1H9.6z" fill="#2684FC" />
    </>
  ),
  gcal: (
    <>
      <rect x=".4" y=".4" width="23.2" height="23.2" rx="5.6" fill="#fff" stroke="#dfe3ea" strokeWidth=".8" />
      <rect x="4.6" y="4.6" width="14.8" height="14.8" rx="2.6" fill="#fff" stroke="#4285F4" strokeWidth="1.9" />
      <path d="M4.6 8.6h14.8" stroke="#4285F4" strokeWidth="1.9" />
      <text x="12" y="17" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="7" fontWeight="700" fill="#4285F4">31</text>
    </>
  ),
  zoom: (
    <>
      <rect width="24" height="24" rx="6" fill="#0B5CFF" />
      <rect x="4.6" y="8" width="10.2" height="8" rx="2" fill="#fff" />
      <path d="M15.8 11.1 19.4 8.7v6.6l-3.6-2.4z" fill="#fff" />
    </>
  ),
  slack: (
    <>
      <rect x=".4" y=".4" width="23.2" height="23.2" rx="5.6" fill="#fff" stroke="#dfe3ea" strokeWidth=".8" />
      <rect x="8.4" y="4" width="3" height="8.6" rx="1.5" fill="#36C5F0" />
      <rect x="11.4" y="8.4" width="8.6" height="3" rx="1.5" fill="#2EB67D" />
      <rect x="12.6" y="11.4" width="3" height="8.6" rx="1.5" fill="#ECB22E" />
      <rect x="4" y="12.6" width="8.6" height="3" rx="1.5" fill="#E01E5A" />
    </>
  ),
};

export function IntegrationLogo({ tool, className }: { tool: Pick<Integration, "id" | "initials">; className?: string }) {
  const art = ART[tool.id];
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("block shrink-0", className)}>
      {art ?? (
        <>
          <rect width="24" height="24" className="fill-surface-strong" />
          <text x="12" y="15.2" textAnchor="middle" fontSize="8.5" fontWeight="600" className="fill-ink-2 font-sans">
            {tool.initials}
          </text>
        </>
      )}
    </svg>
  );
}
