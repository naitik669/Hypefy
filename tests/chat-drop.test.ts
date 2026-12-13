/**
 * lib/chat-drop: what a paste or a drop hands the chat. Driven with plain
 * objects shaped like a DataTransfer, since the module takes one as an
 * argument.
 */
import { describe, it, expect } from "vitest";
import { dragHasFiles, dragLeftArea, mediaFilesFrom } from "@/lib/chat-drop";

const file = (name: string, type: string) => new File(["x"], name, { type });
const item = (f: File | null, kind = "file") => ({ kind, type: f?.type ?? "text/plain", getAsFile: () => f });

describe("mediaFilesFrom", () => {
  it("takes a pasted screenshot from items", () => {
    const shot = file("image.png", "image/png");
    expect(mediaFilesFrom({ items: [item(shot)], files: [] })).toEqual([shot]);
  });

  it("keeps the image when the paste also carries text, and drops the text", () => {
    const pic = file("a.jpg", "image/jpeg");
    expect(mediaFilesFrom({ items: [item(null, "string"), item(pic)] })).toEqual([pic]);
  });

  it("is empty for a plain-text paste, so the text pastes as usual", () => {
    expect(mediaFilesFrom({ items: [item(null, "string")], files: [] })).toEqual([]);
  });

  it("leaves out files that are not photos or videos", () => {
    const pdf = file("a.pdf", "application/pdf");
    const clip = file("b.mp4", "video/mp4");
    expect(mediaFilesFrom({ items: [item(pdf), item(clip)] })).toEqual([clip]);
  });

  it("falls back to files for a drop that fills only files", () => {
    const a = file("a.png", "image/png");
    const b = file("b.webm", "video/webm");
    expect(mediaFilesFrom({ items: [], files: [a, file("c.txt", "text/plain"), b] })).toEqual([a, b]);
  });

  it("counts a file once when both items and files carry it", () => {
    const a = file("a.png", "image/png");
    expect(mediaFilesFrom({ items: [item(a)], files: [a] })).toEqual([a]);
  });

  it("copes with no transfer at all", () => {
    expect(mediaFilesFrom(null)).toEqual([]);
    expect(mediaFilesFrom({})).toEqual([]);
  });
});

describe("dragHasFiles", () => {
  it("is true only when the drag carries files", () => {
    expect(dragHasFiles({ types: ["Files"] })).toBe(true);
    expect(dragHasFiles({ types: ["text/plain", "text/uri-list"] })).toBe(false);
    expect(dragHasFiles(null)).toBe(false);
  });
});

describe("dragLeftArea", () => {
  it("is false moving between children, true leaving or hitting the window edge", () => {
    const area = { contains: (n: unknown) => n === "child" } as unknown as Node;
    expect(dragLeftArea(area, "child" as unknown as Node)).toBe(false);
    expect(dragLeftArea(area, "outside" as unknown as Node)).toBe(true);
    expect(dragLeftArea(area, null)).toBe(true);
  });
});
