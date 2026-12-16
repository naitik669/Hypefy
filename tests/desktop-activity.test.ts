// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { filterCounts, filterOf, passesFilter } from "@/lib/activity-filter";
import { ACTIVITY_FILTERS } from "@/lib/activity-filter";
import { asideShownOn } from "@/lib/desktop-aside";
import { detailKind, openLabel, postOrShot, replyBody, replyCall } from "@/lib/activity-detail";

/**
 * Activity on a desktop (his pick AY2, 15 Dec): two panes like Messages —
 * the list left with filter chips, the picked notification right with the
 * post, what was said and a reply box. Phones keep one list.
 */

const rpc = vi.fn();
let tables: Record<string, Record<string, unknown> | null> = {};
let refused: Set<string> = new Set();
function builder(table: string) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit"]) b[m] = () => b;
  b.maybeSingle = async () =>
    refused.has(table) ? { data: null, error: { message: "permission denied" } } : { data: tables[table] ?? null, error: null };
  return b;
}
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ from: (t: string) => builder(t), rpc: (...a: unknown[]) => rpc(...a) }),
}));
vi.mock("@/components/ui/ToastProvider", () => ({ useToast: () => () => {} }));
vi.mock("@/components/profile/FollowButton", () => ({
  FollowButton: ({ followLabel }: { followLabel: string }) => createElement("button", { "data-follow": "" }, followLabel),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}));

const strip = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("which filter a notification belongs to", () => {
  it("goes by the family its type starts with", () => {
    expect(["hype_post", "hype_shot", "hype_comment", "hype_summary"].map(filterOf)).toEqual(["hypes", "hypes", "hypes", "hypes"]);
    expect(["comment_post", "comment_shot", "comment_reply"].map(filterOf)).toEqual(["comments", "comments", "comments"]);
    expect(["follow", "follow_request", "follow_accepted"].map(filterOf)).toEqual(["follows", "follows", "follows"]);
    expect(["mention_post", "mention_comment"].map(filterOf)).toEqual(["mentions", "mentions"]);
  });
  it("leaves the rest to All, and matches whole words, not prefixes", () => {
    for (const t of ["share", "rehype", "spotlight_page", "report_received", "hyped", "followers"]) expect(filterOf(t), t).toBeNull();
    expect(passesFilter("share", "all")).toBe(true);
    expect(passesFilter("share", "hypes")).toBe(false);
    expect(passesFilter("hype_post", "hypes")).toBe(true);
    expect(passesFilter("hype_post", "comments")).toBe(false);
  });
  it("counts each filter, All counting everything", () => {
    expect(filterCounts(["hype_post", "hype_shot", "follow", "share", "mention_post"])).toEqual({
      all: 5, hypes: 2, comments: 0, follows: 1, mentions: 1,
    });
  });
});

describe("the right-hand column", () => {
  it("is not drawn on Activity, whose two panes take the window", () => {
    expect(asideShownOn("/notifications")).toBe(false);
    expect(asideShownOn("/home")).toBe(true);
  });
});

describe("the chips", () => {
  it("are the four drawn in AY2", () => {
    expect(ACTIVITY_FILTERS.map((f) => f.label)).toEqual(["All", "Hypes", "Comments", "Follows"]);
  });
});

describe("what the pane shows", () => {
  const post = { kind: "post", id: "p1" } as const;
  it("answers comments and mentions on a post or Shot, greets people, shows things", () => {
    expect(detailKind("comment_post", post)).toBe("comment");
    expect(detailKind("comment_reply", { kind: "shot", id: "s1" })).toBe("comment");
    expect(detailKind("mention_post", { kind: "post-comment", postId: "p1", commentId: "c1" })).toBe("comment");
    expect(detailKind("mention_show", { kind: "show", id: "w1" })).toBe("thing");
    expect(detailKind("follow", { kind: "profile", username: "a" })).toBe("person");
    expect(detailKind("follow_accepted", { kind: "profile", username: "a" })).toBe("person");
    expect(detailKind("hype_post", post)).toBe("thing");
    expect(detailKind("security_alert", { kind: "security" })).toBe("plain");
  });
  it("finds the post under a comment link", () => {
    expect(postOrShot({ kind: "post-comment", postId: "p1", commentId: "c1" })).toEqual({ kind: "post", id: "p1" });
    expect(postOrShot({ kind: "show", id: "w" })).toBeNull();
  });
  it("names the Open button for where it goes", () => {
    expect(openLabel(post)).toBe("Open post");
    expect(openLabel({ kind: "shot", id: "s" })).toBe("Open Shot");
    expect(openLabel({ kind: "profile", username: "a" })).toBe("Open profile");
  });
  it("replies into the comment's thread with the same RPCs as the comments sheet", () => {
    expect(replyCall(post, "hi", "me", "c9")).toEqual({
      fn: "create_comment",
      args: { p_post_id: "p1", p_body: "hi", p_owner_id: "me", p_parent_id: "c9" },
    });
    expect(replyCall({ kind: "shot", id: "s1" }, "hi", "me", "c9")).toEqual({
      fn: "create_shot_comment",
      args: { p_shot_id: "s1", p_body: "hi", p_owner_id: "me", p_parent_id: "c9" },
    });
  });
  it("names who a reply answers, once", () => {
    expect(replyBody("  thanks ", "tahaa")).toBe("@tahaa thanks");
    expect(replyBody("@tahaa thanks", "tahaa")).toBe("@tahaa thanks");
    expect(replyBody("   ", "tahaa")).toBe("");
  });
});

