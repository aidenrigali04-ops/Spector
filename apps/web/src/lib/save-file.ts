/** Hands the browser a file to save, as a download link does. */
export function saveFile(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser has the file once the click is handled; the address can go a little later.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
