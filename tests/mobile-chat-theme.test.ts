import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadChatInfo, loadThemeAccess, setChatTheme, themesOffered } from "../apps/mobile/src/messages/info";
import { loadChatTheme } from "../apps/mobile/src/messages/load";
import { CHAT_THEMES } from "../packages/core/src/chat-looks";

/**
 * Picking a chat theme on the phone (24 Dec 2026). The web's chat info has
 * a "Chat theme" quick action; the phone drew themes (PR 320) but could not
 * set one.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

type Reply = { data: unknown; error: unknown };

function fake(replies: Record<string, Reply[]> = {}, rpcReply: Reply = { data: null, error: null }) {
  const steps: string[] = [];
  const chain = (table: string) => {
    const take = () => Promise.resolve(replies[table]?.shift() ?? { data: null, error: null });
    const c = {
      select: (s: string) => (steps.push(`${table} select ${s}`), c),
      eq: (k: string, v: string) => (steps.push(`${table} ${k}=${v}`), c),
      in: (k: string, v: string[]) => (steps.push(`${table} ${k} in ${v.join(",")}`), c),
      maybeSingle: () => take(),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => take().then(ok, bad),
    };
    return c;
  };
  const client = {
    from: (t: string) => chain(t),
    rpc: (fn: string, args: Record<string, unknown>) => (steps.push(`rpc ${fn} ${JSON.stringify(args)}`), Promise.resolve(rpcReply)),
  };
  return { client: client as never, steps };
}

const me = { user_id: "me", role: "member", muted_at: null, profiles: { id: "me", display_name: "Me", username: "me", avatar_hue: 1, avatar_url: null } };

describe("the info page knows the chat's theme", () => {
  it("reads it off the conversation", async () => {
    const f = fake({ conversation_members: [{ data: [me], error: null }], conversations: [{ data: { type: "direct", theme: "theme-arcade" }, error: null }] });
    expect((await loadChatInfo(f.client, "c1", "me"))?.theme).toBe("theme-arcade");
  });

  it("says default when there is none", async () => {
    const f = fake({ conversation_members: [{ data: [me], error: null }], conversations: [{ data: { type: "direct", theme: null }, error: null }] });
    expect((await loadChatInfo(f.client, "c1", "me"))?.theme).toBeNull();
  });
});

describe("what you can theme a chat with", () => {
  it("reads your Premium and your purchases, yours only", async () => {
    const f = fake({
      profiles: [{ data: { is_premium: true }, error: null }],
      purchases: [{ data: [{ product_id: "theme-arcade" }], error: null }],
    });
    expect(await loadThemeAccess(f.client, "me")).toEqual({ isPremium: true, owned: ["theme-arcade"] });
    expect(f.steps).toContain("profiles id=me");
    expect(f.steps).toContain("purchases user_id=me");
  });

  it("offers the free themes only when the reads are refused", async () => {
    const f = fake({ profiles: [{ data: null, error: { message: "no" } }], purchases: [{ data: null, error: { message: "no" } }] });
    expect(await loadThemeAccess(f.client, "me")).toEqual({ isPremium: false, owned: [] });
  });

  it("offers free themes, bought ones, and the chat's own; never a locked one", () => {
    const free = CHAT_THEMES.filter((t) => t.tier === "free").map((t) => t.id);
    const ids = (x: { id: string }[]) => x.map((t) => t.id);
    expect(ids(themesOffered(null, false, []))).toEqual(free);
    expect(ids(themesOffered(null, false, ["theme-arcade"]))).toContain("theme-arcade");
    expect(ids(themesOffered(null, false, ["theme-arcade"]))).not.toContain("theme-candy");
    expect(ids(themesOffered("theme-galaxy", false, []))).toContain("theme-galaxy");
    expect(ids(themesOffered(null, true, []))).toEqual(CHAT_THEMES.map((t) => t.id));
  });
});

describe("setting it", () => {
  it("calls set_chat_theme with the id, or null for the default", async () => {
    const f = fake();
    expect(await setChatTheme(f.client, "c1", "theme-lime")).toEqual({ ok: true });
    expect(await setChatTheme(f.client, "c1", null)).toEqual({ ok: true });
    expect(f.steps).toEqual([
      'rpc set_chat_theme {"p_conversation_id":"c1","p_theme":"theme-lime"}',
      'rpc set_chat_theme {"p_conversation_id":"c1","p_theme":null}',
    ]);
  });

  it("words a refusal as the web does", async () => {
    expect(await setChatTheme(fake({}, { data: null, error: { message: "Not unlocked" } }).client, "c1", "theme-pond")).toEqual({
      ok: false,
      problem: "That theme isn't unlocked yet",
    });
    expect(await setChatTheme(fake({}, { data: null, error: { message: "boom" } }).client, "c1", "theme-pond")).toEqual({
      ok: false,
      problem: "Couldn't change the theme",
    });
  });
});

describe("the thread redraws when someone changes it", () => {
  it("reads the theme alone, keeping what is on screen when the read fails", async () => {
    expect(await loadChatTheme(fake({ conversations: [{ data: { theme: "theme-ocean" }, error: null }] }).client, "c1")).toBe("theme-ocean");
    expect(await loadChatTheme(fake({ conversations: [{ data: { theme: null }, error: null }] }).client, "c1")).toBeNull();
    expect(await loadChatTheme(fake({ conversations: [{ data: null, error: { message: "no" } }] }).client, "c1")).toBeUndefined();
  });

  it("re-reads it when a system notice lands, as the web does", () => {
    const thread = code("apps/mobile/app/messages/[id].tsx");
    const insert = thread.slice(thread.indexOf('event: "INSERT"'), thread.indexOf('event: "UPDATE"'));
    expect(insert).toMatch(/if \(next\.kind === "system"\) \{\s*void loadChatTheme\(supabase as never, id\)/);
    expect(insert).toMatch(/if \(themeId !== undefined\) setHeader\(\(h\) => \(h \? \{ \.\.\.h, themeId \} : h\)\)/);
  });
});

describe("the info page offers it", () => {
  const screen = code("apps/mobile/app/chat-info/[id].tsx");
  const picker = code("apps/mobile/src/messages/ThemePicker.tsx");

  it("has a Chat theme action for everyone, not only a group's admins", () => {
    const actions = screen.slice(screen.indexOf("<View style={styles.actions}>"), screen.indexOf("<View style={styles.tabs}"));
    const theme = actions.indexOf("Chat theme");
    const gate = actions.indexOf("chat.isGroup && isAdmin");
    expect(theme).toBeGreaterThan(0);
    expect(gate).toBeGreaterThan(theme);
  });

  it("sets it through setChatTheme and keeps the new one on the page", () => {
    expect(screen).toMatch(/await setChatTheme\(supabase as never, conversationId, themeId\)/);
    expect(screen).toMatch(/setInfo\(\(was\) => \(was \? \{ \.\.\.was, theme: themeId \} : was\)\)/);
  });

  it("lists only what themesOffered gives", () => {
    expect(picker).toMatch(/const offered = themesOffered\(current, isPremium, owned\);/);
    expect(picker).toMatch(/offered\.map\(/);
    expect(picker).not.toMatch(/CHAT_THEMES/);
  });

  it("says what the web's sheet says", () => {
    const web = readFileSync("src/components/messages/ChatThemePicker.tsx", "utf8");
    for (const w of ["Chat theme", "Everyone in this chat sees the theme you pick.", "Default", "hey!", "see you at 8"]) {
      expect(web).toContain(w);
      expect(picker).toContain(w);
    }
  });
});
