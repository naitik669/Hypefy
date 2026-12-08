import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAX_CAPTION_TAGS,
  acceptCaptionEdit,
  captionTagCount,
  captionTagsOk,
  tagCounter,
  tagsToStore,
} from "@hypefy/core/caption-tags";

/**
 * At most six hashtags in a caption (asked for 8 Dec). Written with literal
 * captions, not in terms of MAX_CAPTION_TAGS, so a change to the constant
 * shows up here.
 */

const six = "#a #b #c #d #e #f";
const seven = "#a #b #c #d #e #f #g";

describe("the limit is six", () => {
  it("six is fine, seven is not", () => {
    expect(MAX_CAPTION_TAGS).toBe(6);
    expect(captionTagsOk(six)).toBe(true);
    expect(captionTagsOk(seven)).toBe(false);
  });

  it("counts distinct tags, ignoring case", () => {
    expect(captionTagCount("#Art #art #ART")).toBe(1);
    expect(captionTagsOk(six + " #A #b")).toBe(true);
  });

  it("shows the count as n/6 tags", () => {
    expect(tagCounter(six)).toBe("6/6 tags");
    expect(tagCounter("hello")).toBe("0/6 tags");
  });
});

describe("acceptCaptionEdit: a 7th tag is refused however it arrives", () => {
  it("typing the 7th", () => {
    expect(acceptCaptionEdit(six + " #", seven)).toEqual({ text: six + " #", refused: true });
  });

  it("pasting a block of tags", () => {
    expect(acceptCaptionEdit("hi", "hi #1 #2 #3 #4 #5 #6 #7 #8")).toEqual({ text: "hi", refused: true });
  });

  it("words and the 6th tag still go in", () => {
    expect(acceptCaptionEdit("#a #b #c #d #e", six)).toEqual({ text: six, refused: false });
    expect(acceptCaptionEdit(six, six + " words")).toEqual({ text: six + " words", refused: false });
    expect(acceptCaptionEdit(six, six + " #a")).toEqual({ text: six + " #a", refused: false });
  });

  it("never blocks trimming a caption that is already over (a draft from before)", () => {
    const eight = seven + " #h";
    expect(acceptCaptionEdit(eight, seven)).toEqual({ text: seven, refused: false });
    expect(acceptCaptionEdit(eight, eight + " more words").refused).toBe(false);
  });
});

describe("tagsToStore: no row is written with more than six", () => {
  it("seven become the first six", () => {
    expect(tagsToStore(["a", "b", "c", "d", "e", "f", "g"])).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("duplicates do not use up the six", () => {
    expect(tagsToStore(["a", "A", "b", "c", "d", "e", "f", "g"])).toEqual(["a", "b", "c", "d", "e", "f"]);
  });
});

/** Source without comments or imports, so neither can satisfy a check. */
const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");

describe("every write and every caption box uses the rule", () => {
  it("each hashtags insert goes through tagsToStore: posts and scheduled posts, Shots, scheduled Shots", () => {
    const up = code("src/components/upload/UploadProvider.tsx");
    const inserts = up.split(/\.insert\(/).slice(1);
    expect(up.match(/hashtags: tagsToStore\(a\.hashtags\),/g) ?? []).toHaveLength(3);
    // The pending records keep what was typed; only the rows are capped.
    expect(up.match(/hashtags: a\.hashtags,/g) ?? []).toHaveLength(2);
    expect(inserts.length).toBeGreaterThan(0);
    const post = up.slice(up.indexOf("const record"), up.indexOf(".from(\"scheduled_posts\")"));
    expect(post).toContain("hashtags: tagsToStore(a.hashtags),");
  });

  it("the Shot and Show caption box: every edit goes through acceptCaptionEdit, Post checks too", () => {
    const src = code("src/components/create/ShotPreview.tsx");
    const fn = src.slice(src.indexOf("function setCaption(next: string)"));
    expect(fn.slice(0, fn.indexOf("\n  }"))).toContain("const { text, refused } = acceptCaptionEdit(caption, next);");
    expect(src).not.toMatch(/setCaptionState\((?!text\))/);
    const pub = src.slice(src.indexOf("async function publish("));
    expect(pub.slice(0, 300)).toContain("if (!captionTagsOk(caption)) {");
    expect(src).toContain("<span data-tag-counter>{tagCounter(caption)}</span>");
  });

  it("the post box: caption and body both gated, counted together, Post checks too", () => {
    const src = code("src/components/post/PostComposer.tsx");
    expect(src).toContain('const r = acceptCaptionEdit(caption + " " + body, next + " " + body);');
    expect(src).toContain('const r = acceptCaptionEdit(caption + " " + body, caption + " " + next);');
    // No caption or body change gets round the two gates, except restoring a draft and clearing.
    const direct = (src.match(/set(Caption|Body)\((?!next\)|""\)|\(d\.)/g) ?? []);
    expect(direct).toEqual([]);
    const post = src.slice(src.indexOf("function handlePost()"));
    expect(post.slice(0, 300)).toContain('if (!captionTagsOk(caption + " " + body)) {');
  });

  it("the Show album caption box", () => {
    const src = code("src/components/shows/AlbumSheet.tsx");
    expect(src).toContain("const { text, refused } = acceptCaptionEdit(caption, e.target.value);");
    expect(src).not.toContain("setCaption(e.target.value)");
  });
});
