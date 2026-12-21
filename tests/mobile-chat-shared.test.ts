import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SHARED_KINDS, SHARED_SELECT } from "@hypefy/core/chat-shared";
import {
  NO_SHARED,
  SHARED_EMPTY,
  SHARED_EMPTY_FILTERED,
  SHARED_TAB_LABELS,
  albumOf,
  loadShared,
  type SharedClient,
  sharedPostRoute,
  theirsLabel,
  voiceLength,
  whoSent,
} from "../apps/mobile/src/messages/shared";

/**
 * What was shared in a chat, on the phone's chat info page (21 Dec 2026):
 * the web's Shared section. Reads are driven; the panel is read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}
const flat = (s: string) => s.replace(/\s+/g, " ");

const WEB_PAGE = flat(readFileSync("src/app/(app)/messages/[threadId]/info/page.tsx", "utf8"));
const WEB_PANEL = readFileSync("src/components/messages/ConversationMedia.tsx", "utf8");

type Reply = { data: unknown; error: unknown };
function fake(replies: Reply[]) {
  const calls: string[][] = [];
  const client = {
    from(table: string) {
      const steps = [`from ${table}`];
      calls.push(steps);
      const c = {
        select: (s: string) => (steps.push(`select ${s}`), c),
        eq: (k: string, v: string | boolean) => (steps.push(`eq ${k}=${v}`), c),
        in: (k: string, v: string[]) => (steps.push(`in ${k}=${v.join(",")}`), c),
        ilike: (k: string, v: string) => (steps.push(`ilike ${k}=${v}`), c),
        order: (k: string, o: { ascending: boolean }) => (steps.push(`order ${k} ${o.ascending}`), c),
        limit: (n: number) => (steps.push(`limit ${n}`), c),
        then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(replies.shift() ?? { data: null, error: null }).then(ok, bad),
      };
      return c;
    },
  };
  return { client: client as unknown as SharedClient, calls };
}

describe("the reads", () => {
  it("are the web page's two reads, step for step", async () => {
    const f = fake([{ data: [], error: null }, { data: [], error: null }]);
    await loadShared(f.client, "c1");
    expect(f.calls[0]).toEqual([
      "from messages",
      `select ${SHARED_SELECT}`,
      "eq conversation_id=c1",
      `in kind=${SHARED_KINDS.join(",")}`,
      "eq is_unsent=false",
      "order created_at false",
      "limit 300",
    ]);
    expect(f.calls[1]).toEqual([
      "from messages",
      "select id, kind, body, sender_id, created_at",
      "eq conversation_id=c1",
      "eq kind=text",
      "eq is_unsent=false",
      "ilike body=%http%",
      "order created_at false",
      "limit 100",
    ]);
    // The web page asks the same: the same shared select, the same limits.
    expect(WEB_PAGE).toContain('.select(SHARED_SELECT) .eq("conversation_id", threadId) .in("kind", SHARED_KINDS) .eq("is_unsent", false) .order("created_at", { ascending: false }) .limit(300)');
    expect(WEB_PAGE).toContain('.eq("kind", "text") .eq("is_unsent", false) .ilike("body", "%http%") .order("created_at", { ascending: false }) .limit(100)');
  });

  it("merges both newest first and sorts them into the three tabs", async () => {
    const f = fake([
      {
        data: [
          { id: "p", kind: "image", body: "https://x/storage/v1/object/public/chat-media/a.jpg", sender_id: "u", created_at: "2026-12-03T00:00:00Z" },
          { id: "v", kind: "voice", body: JSON.stringify({ url: "https://x/v.webm", duration: 7 }), sender_id: "u", created_at: "2026-12-01T00:00:00Z" },
        ],
        error: null,
      },
      { data: [{ id: "t", kind: "text", body: "see https://example.com/a.", sender_id: "w", created_at: "2026-12-02T00:00:00Z" }], error: null },
    ]);
    const got = await loadShared(f.client, "c");
    expect(got.media.map((m) => m.id)).toEqual(["p"]);
    expect(got.more.map((m) => m.id)).toEqual(["t-0", "v"]);
    expect(got.more[0]).toMatchObject({ kind: "link", host: "example.com", url: "https://example.com/a" });
  });

  it("a refused read is nothing shared, not a crash", async () => {
    const f = fake([{ data: null, error: { message: "no" } }, { data: null, error: { message: "no" } }]);
    expect(await loadShared(f.client, "c")).toEqual(NO_SHARED);
  });
});

describe("the words and small rules", () => {
  it("empty states and tab labels are the web's", () => {
    for (const t of Object.values(SHARED_EMPTY)) {
      expect(WEB_PANEL).toContain(`title: "${t.title}"`);
      expect(WEB_PANEL).toContain(`text: "${t.text}"`);
    }
    expect(WEB_PANEL).toContain(`"${SHARED_EMPTY_FILTERED.title}"`);
    expect(WEB_PANEL).toContain(`"${SHARED_EMPTY_FILTERED.text}"`);
    for (const [id, label] of Object.entries(SHARED_TAB_LABELS)) expect(WEB_PANEL).toContain(`{ id: "${id}", label: "${label}"`);
  });

  it("who sent it, and the third chip", () => {
    const people = { me: { name: "Me", hue: 1, avatarUrl: null }, b: { name: "Bea", hue: 2, avatarUrl: null } };
    expect(whoSent("me", "me", people)).toBe("You");
    expect(whoSent("b", "me", people)).toBe("Bea");
    expect(whoSent("gone", "me", people)).toBe("Them");
    expect(theirsLabel(people, "me", false)).toBe("Bea");
    expect(theirsLabel(people, "me", true)).toBe("Others");
    expect(theirsLabel({ me: people.me }, "me", false)).toBe("Them");
  });

  it("the viewer opens on the tapped photo, among those sent with it only", () => {
    const m = (id: string, messageId: string) => ({ id, messageId, senderId: "u", at: "", kind: "image" as const, url: id });
    const all = [m("a-0", "a"), m("x", "x"), m("a-1", "a"), m("a-2", "a")];
    const got = albumOf(all, all[2]);
    expect(got.items.map((i) => i.id)).toEqual(["a-0", "a-1", "a-2"]);
    expect(got.start).toBe(1);
  });

  it("a post opens its page, a Shot the reel, a gone one nothing", () => {
    const base = { id: "m", messageId: "m", senderId: "u", at: "", thumb: null, video: null, username: null };
    expect(sharedPostRoute({ ...base, kind: "post", targetId: "p1" })).toEqual({ pathname: "/post/[id]", params: { id: "p1" } });
    expect(sharedPostRoute({ ...base, kind: "shot", targetId: "s1" })).toEqual({ pathname: "/shots", params: { start: "s1" } });
    expect(sharedPostRoute({ ...base, kind: "shot", targetId: null })).toBeNull();
  });

  it("a voice note's length", () => {
    expect(voiceLength(undefined)).toBe("0:00");
    expect(voiceLength(7.4)).toBe("0:07");
    expect(voiceLength(75)).toBe("1:15");
  });
});

describe("the panel and the info page", () => {
  const panel = code("apps/mobile/src/messages/SharedPanel.tsx");
  const info = code("apps/mobile/app/chat-info/[id].tsx");

  it("the chips narrow the tab by sender, and the empty words follow the chip", () => {
    expect(panel).toMatch(/bySender<[^>]+>\(shared\[tab\], from, me\)/);
    expect(panel).toMatch(/title=\{from === "all" \? SHARED_EMPTY\[tab\]\.title : SHARED_EMPTY_FILTERED\.title\}/);
  });

  it("a file opens by its signed link; a gone post opens nothing", () => {
    expect(panel).toMatch(/const target = item\.kind === "file" \? signed : item\.url;/);
    expect(panel).toMatch(/if \(!route\) \{\s*return \(\s*<View style=\{\[styles\.postTile, styles\.postGone\]\}>/);
  });

  it("the info page has Shared between Members and Privacy, counting all three kinds", () => {
    expect(info).toMatch(/\{ id: "members"[\s\S]*?\{ id: "shared", label: "Shared", count: String\(files\.media\.length \+ files\.posts\.length \+ files\.more\.length\) \},\s*\{ id: "privacy"/);
    expect(info).toContain("loadShared(supabase as never, conversationId)");
    expect(info).toMatch(/\{section === "shared" && \([\s\S]*?<SharedPanel shared=\{files\} me=\{me\} people=\{people\} isGroup=\{chat\.isGroup\} tab=\{sharedTab\} \/>/);
  });
});
