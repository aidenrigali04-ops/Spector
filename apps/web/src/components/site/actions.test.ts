import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const save = vi.hoisted(() => ({ saveSiteInquiry: vi.fn(async () => {}), saveSiteLetter: vi.fn(async () => {}) }));
vi.mock("@/server/site-inquiries", () => save);
const { askForAccess, sendLetter } = await import("./actions");

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};
const WHO = { name: " Robin Vale ", email: "robin@vale.example" };

beforeEach(() => vi.clearAllMocks());

describe("asking to hear when sign-up opens", () => {
  it.each([
    [{}, "Wants to start the free trial."],
    [{ mode: "claim" }, "Wants to create a lawyer profile."],
    [{ mode: "intern" }, "Wants to create an intern profile."],
    [{ mode: "anything" }, "Wants to start the free trial."],
  ])("joins the letters with what they came for (%j)", async (mode, message) => {
    expect(await askForAccess(null, form({ ...WHO, ...mode }))).toEqual({ ok: true });
    expect(save.saveSiteLetter).toHaveBeenCalledExactlyOnceWith({ topic: "access", name: "Robin Vale", email: "robin@vale.example", firm: null, teamSize: null, message });
  });

  it("says what to put right, and saves nothing", async () => {
    expect(await askForAccess(null, form({ name: "  ", email: "robin@" }))).toEqual({ ok: false, errors: { name: "Enter your name.", email: "Enter an email address we can reply to." } });
    expect(save.saveSiteLetter).not.toHaveBeenCalled();
  });

  it("thanks a bot and drops what it sent", async () => {
    expect(await askForAccess(null, form({ ...WHO, website: "https://spam.example" }))).toEqual({ ok: true });
    expect(save.saveSiteLetter).not.toHaveBeenCalled();
  });

  it("asks them to try again when it can't be saved", async () => {
    save.saveSiteLetter.mockRejectedValueOnce(new Error("too many letters just now"));
    expect(await askForAccess(null, form(WHO))).toEqual({ ok: false, errors: { form: "We couldn't send that just now. Try again in a minute." } });
  });

  it("isn't a subject someone can pick on the Contact page's letter", async () => {
    expect(await sendLetter(null, form({ ...WHO, topic: "access", message: "Hello" }))).toMatchObject({ ok: false });
    expect(save.saveSiteLetter).not.toHaveBeenCalled();
  });
});
