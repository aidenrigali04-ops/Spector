const PHOTO_SIDE = 512;

/** Why a chosen file can't be used, in words for the person. */
export class PhotoProblem extends Error {}

/**
 * The photo as it is stored: a square JPEG, at most 512 pixels a side, cut from the middle of a landscape photo and
 * from a little above the middle of a portrait one, where a face usually is. A transparent PNG gets a white ground.
 */
export async function squarePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new PhotoProblem("That file isn't a photo this browser can read. Choose a JPEG, PNG or WebP.");
  }
  const side = Math.min(bitmap.width, bitmap.height);
  if (side < 128) {
    bitmap.close();
    throw new PhotoProblem("That photo is too small. Use one at least 128 pixels wide.");
  }
  const out = Math.min(PHOTO_SIDE, side);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out, out);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) * 0.3, side, side, 0, 0, out, out);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new PhotoProblem("Couldn't prepare that photo. Try another."))), "image/jpeg", 0.88),
  );
}
