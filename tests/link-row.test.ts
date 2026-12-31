import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";

/*
 * A link pasted in a post or a Shot (9 Dec 2026, design P1 "Slim row"):
 * posts get a row with a thumbnail, title and site under the caption; Shots
 * get a chip naming the site. The row is driven here with /api/unfurl
 * stubbed; the wiring into the feed card and the reel is JSX, so it is read
 * from the source with comments stripped.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = "https://youtu.be/9bZkp7q19f0";
const PREVIEW = {
  url: "https://www.youtube.com/watch?v=9bZkp7q19f0",
  title: "cold/mess (Live)",
  description: null,
  image: "https://i.ytimg.com/vi/9bZkp7q19f0/hq.jpg",
  site: "YouTube",
};

let host: HTMLDivElement;
let root: Root;
let asked: string[];
let answer: () => Response;

beforeEach(() => {
  vi.resetModules();
  asked = [];
  answer = () => new Response(JSON.stringify(PREVIEW), { status: 200 });
  vi.stubGlobal("fetch", async (u: string) => (asked.push(String(u)), answer()));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(el: ReturnType<typeof createElement>) {
  await act(async () => root.render(el));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}

describe("the slim row under a post", () => {
  it("shows the page's thumbnail, title and site, opening away with no referrer", async () => {
    const { LinkRow } = await import("@/components/feed/LinkRow");
    await render(createElement(LinkRow, { url: URL_ }));
    const a = host.querySelector("a[data-link-row]") as HTMLAnchorElement;
    expect(a).not.toBeNull();
    expect(a.getAttribute("href")).toBe(PREVIEW.url);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(a.textContent).toBe("cold/mess (Live)YouTube");
    const img = a.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(PREVIEW.image);
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(asked).toEqual([`/api/unfurl?url=${encodeURIComponent(URL_)}`]);
  });

  it("asks once for a link that appears in two posts", async () => {
    const { LinkRow } = await import("@/components/feed/LinkRow");
    await render(createElement("div", null, createElement(LinkRow, { url: URL_ }), createElement(LinkRow, { url: URL_ })));
    expect(host.querySelectorAll("a[data-link-row]")).toHaveLength(2);
    expect(asked).toHaveLength(1);
  });

  it("draws nothing when there is no card, as for a signed-out visitor (401)", async () => {
    answer = () => new Response("{}", { status: 401 });
    const { LinkRow } = await import("@/components/feed/LinkRow");
    await render(createElement(LinkRow, { url: URL_ }));
    expect(host.innerHTML).toBe("");
  });
});

describe("the chip on a Shot", () => {
  it("names the site and opens the link, fetching nothing", async () => {
    const { LinkChip } = await import("@/components/feed/LinkRow");
    await render(createElement(LinkChip, { url: "https://open.spotify.com/playlist/x" }));
    const a = host.querySelector("a[data-link-chip]") as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("https://open.spotify.com/playlist/x");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(a.textContent).toBe("open.spotify.com");
    expect(asked).toEqual([]);
  });
});

/** Source with comments removed, so a comment can't satisfy a check. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}
const count = (s: string, needle: string) => s.split(needle).length - 1;

describe("wiring", () => {
  it("a post takes its link from the caption, then the words, and shows the row once", () => {
    const src = code("src/components/feed/FeedCard.tsx");
    expect(count(src, "const captionLink = firstPreviewable(liveCaption) ?? firstPreviewable(liveBody);")).toBe(1);
    expect(count(src, "{captionLink && <LinkRow url={captionLink} />}")).toBe(1);
    expect(count(src, "<LinkRow")).toBe(1);
  });

  it("a Shot takes its link from the caption and hides the chip with the comments up", () => {
    const src = code("src/components/shots/ReelsFeed.tsx");
    expect(count(src, "const captionLink = firstPreviewable(caption);")).toBe(1);
    expect(count(src, '{captionLink && !commentsOpen && <div className="pointer-events-auto max-w-full self-start"><LinkChip url={captionLink} /></div>}')).toBe(1);
    expect(count(src, "<LinkChip")).toBe(1);
  });
});
