export { triggerFaces } from "@hypefy/core/spotlight";

/** The UpDates row's sizes, the web PagesStrip's (its comments say why each). */
export const STRIP = {
  /** The face. */
  face: 64,
  /** The cell, wider than the face, so a page gets a few more words. */
  cell: 90,
  /** The thought, wider than the face and narrower than the cell. */
  bubble: 78,
  /** The page gutter every other row on the screen starts at. */
  gutter: 16,
  /** How far the thought sits over the face (padding, never words). */
  overlap: 11,
  /** The faces on the chip. */
  chipFace: 18,
} as const;

/** Whether the row was left open, on this device (web hypefy_updates_open). */
export const OPEN_FILE = "updates-open.txt";

type Files = { read(name: string): Promise<string | null>; write(name: string, text: string): Promise<void> };

/** Open unless it was shut here; a read that fails keeps it open, the kinder default. */
export async function readOpen(fs: Files): Promise<boolean> {
  try {
    return (await fs.read(OPEN_FILE)) !== "0";
  } catch {
    return true;
  }
}

export async function writeOpen(fs: Files, open: boolean): Promise<void> {
  try {
    await fs.write(OPEN_FILE, open ? "1" : "0");
  } catch {
    /* it opens again next time, which is the kinder default */
  }
}