describe("ActivityDetailPane", () => {
  let root: Root | undefined;
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement("div");
    document.body.append(host);
    rpc.mockReset();
    rpc.mockResolvedValue({ data: "new", error: null });
    tables = {};
    refused = new Set();
  });
  afterEach(() => {
    act(() => root?.unmount());
    host.remove();
  });

  const actor = { display_name: "Tahaa", username: "tahaa", avatar_hue: 1, avatar_url: null };
  const group = (type: string, target: unknown) => ({
    key: "k", type, ids: ["n"], actors: [actor], actorCount: 1, body: "commented on your post",
    isRead: false, latestAt: new Date().toISOString(), thumb: null, target, actorId: "u-tahaa",
  });

  async function render(props: Record<string, unknown>) {
    const { ActivityDetailPane } = await import("@/components/notifications/ActivityDetailPane");
    root = createRoot(host);
    await act(async () => root!.render(createElement(ActivityDetailPane, props as never)));
    await act(async () => {});
  }
  const pane = () => document.body.querySelector("[data-activity-split]")!;

  it("says to pick one when nothing is picked, portalled to the body", async () => {
    await render({ group: null, href: null });
    expect(pane()).not.toBeNull();
    expect(host.querySelector("[data-activity-split]")).toBeNull();
    expect(pane().textContent).toContain("Pick a notification");
  });

  it("shows the comment and posts a reply into its thread", async () => {
    tables = {
      posts: { user_id: "me", caption: "sunset", image_urls: ["https://x/p.jpg"] },
      comments: { id: "c9", body: "so good 🔥" },
    };
    await render({ group: group("comment_post", { kind: "post", id: "p1" }), href: "/p/p1" });
    expect(pane().querySelector("[data-activity-said]")?.textContent).toBe("so good 🔥");
    expect(pane().querySelector("img[data-activity-picture]")?.getAttribute("src")).toBe("https://x/p.jpg");
    expect(pane().querySelector('a[href="/p/p1"]')?.textContent).toBe("Open post");
    const input = pane().querySelector("input")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "thank you");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => pane().querySelector("form")!.requestSubmit());
    expect(rpc).toHaveBeenCalledWith("create_comment", {
      p_post_id: "p1", p_body: "@tahaa thank you", p_owner_id: "me", p_parent_id: "c9",
    });
    expect(pane().textContent).toContain("Replied.");
  });

  it("says so when the comment cannot be read, rather than hiding the reply box quietly", async () => {
    tables = { posts: { user_id: "me", caption: "sunset" } };
    refused = new Set(["comments"]);
    await render({ group: group("comment_post", { kind: "post", id: "p1" }), href: "/p/p1" });
    expect(pane().querySelector("[data-activity-failed]")?.textContent).toContain("Couldn't load this");
    expect(pane().querySelector('a[href="/p/p1"]')).not.toBeNull();
  });

  it("offers Follow back for a follow", async () => {
    await render({ group: group("follow", { kind: "profile", username: "tahaa" }), href: "/u/tahaa", followState: "none" });
    expect(pane().querySelector("[data-follow]")?.textContent).toBe("Follow back");
    expect(pane().querySelector("form")).toBeNull();
  });
});

describe("Activity page wiring", () => {
  const page = strip(readFileSync("src/app/(app)/notifications/page.tsx", "utf8"));
  const css = readFileSync("src/app/globals.css", "utf8");
  it("filters the grouped rows, needs-you and day sections alike, from the one list", () => {
    expect(page).toMatch(/const groups = useMemo\(\(\) => allGroups\.filter\(\(g\) => passesFilter\(g\.type, filter\)\), \[allGroups, filter\]\);/);
    expect(page).toMatch(/const needs = groups\.filter\(/);
    expect(page).toMatch(/const rest = groups\.filter\(/);
  });
  it("draws the chips and the pane only on a wide window with a mouse", () => {
    expect(page).toMatch(/const wide = useWideShots\(\);/);
    expect(page).toMatch(/\{wide && \(\s*<div role="group" aria-label="Filter Activity" data-activity-chips/);
    // The pane and picking need the wide page, and not the rail's drawer
    // (AP1, 16 Dec), which shows the list alone with rows as links.
    expect(page).toMatch(/const split = wide && !inDrawer;/);
    expect(page).toMatch(/\{split && \(\s*<ActivityDetailPane/);
    expect(page.match(/onPick=\{split \? \(\) => setPicked\(g\.key\) : undefined\}/g)?.length).toBe(2);
  });
  it("opens a picked row in the pane instead of following its link", () => {
    expect(page).toMatch(/if \(onPick && !e\.metaKey && !e\.ctrlKey && !e\.shiftKey\) \{ e\.preventDefault\(\); onPick\(\); \}/);
  });
  it("pins the list beside the rail only while the pane is there, with a mouse", () => {
    const block = css.slice(css.indexOf("--activity-list-w: 480px"), css.indexOf("The full-screen screens"));
    expect(block).toMatch(/@media \(min-width: 1024px\) and \(pointer: fine\) \{\s*:root:has\(\[data-activity-split\]\) \[data-desktop-page\] \{[^}]*position: fixed;[^}]*left: var\(--sidenav-w\);[^}]*width: var\(--activity-list-w\);[^}]*overflow-y: auto;/);
  });
});
