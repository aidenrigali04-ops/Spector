import { expect, test } from "@playwright/test";
import { AUTH_STATE, expectAccessible, expectHydrated, LEASE, matterIdByNumber } from "./docs-support";

/*
 * The exact passage (track D, slice 6), on local mode's seeded firm. A lease page holds the same sentence twice,
 * under a page header and beside an accented name. A link to the sentence can't say which place was meant, so the
 * page numbers both and asks; Dana chooses the second, and the link opens there from then on. Words that stand
 * once (the header, the accented name) open where they are with nothing asked. The passage is marked on the page's
 * image as well, and the number printed on the page is given (Case Review, slice 2). Pages are read by the verify
 * service (`pnpm verify:dev`); without it there is no page, and the test stops after the upload.
 */

const SHOTS = process.env.SPECTOR_E2E_SHOTS;

/** A one-page PDF of these lines (WinAnsi, so an accented letter is one byte), built here so no fixture is needed. */
function pagePdf(lines: string[]): Buffer {
  const objects: (string | null)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  const stream = `BT /F1 12 Tf 18 TL 72 720 Td ${lines.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  objects[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function verifyRunning(): Promise<boolean> {
  try {
    return (await fetch("http://127.0.0.1:8787/health", { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

const NAME = "Harbor lease excerpt.pdf";
const SENTENCE = "The tenant shall pay rent on the first day of each month.";
const HEADER = "HARBOR STREET LEASE - Page 3 of 9";
const SIGNER = "Renée Lefèvre";
const LINES = [
  HEADER,
  "Section 4. Rent.",
  SENTENCE,
  `Signed for the landlord by ${SIGNER}.`,
  "Section 9. Renewal term.",
  "The ten-",
  "ant shall pay rent on the",
  "first day of each month.",
];

test.describe("opening the exact passage, as Dana", () => {
  test.use({ storageState: AUTH_STATE.dana });

  test("a sentence that stands twice asks which place; a header and an accented name open where they are", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`/matters/${await matterIdByNumber(LEASE.number)}`);
    const tab = page.getByRole("tab", { name: "Records" });
    await expectHydrated(tab);
    await tab.click();
    await page.getByLabel("Choose records to add").setInputFiles({ name: NAME, mimeType: "application/pdf", buffer: pagePdf(LINES) });
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: NAME }) });
    await expect(row).toBeVisible();
    test.skip(!(await verifyRunning()), "The verify service isn't running, so no page is read.");
    await expect(row.getByText("Ready")).toBeVisible({ timeout: 60_000 });

    await row.getByRole("link", { name: NAME }).click();
    await expect(page.getByRole("heading", { name: "Page 1 of 1" })).toBeVisible();
    const viewer = page.url().split("?")[0]!;
    const pageText = page.getByTestId("page-text");
    const text = (await pageText.textContent()) ?? "";
    const linkTo = (words: string) => {
      const start = text.indexOf(words);
      expect(start, words).toBeGreaterThanOrEqual(0);
      return `${viewer}?p=1&s=${start}-${start + words.length}&r=1`;
    };

    // The header and the accented name stand once: highlighted where they are, nothing asked.
    await page.goto(`${linkTo(HEADER)}#passage`);
    await expect(page.locator("mark#passage")).toHaveText(HEADER);
    await expect(page.getByRole("region", { name: /These words appear/ })).toHaveCount(0);
    await page.goto(`${linkTo(SIGNER)}#passage`);
    await expect(page.locator("mark#passage")).toHaveText(SIGNER);
    await expect(page.getByRole("region", { name: /These words appear/ })).toHaveCount(0);

    // Marked on the page's image too, where its words are, and the page's own number is given: it's page 1 of the file.
    const onImage = page.getByTestId("passage-on-image");
    await expect(onImage).toHaveCount(1);
    await expect(page.getByText("The number printed on it is 3. The passage is marked on it.")).toBeVisible();

    // The sentence stands twice, the second time over three lines and with a word broken at the end of one: both places
    // are numbered and the page asks.
    const sentence = linkTo(SENTENCE);
    await page.goto(`${sentence}#passage`);
    const choice = page.getByRole("region", { name: "These words appear 2 times on this page" });
    await expect(choice).toBeVisible();
    await expect(pageText.locator("mark")).toHaveCount(2);
    await expect(onImage).toHaveCount(4);
    await expect(onImage.filter({ hasText: "2" })).toHaveCount(1);
    await expect(choice.getByRole("listitem")).toHaveCount(2);
    await expect(choice.getByRole("listitem").nth(1)).toContainText("Renewal term");
    await expectHydrated(choice.getByRole("button", { name: /This one\s*\(place 2\)/ }));
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/passage-1-asks.png`, fullPage: true });

    // By keyboard alone: Dana says the renewal section's sentence is meant.
    await choice.getByRole("button", { name: /This one\s*\(place 2\)/ }).focus();
    await page.keyboard.press("Enter");
    await expect(choice.getByRole("status")).toHaveText("Saved: the quote means place 2.");
    await expect(pageText.locator("mark")).toHaveCount(1);
    await expect(choice.getByRole("listitem").nth(1)).toContainText("Chosen");
    await expectAccessible(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/passage-2-chosen.png`, fullPage: true });

    // The same link, opened again, now opens the chosen place: the one after "Renewal term", not the first.
    await page.goto(`${sentence}#passage`);
    const before = await pageText.evaluate((el) => {
      const mark = el.querySelector("mark#passage")!;
      const range = document.createRange();
      range.setStart(el, 0);
      range.setEndBefore(mark);
      return range.toString();
    });
    expect(before).toContain("Renewal term");

    // Text and image: the switch keeps the passage.
    await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: "Image", exact: true }).click();
    await expect(pageText).toBeHidden();
    await expect(page.getByRole("img", { name: "Image of page 1" }).or(page.getByText("The page image isn't available."))).toBeVisible();
    // The chosen place's three lines, the sixth to the eighth on the page: 162, 180 and 198 points down of its 792.
    await expect(onImage).toHaveCount(3);
    const down = await onImage.evaluateAll((marks) =>
      marks.map((m) => {
        const [box, image] = [m.getBoundingClientRect(), m.closest("figure")!.querySelector("img")!.getBoundingClientRect()];
        return { top: ((box.top - image.top) / image.height) * 792, bottom: ((box.bottom - image.top) / image.height) * 792 };
      }),
    );
    [162, 180, 198].forEach((baseline, i) => {
      expect(down[i]!.top).toBeGreaterThan(baseline - 14);
      expect(down[i]!.top).toBeLessThan(baseline - 6);
      expect(down[i]!.bottom).toBeGreaterThan(baseline - 1);
      expect(down[i]!.bottom).toBeLessThan(baseline + 6);
    });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/passage-3-image.png`, fullPage: true });
    await page.getByRole("navigation", { name: "Show" }).getByRole("link", { name: "Text", exact: true }).click();
    await expect(page.locator("mark#passage")).toBeVisible();
    await expectAccessible(page);
  });
});
