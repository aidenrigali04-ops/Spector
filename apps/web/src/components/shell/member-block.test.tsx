// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";

vi.mock("@/app/sign-in/actions", () => ({ signOut: async () => undefined }));

const { MemberBlock, MemberProvider } = await import("./member-block");
const { Sidebar } = await import("./sidebar");

const priya = { name: "Priya Natarajan", role: "paralegal" as const, firmName: "Marrow & Lisle LLP" };
const sidebar = { recent: [], activeId: null, onNewCheck: () => {}, onOpenRecent: () => {} };

describe("member block", () => {
  it("shows the person, their role at the firm and Sign out at the sidebar's foot", () => {
    const html = renderToString(
      <TooltipProvider>
        <MemberProvider member={priya}>
          <Sidebar {...sidebar} />
        </MemberProvider>
      </TooltipProvider>,
    );
    expect(html).toContain("Priya Natarajan");
    expect(html).toContain("Paralegal · Marrow &amp; Lisle LLP");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>.*Sign out/);
  });

  it("collapsed, is one Sign out icon button", () => {
    const html = renderToString(
      <TooltipProvider>
        <MemberProvider member={priya}>
          <MemberBlock collapsed />
        </MemberProvider>
      </TooltipProvider>,
    );
    expect(html).toContain('aria-label="Sign out"');
    expect(html).not.toContain("Priya Natarajan</");
  });

  it("is absent when nobody is signed in", () => {
    expect(renderToString(<MemberBlock />)).toBe("");
    const html = renderToString(
      <TooltipProvider>
        <Sidebar {...sidebar} />
      </TooltipProvider>,
    );
    expect(html).not.toContain("Sign out");
  });
});
