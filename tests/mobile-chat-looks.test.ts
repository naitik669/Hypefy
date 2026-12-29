import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadThreadHeader } from "../apps/mobile/src/messages/load";
import { CHAT_THEMES } from "../packages/core/src/chat-looks";
import { STARS, DROPS } from "../apps/mobile/src/messages/ambient";

/**
 * Chat themes and bubble styles on the phone (24 Dec 2026). Nine chats on
 * live have a theme and four people wear a bubble style; the phone drew
 * the default look for all of them.
 */

function headerDb(conv: Record<string, unknown>, members: Record<string, unknown>[]) {
  const log: string[] = [];
  function chain(table: string) {
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) {
      b[m] = (...a: unknown[]) => {
        log.push(`${table}.${m}(${JSON.stringify(a)})`);
        return b;
      };
    }
    b.maybeSingle = async () => ({ data: conv, error: null });
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: members, error: null }).then(ok);
    return b;
  }
  return { log, client: { from: (t: string) => chain(t), rpc: async () => ({ data: null, error: null }) } };
}

const member = (id: string, profile: Record<string, unknown> = {}) => ({
  user_id: id,
  last_read_at: null,
  muted_at: null,
  profiles: { id, display_name: id, username: id, avatar_hue: 1, ...profile },
});

describe("the thread reads the chat's look", () => {
  it("asks for the theme and everyone's bubble style", async () => {
    const f = headerDb({ type: "direct", title: null, theme: "theme-arcade" }, [member("me"), member("ana")]);
    const h = await loadThreadHeader(f.client as never, "c1", "me");
    expect(h.themeId).toBe("theme-arcade");
    expect(f.log).toContain(`conversations.select(${JSON.stringify(["type, title, theme"])})`);
    expect(f.log.find((l) => l.startsWith("conversation_members.select"))).toMatch(/profiles\([^)]*\bbubble_style\b/);
  });

  it("no theme is the default look", async () => {
    const f = headerDb({ type: "direct", title: null, theme: null }, [member("me")]);
    expect((await loadThreadHeader(f.client as never, "c1", "me")).themeId).toBeNull();
  });

  it("bubble styles are everyone's, yours too, as they may show them now", async () => {
    const f = headerDb({ type: "group", title: "x" }, [
      member("me", { bubble_style: "bubble-pond", is_premium: true }),
      member("ana", { bubble_style: "bubble-pond", is_premium: false }),
      member("bo", { bubble_style: "bubble-kawaii", is_premium: false }),
      member("cy"),
    ]);
    const h = await loadThreadHeader(f.client as never, "c1", "me");
    expect(h.bubbleStyles).toEqual({
      me: "bubble-pond",
      // A Premium style drops while its wearer has no Premium...
      ana: null,
      // ...a Shop one was bought and shows for good.
      bo: "bubble-kawaii",
      cy: null,
    });
  });
});

const SCREEN = readFileSync("apps/mobile/app/messages/[id].tsx", "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("the thread draws it", () => {
  it("each message's look is the web's resolveBubble: sender's style, else the theme's side", () => {
    expect(SCREEN).toMatch(
      /look=\{resolveBubble\(\{ mine, senderStyleId: header\?\.bubbleStyles\[item\.sender_id\], theme \}\)\}/,
    );
    expect(SCREEN).toMatch(/const theme = findChatTheme\(header\?\.themeId\);/);
  });

  it("the theme's background and ambient sit behind the list", () => {
    const area = SCREEN.slice(SCREEN.indexOf("<View style={styles.listArea}>"), SCREEN.indexOf("<FlatList"));
    expect(area).toMatch(/\{theme && <Paint css=\{theme\.background\} \/>\}/);
    expect(area).toMatch(/\{theme\?\.ambient && <ChatAmbient kind=\{theme\.ambient\} \/>\}/);
  });

  it("only plain text is dressed, and the decoration sits on the last of a run", () => {
    expect(SCREEN).toMatch(/const dressed = look && !unsupported && !failed \? look : null;/);
    // One that did not send is red instead, as on the web (25 Dec 2026).
    expect(SCREEN).toMatch(/const failed = message\._status === "failed";/);
    expect(readFileSync("src/components/messages/RealChatView.tsx", "utf8")).toMatch(/m\._status === "failed"\s*\? "border border-danger\/45 bg-danger\/10 text-danger/);
    expect(SCREEN).toMatch(/const decorated = !!\(dressed\?\.decor && showTime\);/);
    expect(SCREEN).toMatch(/\{dressed && <Paint css=\{dressed\.bubble\.background\} clip=\{corners\} \/>\}/);
    expect(SCREEN).toMatch(/dressed \? styles\.dressed : mine \? styles\.mine : styles\.theirs/);
  });

  it("the words take the look's colour, the time its meta colour", () => {
    expect(SCREEN).toMatch(/const ink = dressed \? \{ color: dressed\.bubble\.color \} : null;/);
    expect(SCREEN).toMatch(/const meta = dressed \? \{ color: dressed\.bubble\.meta \} : null;/);
    expect(SCREEN).toMatch(/<Text style=\{\[styles\.time, mine && styles\.timeMine, meta, failed && styles\.failedText\]\}>\{when\}<\/Text>/);
    expect(SCREEN).toMatch(/<Text style=\{\[styles\.body, mine \? styles\.bodyMine : null, ink, face, unsupported && styles\.quiet, failed && styles\.failedText\]\}>/);
  });

  it("the card bubbles (posts, Shots, page replies) are drawn before the look applies", () => {
    const bubble = SCREEN.slice(SCREEN.indexOf("function Bubble("));
    expect(bubble.indexOf('card?.as === "post"')).toBeLessThan(bubble.indexOf("const dressed ="));
  });
});

describe("the ambient layer matches the web's", () => {
  it("same stars and rain columns as ChatAmbient", () => {
    const web = readFileSync("src/components/messages/ChatAmbient.tsx", "utf8");
    const starsWeb = web.slice(web.indexOf("const STARS = ["), web.indexOf("] as const;") + 1);
    const nums = (s: string) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    expect(STARS.flat()).toEqual(nums(starsWeb));
    expect([...DROPS]).toEqual(nums(web.slice(web.indexOf("const DROPS"), web.indexOf("] as const;", web.indexOf("const DROPS")))));
  });

  it("every theme with an ambient is one the phone draws", () => {
    for (const t of CHAT_THEMES) if (t.ambient) expect(["stars", "rain"]).toContain(t.ambient);
  });
});
