import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BAR_ORDER, askUnread, loadBarProfile, unreadLabel } from "../apps/mobile/src/nav/bar";

/**
 * The phone's bottom bar is the web's BottomNav (14 Dec 2026).
 *
 * Naitik on his phone: "The ui of app is extremely different from our
 * original design of webapp". The bar was the plainest case: the phone drew
 * Home, Shots, Messages, Profile with labels and the create button on the
 * right end; the web draws Home, Messages, +, Shots, your photo, with no
 * labels and a lime pill under the active icon.
 */

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const web = strip(readFileSync("src/components/layout/BottomNav.tsx", "utf8"));
const bar = strip(readFileSync("apps/mobile/src/nav/BottomBar.tsx", "utf8"));
const webJsx = web.slice(web.indexOf("<nav "), web.indexOf("</nav>"));

describe("the order is the web's, read out of its JSX", () => {
  it("Home, Messages, create, Shots, Profile", () => {
    const marks: [string, string][] = [
      ["/home", 'href="/home"'],
      ["/messages", 'href="/messages"'],
      ["create", 'aria-label="Create"'],
      ["/shots", 'href="/shots"'],
      ["/profile", 'href="/profile"'],
    ];
    const found = marks
      .map(([slot, mark]) => ({ slot, at: webJsx.indexOf(mark) }))
      .filter((m) => m.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((m) => m.slot);
    expect(found).toHaveLength(5);
    expect(BAR_ORDER).toEqual(found);
  });

  it("the bar draws BAR_ORDER, and has no labels", () => {
    expect(bar).toMatch(/\{BAR_ORDER\.map\(\(slot\) =>/);
    expect(bar).not.toMatch(/<Text[^>]*>\s*\{?(Home|Shots|Messages|Profile)/);
  });
});

describe("the web's measurements", () => {
  it("icons are 26, filled and lifted when active, regular when not", () => {
    expect(web).toMatch(/size=\{26\}\s*weight=\{active \? "fill" : "regular"\}/);
    expect(bar).toMatch(/weight=\{active \? "fill" : "regular"\} color=\{active \? palette\.foreground : palette\.faint\} size=\{26\}/);
    expect(web).toMatch(/active \? "-translate-y-0\.5 scale-105" : ""/);
    expect(bar).toMatch(/const LIFT = \{ y: -2, scale: 1\.05 \};/);
    expect(bar).toMatch(/<Lift active=\{active\}>\s*<Glyph name=\{ICON\[slot\]\}/);
  });

  it("the pill under the active tab is h-1, w-4 lime; w-1 clear at rest", () => {
    expect(web).toMatch(/h-1 rounded-full/);
    expect(web).toMatch(/active \? "w-4 bg-accent" : "w-1 bg-transparent"/);
    expect(bar).toMatch(/dot: \{ height: 4, borderRadius: 2 \}/);
    expect(bar).toMatch(/dotOn: \{ width: 16, backgroundColor: palette\.accent \}/);
    // At rest it is the same pill shrunk to 4 wide and clear, so it can grow on the native side.
    expect(bar).toMatch(/const DOT = \{ off: 4, on: 16 \};/);
    expect(bar).toMatch(/outputRange: \[DOT\.off \/ DOT\.on, 1\]/);
    expect(bar).toMatch(/opacity: on, transform: \[\{ scaleX \}\]/);
  });

  it("create is h-11 w-[68px], lifted 6, corner 20, a bold Plus of 26", () => {
    expect(web).toMatch(/h-11 w-\[68px\] -translate-y-1\.5 items-center justify-center rounded-\[20px\] bg-accent/);
    expect(web).toMatch(/<Plus size=\{26\} weight="bold"/);
    expect(bar).toMatch(/height: 44,\s*width: 68,\s*borderRadius: 20,/);
    expect(bar).toMatch(/transform: \[\{ translateY: -6 \}\]/);
    expect(bar).toMatch(/<Glyph name="Plus" weight="bold" color=\{palette\.accentInk\} size=\{26\} \/>/);
  });

  it("Profile is your photo at 28 with a 9 corner", () => {
    expect(web).toMatch(/size=\{28\}\s*className=\{`rounded-\[9px\]/);
    expect(bar).toMatch(/<Avatar name=\{me\?\.name \?\? ""\} hue=\{me\?\.hue \?\? 200\} src=\{me\?\.avatarUrl\} size=\{28\} radius=\{9\} \/>/);
  });

  it("an item is 48 square; the bar is navHeight plus the inset", () => {
    expect(web).toMatch(/flex h-12 w-12 flex-col items-center justify-center gap-1/);
    expect(bar).toMatch(/item: \{ width: 48, height: 48, alignItems: "center", justifyContent: "center", gap: 4 \}/);
    expect(bar).toMatch(/height: layout\.navHeight \+ Math\.max\(0, insets\.bottom\)/);
  });

  it("the unread badge hides while you stand on Messages", () => {
    expect(bar).toMatch(/const badge = here === "messages" \? null : unreadLabel\(unread\);/);
  });
});

describe("unreadLabel", () => {
  it("nothing at 0, the number to 9, then 9+", () => {
    expect(unreadLabel(0)).toBeNull();
    expect(unreadLabel(-1)).toBeNull();
    expect(unreadLabel(1)).toBe("1");
    expect(unreadLabel(9)).toBe("9");
    expect(unreadLabel(10)).toBe("9+");
  });
});

function client(opts: { user?: { id: string } | null; row?: unknown; rowError?: unknown; rpc?: { data: unknown; error: unknown } }) {
  const asked: unknown[] = [];
  return {
    asked,
    c: {
      auth: { getUser: async () => ({ data: { user: opts.user ?? null } }) },
      from: (t: string) => ({
        select: (cols: string) => ({
          eq: (col: string, v: string) => ({
            maybeSingle: async () => {
              asked.push([t, cols, col, v]);
              return { data: opts.row ?? null, error: opts.rowError ?? null };
            },
          }),
        }),
      }),
      rpc: async (fn: string) => {
        asked.push(fn);
        return opts.rpc ?? { data: null, error: null };
      },
    },
  };
}

describe("loadBarProfile: your photo, name and colour", () => {
  it("reads your own row", async () => {
    const k = client({ user: { id: "u1" }, row: { display_name: "Naitik", username: "naitik", avatar_hue: 120, avatar_url: "https://x/a.webp" } });
    expect(await loadBarProfile(k.c)).toEqual({ name: "Naitik", hue: 120, avatarUrl: "https://x/a.webp" });
    expect(k.asked).toEqual([["profiles", "display_name, username, avatar_hue, avatar_url", "id", "u1"]]);
  });

  it("falls back to the username, and the default hue", async () => {
    const k = client({ user: { id: "u1" }, row: { display_name: "", username: "naitik", avatar_hue: null, avatar_url: null } });
    expect(await loadBarProfile(k.c)).toEqual({ name: "naitik", hue: 200, avatarUrl: null });
  });

  it("signed out, or a failed read, is null and asks nothing more", async () => {
    const out = client({ user: null });
    expect(await loadBarProfile(out.c)).toBeNull();
    expect(out.asked).toEqual([]);
    expect(await loadBarProfile(client({ user: { id: "u" }, rowError: { message: "x" }, row: { username: "a" } }).c)).toBeNull();
  });
});

describe("askUnread: the web's count", () => {
  it("unread_dm_count, and no answer when it fails: 0 would say you had read everything", async () => {
    const ok = client({ rpc: { data: 3, error: null } });
    expect(await askUnread(ok.c)).toBe(3);
    expect(ok.asked).toEqual(["unread_dm_count"]);
    expect(await askUnread(client({ rpc: { data: 3, error: { message: "x" } } }).c)).toBeNull();
    expect(await askUnread(client({ rpc: { data: null, error: null } }).c)).toBeNull();
  });
});
