import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ACCOUNTS_KEY, forgetAccount, keepSession, otherAccounts, readSaved, switchTo, type AccountStore } from "../apps/mobile/src/accounts/saved";
import { HOLD_MS, PITCH, REACH, TILE, tileAt, tilePoints } from "../apps/mobile/src/nav/hold";
import { CREATE_ITEMS, HOME_ITEMS, MAX_RECENTS, accountItems, recentChats } from "../apps/mobile/src/nav/hold-items";
import type { SavedAccount } from "@hypefy/core/account-list";

/**
 * Hold gestures on the phone's tab bar (24 Dec 2026, his ask: "add touch
 * gestures in the app like holding profile shows switch accounts"). The
 * web's bar answers a hold on Home, Messages, + and your photo; the phone's
 * answered none, and the phone kept one account only.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

function memoryStore(start: Record<string, string> = {}) {
  const items = { ...start };
  let writes = 0;
  const store: AccountStore = {
    getItem: async (k) => items[k] ?? null,
    setItem: async (k, v) => {
      writes++;
      items[k] = v;
    },
  };
  return { items, store, writes: () => writes };
}

const acct = (userId: string, extra: Partial<SavedAccount> = {}): SavedAccount => ({
  userId,
  email: `${userId}@x.co`,
  displayName: userId.toUpperCase(),
  username: userId,
  avatarHue: 10,
  avatarUrl: null,
  accessToken: `a-${userId}`,
  refreshToken: `r-${userId}`,
  ...extra,
});
const session = (id: string, access = `a-${id}`, refresh = `r-${id}`) => ({ user: { id, email: `${id}@x.co` }, access_token: access, refresh_token: refresh });

describe("the accounts kept on this phone", () => {
  it("keeps every session signed in with, and its rotated tokens", async () => {
    const m = memoryStore();
    await keepSession(m.store, session("riya"), { display_name: "Riya", username: "riya", avatar_hue: 3, avatar_url: null });
    await keepSession(m.store, session("dev"), null);
    await keepSession(m.store, session("riya", "a2", "r2"), null);
    const list = await readSaved(m.store);
    expect(list.map((a) => a.userId)).toEqual(["riya", "dev"]);
    expect(list[0]).toMatchObject({ accessToken: "a2", refreshToken: "r2", displayName: "Riya" });
  });

  it("does not write when nothing moved", async () => {
    const m = memoryStore();
    const p = { display_name: "Riya", username: "riya", avatar_hue: 3, avatar_url: null };
    await keepSession(m.store, session("riya"), p);
    await keepSession(m.store, session("riya"), p);
    expect(m.writes()).toBe(1);
  });

  it("reads nothing from a broken or foreign value", async () => {
    expect(await readSaved(memoryStore({ [ACCOUNTS_KEY]: "nope" }).store)).toEqual([]);
    expect(await readSaved(memoryStore({ [ACCOUNTS_KEY]: '{"a":1}' }).store)).toEqual([]);
    expect(await readSaved(memoryStore({ [ACCOUNTS_KEY]: '[{"userId":"x"}]' }).store)).toEqual([]);
  });

  it("offers everyone but the account you are on", () => {
    expect(otherAccounts([acct("me"), acct("alt")], "me").map((a) => a.userId)).toEqual(["alt"]);
  });

  it("switches by setting the saved session", async () => {
    const m = memoryStore({ [ACCOUNTS_KEY]: JSON.stringify([acct("alt")]) });
    const calls: unknown[] = [];
    const auth = { setSession: async (t: unknown) => (calls.push(t), { error: null }) };
    expect(await switchTo(auth, m.store, acct("alt"))).toBe("ok");
    expect(calls).toEqual([{ access_token: "a-alt", refresh_token: "r-alt" }]);
    expect((await readSaved(m.store)).length).toBe(1);
  });

  it("drops an account whose refresh token is dead, and says so", async () => {
    const m = memoryStore({ [ACCOUNTS_KEY]: JSON.stringify([acct("alt"), acct("me")]) });
    const auth = { setSession: async () => ({ error: { message: "Invalid Refresh Token" } }) };
    expect(await switchTo(auth, m.store, acct("alt"))).toBe("expired");
    expect((await readSaved(m.store)).map((a) => a.userId)).toEqual(["me"]);
  });

  it("forgets one account and keeps the rest", async () => {
    const m = memoryStore({ [ACCOUNTS_KEY]: JSON.stringify([acct("a"), acct("b")]) });
    await forgetAccount(m.store, "a");
    expect((await readSaved(m.store)).map((a) => a.userId)).toEqual(["b"]);
  });
});

describe("what each hold offers", () => {
  it("gives Home the web's shortcuts without Marketplace, which the phone may not mention", () => {
    expect(HOME_ITEMS.map((i) => i.href)).toEqual(["/search", "/library", "/settings"]);
    const web = readFileSync("src/components/layout/BottomNav.tsx", "utf8");
    for (const href of ["/search", "/library", "/settings"]) expect(web).toContain(`href: "${href}"`);
  });

  it("gives + the web's four, Live in red", () => {
    expect(CREATE_ITEMS.map((i) => [i.label, i.href])).toEqual([
      ["Post", "/create/post"],
      ["Shot", "/create?mode=shot"],
      ["Show", "/create?mode=show"],
      ["Live", "/create?mode=live"],
    ]);
    expect(CREATE_ITEMS.find((i) => i.label === "Live")?.tone).toBe("danger");
  });

  const row = (id: string, at: string, extra: Record<string, unknown> = {}) => ({
    id,
    title: null,
    type: "dm",
    isRequest: false,
    pinned: false,
    unread: 2,
    muted: false,
    last_message_at: at,
    other: { display_name: id.toUpperCase(), username: id, avatar_hue: 1, avatar_url: "p.jpg" },
    ...extra,
  });

  it("puts pinned chats first, then the newest, never a request, five at most", () => {
    const rows = [
      row("old", "2026-12-01"),
      row("req", "2026-12-24", { isRequest: true }),
      row("pin", "2026-11-01", { pinned: true }),
      row("new", "2026-12-23"),
      row("a", "2026-12-10"),
      row("b", "2026-12-11"),
      row("c", "2026-12-12"),
    ];
    expect(recentChats(rows).map((c) => c.chat)).toEqual(["pin", "new", "c", "b", "a"]);
    expect(recentChats(rows).length).toBe(MAX_RECENTS);
  });

  it("shows no count on a muted chat, and no one person's photo on a group", () => {
    const [muted] = recentChats([row("m", "2026-12-01", { muted: true })]);
    expect(muted.unread).toBe(0);
    const [group] = recentChats([row("g", "2026-12-01", { type: "group", title: "Gang" })]);
    expect(group.label).toBe("Gang");
    expect(group.avatar?.src).toBeNull();
  });

  it("lists your other accounts by name, never by email, then Add account", () => {
    const items = accountItems([acct("alt", { displayName: null })]);
    expect(items.map((i) => i.label)).toEqual(["alt", "Add account"]);
    expect(items[1].href).toBe("/signin?add=1");
    expect(accountItems([]).map((i) => i.key)).toEqual(["add"]);
  });
});

describe("the gesture", () => {
  it("waits the web's hold", () => {
    expect(readFileSync("src/components/layout/NavHoldMenu.tsx", "utf8")).toContain(`const HOLD_MS = ${HOLD_MS};`);
    expect(readFileSync("src/components/layout/AccountSwitchPad.tsx", "utf8")).toContain(`const HOLD_MS = ${HOLD_MS};`);
  });

  it("stacks tiles straight up from the tab, the first nearest the thumb, kept on screen", () => {
    const pts = tilePoints("stack", { x: 300, y: 800, width: 48, height: 48 }, 3, 400);
    expect(pts[0].y).toBeGreaterThan(pts[1].y);
    expect(pts[0].y - pts[1].y).toBe(PITCH);
    expect(pts[0].y).toBeLessThan(800);
    const edge = tilePoints("stack", { x: 380, y: 800, width: 48, height: 48 }, 1, 400);
    expect(edge[0].x + TILE / 2).toBeLessThanOrEqual(400);
  });

  it("fans the create options left to right over the button", () => {
    const pts = tilePoints("arc", { x: 166, y: 800, width: 68, height: 44 }, 4, 400);
    expect(pts.map((p) => p.x)).toEqual([...pts.map((p) => p.x)].sort((a, b) => a - b));
    for (const p of pts) expect(p.y).toBeLessThan(800);
  });

  it("lights the nearest tile within reach, and none outside it", () => {
    const pts = [{ x: 100, y: 100 }, { x: 100, y: 162 }];
    expect(tileAt(pts, 105, 150)).toBe(1);
    expect(tileAt(pts, 100, 100 - REACH - 1)).toBeNull();
  });

  it("chooses only what is under the finger when it lifts, and a switch reloads from the start", () => {
    const bar = code("apps/mobile/src/nav/BottomBar.tsx");
    expect(bar).toMatch(/function letGo\(\) \{\s*const open = holdMenu\.get\(\);\s*holdMenu\.set\(null\);\s*if \(!open \|\| open\.at === null\) return;\s*void choose\(open\.items\[open\.at\] as Choice\);/);
    expect(bar).toMatch(/if \(done === "expired"\) \{[\s\S]*?return;\s*\}\s*router\.replace\("\/"\);/);
    expect(bar).toMatch(/onTouchMove: follow,\s*onTouchEnd: letGo,\s*onTouchCancel: cancel,/);
  });

  it("forgets an account when you sign out of it", () => {
    const row = code("apps/mobile/src/auth/SignOutRow.tsx");
    const out = row.indexOf("await supabase.auth.signOut()");
    const fail = row.indexOf("if (err)", out);
    const forget = row.indexOf("await forgetAccount(secureSessionStore, who.session.user.id)");
    expect(out).toBeGreaterThan(-1);
    expect(forget).toBeGreaterThan(fail);
  });

  it("says Live isn't built when + sends you to it", () => {
    expect(code("apps/mobile/app/create/index.tsx")).toContain('useState<Note>(() => (params.mode === "live" ? "live" : null))');
  });
});
