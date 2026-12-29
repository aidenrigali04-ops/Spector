import { beforeEach, describe, expect, it, vi } from "vitest";

const photoPage = vi.hoisted(() => vi.fn());
vi.mock("./photo-pdf", () => ({ photoPage }));
const { RECEIPT_BYTES, RECEIPT_RULE, receiptToSend } = await import("./receipts");

const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });

beforeEach(() => photoPage.mockReset());

describe("a receipt on its way to the server", () => {
  it("goes as it is when it fits", async () => {
    const pdf = file("Transcript.pdf", "application/pdf", RECEIPT_BYTES);
    expect(await receiptToSend(pdf)).toEqual({ file: pdf });
    expect(photoPage).not.toHaveBeenCalled();
  });

  it("a big photo goes as a smaller JPEG under its own name", async () => {
    photoPage.mockResolvedValue({ jpeg: new Uint8Array(900_000), width: 2200, height: 1650 });
    const sent = await receiptToSend(file("IMG_2041.HEIC", "image/heic", 6_000_000));
    expect(sent).toMatchObject({ file: { name: "IMG_2041.jpg", type: "image/jpeg", size: 900_000 } });
  });

  it("says what to do about a photo the browser can't open, a big PDF and another kind of file", async () => {
    photoPage.mockResolvedValue(null);
    expect(await receiptToSend(file("IMG_2041.HEIC", "image/heic", 6_000_000))).toEqual({ problem: expect.stringContaining("can't make that photo smaller") });
    expect(await receiptToSend(file("Transcript.pdf", "application/pdf", RECEIPT_BYTES + 1))).toEqual({ problem: RECEIPT_RULE });
    expect(await receiptToSend(file("Notes.txt", "text/plain", 10))).toEqual({ problem: RECEIPT_RULE });
  });
});
