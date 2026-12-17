/**
 * The pure half of this moved to @hypefy/core/ambient-tint, re-exported
 * here so the files importing it did not have to change. What stays is the
 * part only a browser can do: reading a picture's pixels off a canvas.
 */
export * from "@hypefy/core/ambient-tint";
import { AVERAGE_SIDE, averageRgb, type Rgb } from "@hypefy/core/ambient-tint";

/** The average colour of a picture, read from a small copy of it. */
export async function photoAverage(url: string): Promise<Rgb | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const side = AVERAGE_SIDE;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, side, side);
    return averageRgb(ctx.getImageData(0, 0, side, side).data);
  } catch {
    return null;
  }
}
