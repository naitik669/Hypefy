import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hueFromId, PUBLIC_PROFILE_COLUMNS } from "@hypefy/core/profile";
import { remarkRows } from "@hypefy/core/card-remarks";
import {
  addCardLink,
  cardData,
  handleLine,
  linkProblem,
  normaliseLink,
  removeCardLink,
  type LinkClient,
  idRows,
  loadCard,
  loadEntryShow,
  photoFallback,
  remarkSource,
  type CardClient,
  type CardData,
} from "../apps/mobile/src/profile/card";
import { COMMIT, dragTurn, facing, releaseTurn } from "../apps/mobile/src/profile/flip";

/**
 * The phone's profile card: the web's /u/[username]/card.
 *
 * The loaders take their client as an argument, so they are driven here
 * with a fake that records every call. Only what cannot run — JSX, routes,
 * the absence of Save ID — is read as source, with comments stripped.
 */

const code = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/\{\s*\}/g, "{}");

const STATS = { posts: 7, followers: 12, following: 3 };

function base(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "u-1",
    username: "maya",
    display_name: "Maya",
    bio: "hi",
    profile_tags: ["artist"],
    avatar_hue: 120,
    avatar_url: null,
    is_verified: false,
    created_at: "2026-06-03T00:00:00Z",
    member_no: 42,
    interests: ["music"],
    pronouns: "she/her",
    anthem: null,
    last_seen_at: null,
    show_activity: false,
    avatar_decoration: null,
    is_premium: false,
    name_font: null,
    name_glow: null,
    accent_id: "pink",
    ...over,
  };
}

describe("cardData: the web page's mapping, with its fallbacks", () => {
  it("falls back from display name to username to User", () => {
    expect(cardData(base(), STATS, null).name).toBe("Maya");
    expect(cardData(base({ display_name: null }), STATS, null).name).toBe("maya");
    expect(cardData(base({ display_name: null, username: null }), STATS, null).name).toBe("User");
  });

  it("takes the hue from the id when none is stored", () => {
    expect(cardData(base(), STATS, null).hue).toBe(120);
    expect(cardData(base({ avatar_hue: null }), STATS, null).hue).toBe(hueFromId("u-1"));
  });

  it("defaults last-seen sharing to on, and keeps an explicit off", () => {
    expect(cardData(base({ show_activity: null }), STATS, null).showActivity).toBe(true);
    expect(cardData(base({ show_activity: false }), STATS, null).showActivity).toBe(false);
  });

  it("is yours only when the viewer is its owner", () => {
    expect(cardData(base(), STATS, "u-1").isOwn).toBe(true);
    expect(cardData(base(), STATS, "u-2").isOwn).toBe(false);
    expect(cardData(base(), STATS, null).isOwn).toBe(false);
  });

  it("carries the accent, cosmetics and member number through", () => {
    const d = cardData(base({ is_premium: true, name_font: "f", name_glow: "g" }), STATS, null);
    expect(d.accentId).toBe("pink");
    expect(d.cosmetics).toEqual({ is_premium: true, name_font: "f", name_glow: "g" });
    expect(d.memberNo).toBe(42);
    expect(d.stats).toBe(STATS);
  });
});

describe("the back's rows", () => {
  const card = (over: Record<string, unknown> = {}) => cardData(base(over), STATS, null);

  it("hands remarkRows what HypefyIdFace hands it", () => {
    const d = card({ anthem: { title: "Song", artist: "A" }, avatar_decoration: "halo", is_verified: true });
    expect(remarkSource(d)).toEqual({
      userId: "u-1",
      tags: ["artist"],
      interests: ["music"],
      hasAnthem: true,
      memberNo: 42,
      joinedAt: "2026-06-03T00:00:00Z",
      posts: 7,
      hypers: 12,
      lastSeenAt: null,
      showActivity: false,
      frame: "halo",
      isPremium: false,
      verified: true,
    });
  });

  it("runs Member, Since, Pronouns, Roles, the remarks, then Anthem", () => {
    const d = card({ anthem: { title: "Song (feat. B)", artist: "A" } });
    const rows = idRows(d);
    const remarks = remarkRows(remarkSource(d));
    expect(remarks.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.label)).toEqual([
      "Member",
      "Since",
      "Pronouns",
      "Roles",
      ...remarks.map((r) => r.label),
      "Anthem",
    ]);
    expect(rows[0]).toEqual({ label: "Member", value: "0 0 4 2", strong: true });
    expect(rows[1].value).toBe("JUNE 2026");
    expect(rows[3].value).toBe("ARTIST");
    expect(rows.at(-1)!.value).toBe("Song — A");
    for (const r of rows.slice(4, 4 + remarks.length)) expect(r.lower).toBe(true);
  });

  it("leaves off a row with nothing to say", () => {
    const rows = idRows(card({ member_no: null, pronouns: null, profile_tags: [], created_at: null }));
    const labels = rows.map((r) => r.label);
    for (const gone of ["Member", "Since", "Pronouns", "Roles", "Anthem"]) expect(labels).not.toContain(gone);
  });
});

describe("the front's words", () => {
  const card = (over: Record<string, unknown> = {}) => cardData(base(over), STATS, null);

  it("sets the handle and pronouns on one line, either alone, or nothing", () => {
    expect(handleLine(card())).toBe("@maya · she/her");
    expect(handleLine(card({ pronouns: null }))).toBe("@maya");
    expect(handleLine(card({ username: null }))).toBe("she/her");
    expect(handleLine(card({ username: null, pronouns: null }))).toBeNull();
  });

  it("draws the web's gradient and initial when there is no photo", () => {
    expect(photoFallback(card({ avatar_hue: 340 }))).toEqual({
      from: "hsl(340 70% 46%)",
      to: "hsl(30 65% 30%)",
      initial: "M",
    });
    expect(photoFallback({ ...card(), name: "  " } as CardData).initial).toBe("?");
  });
});

/* ── Loaders ──────────────────────────────────────────────────────────── */

type Call = { table: string; steps: [string, unknown[]][] };

function fake(answers: Record<string, (c: Call) => { data?: unknown; error?: unknown; count?: number }>) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, steps: [] };
      calls.push(call);
      const settle = () => {
        const a = answers[table]?.(call) ?? { data: null };
        return { data: a.data ?? null, error: a.error ?? null, count: a.count ?? null };
      };
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gt", "order", "limit"]) {
        b[m] = (...args: unknown[]) => {
          call.steps.push([m, args]);
          return b;
        };
      }
      b.maybeSingle = () => {
        call.steps.push(["maybeSingle", []]);
        return Promise.resolve(settle());
      };
      b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(settle()).then(ok, bad);
      return b;
    },
    rpc() {
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { client: client as unknown as CardClient, calls };
}

const eqs = (c: Call) => c.steps.filter(([m]) => m === "eq").map(([, a]) => a);

describe("loadCard", () => {
  it("looks the profile up lower-cased, finished, with the public columns", async () => {
    const { client, calls } = fake({ profiles: () => ({ data: null }) });
    expect(await loadCard(client, "MaYa", "v")).toBeNull();
    const p = calls.find((c) => c.table === "profiles")!;
    expect(p.steps[0]).toEqual(["select", [PUBLIC_PROFILE_COLUMNS]]);
    expect(eqs(p)).toEqual([
      ["username", "maya"],
      ["profile_completed", true],
    ]);
  });

  it("reads the links in order, and the follow state for someone else's card", async () => {
    const links = [{ id: "l1", label: "Site", url: "https://a.b", position: 0 }];
    const { client, calls } = fake({
      profiles: () => ({ data: base() }),
      profile_links: () => ({ data: links }),
      posts: () => ({ count: 2 }),
      shots: () => ({ count: 1 }),
      follows: (c) => (c.steps.some(([m]) => m === "maybeSingle") ? { data: null } : { count: 4 }),
      follow_requests: () => ({ data: { target_id: "u-1" } }),
    });
    const got = await loadCard(client, "maya", "v");
    expect(got!.links).toEqual(links);
    expect(got!.follow).toEqual({ following: false, requested: true });
    expect(got!.data.stats.posts).toBe(3);
    const l = calls.find((c) => c.table === "profile_links")!;
    expect(l.steps).toEqual([
      ["select", ["id, label, url, position"]],
      ["eq", ["user_id", "u-1"]],
      ["order", ["position", { ascending: true }]],
    ]);
  });

  it("has no follow state on your own card, and asks for none", async () => {
    const { client, calls } = fake({ profiles: () => ({ data: base() }), profile_links: () => ({ data: [] }) });
    const got = await loadCard(client, "maya", "u-1");
    expect(got!.follow).toBeNull();
    expect(calls.some((c) => c.table === "follow_requests")).toBe(false);
  });

  it("fails loudly when the links are refused, rather than showing none", async () => {
    const { client } = fake({
      profiles: () => ({ data: base() }),
      profile_links: () => ({ error: { message: "denied" } }),
    });
    await expect(loadCard(client, "maya", null)).rejects.toThrow(/profile links: denied/);
  });
});

describe("loadEntryShow", () => {
  it("asks for the oldest live Show", async () => {
    const now = new Date("2026-12-22T10:00:00Z");
    const { client, calls } = fake({ shows: () => ({ data: [{ id: "s-1" }] }) });
    expect(await loadEntryShow(client as never, "u-1", false, now)).toBe("s-1");
    expect(calls[0].steps).toEqual([
      ["select", ["id"]],
      ["eq", ["user_id", "u-1"]],
      ["gt", ["expires_at", "2026-12-22T10:00:00.000Z"]],
      ["order", ["created_at", { ascending: true }]],
      ["limit", [1]],
    ]);
  });

  it("never looks for a locked account's Show", async () => {
    const { client, calls } = fake({ shows: () => ({ data: [{ id: "s-1" }] }) });
    expect(await loadEntryShow(client as never, "u-1", true)).toBeNull();
    expect(calls).toEqual([]);
  });

  it("is null with no live Show, and throws on a refused read", async () => {
    expect(await loadEntryShow(fake({ shows: () => ({ data: [] }) }).client as never, "u", false)).toBeNull();
    await expect(
      loadEntryShow(fake({ shows: () => ({ error: { message: "no" } }) }).client as never, "u", false),
    ).rejects.toThrow(/entry show/);
  });
});

describe("the turn", () => {
  it("counts a drag to the left up, clamped to one turn", () => {
    expect(dragTurn(-50, 100)).toBe(0.5);
    expect(dragTurn(50, 100)).toBe(-0.5);
    expect(dragTurn(-500, 100)).toBe(1);
    expect(dragTurn(500, 100)).toBe(-1);
  });

  it("completes far enough or fast enough, otherwise drops back", () => {
    expect(releaseTurn(COMMIT + 0.01, 5000)).toBe(1);
    expect(releaseTurn(-(COMMIT + 0.01), 5000)).toBe(-1);
    expect(releaseTurn(0.2, 5000)).toBe(0);
    // 0.2 of a card in 100ms is 2 card-widths a second: a flick.
    expect(releaseTurn(0.2, 100)).toBe(1);
    expect(releaseTurn(0, 1)).toBe(0);
  });

  it("lands negative half-turns on the same face", () => {
    expect(facing(0)).toBe("front");
    expect(facing(1)).toBe("back");
    expect(facing(-1)).toBe("back");
    expect(facing(-2)).toBe("front");
  });
});

describe("the screen, read as source", () => {
  const screen = code("apps/mobile/app/card/[username].tsx");
  const faces = code("apps/mobile/src/profile/CardFaces.tsx");

  it("puts the profile address in the code and shares the card's", () => {
    expect(screen).toMatch(/<IdFace[^>]*url=\{profileUrl\(card\.username\)\}/);
    expect(screen).toMatch(/Share\.share\(\{ title: `\$\{card\.name\} on Hypefy`, message: cardUrl\(card\.username\) \}\)/);
  });

  it("draws the code with core's SVG drawing", () => {
    expect(faces).toMatch(/hypefyQrSvg\(url, /);
    expect(faces).toMatch(/<SvgXml xml=\{qr\}/);
  });

  it("has no Save ID button: the phone has no canvas to draw one", () => {
    expect(faces).not.toMatch(/Save ID/);
  });

  it("opens the card from your Profile tab, and from a photo with no live Show", () => {
    const tab = code("apps/mobile/app/(tabs)/profile.tsx");
    expect(tab).toMatch(/router\.push\(\{ pathname: "\/card\/\[username\]", params: \{ username \} \}\)/);
    const profile = code("apps/mobile/app/u/[username].tsx");
    expect(profile).toMatch(
      /onPress=\{\(\) => \{\s*if \(entryShow\) router\.push\(\{ pathname: "\/shows\/\[showId\]", params: \{ showId: entryShow \} \}\);\s*else if \(p\.username\) router\.push\(\{ pathname: "\/card\/\[username\]"/,
    );
    expect(profile).toMatch(/onLongPress=\{\(\) => \{\s*if \(p\.username\) router\.push\(\{ pathname: "\/card\/\[username\]"/);
  });
});

/* ── Editing the card ─────────────────────────────────────────────────── */

describe("normaliseLink stores what the web's URL would", () => {
  const typed = [
    "example.com",
    "Example.COM/Shop",
    "https://a.b?x=1",
    "http://a.b:80/x",
    "https://a.b:443/x",
    "https://a.b:8443/",
    "www.instagram.com/maya_",
    "a.b#frag",
    "HTTPS://X.Y/Path",
    "  linktr.ee/maya  ",
  ];
  for (const t of typed) {
    it(t.trim(), () => {
      const raw = t.trim();
      const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      expect(normaliseLink(t)).toBe(new URL(candidate).toString());
    });
  }

  it("refuses what is not a web address", () => {
    for (const bad of ["", "   ", "not a url", "https://", "javascript:alert(1)", "ftp://a.b"]) {
      expect(normaliseLink(bad), bad).toBeNull();
    }
  });
});

describe("linkProblem: the web's words before an insert", () => {
  it("asks for a label first, then a real address", () => {
    expect(linkProblem("  ", "a.b")).toEqual({ error: "Give the button a label." });
    // Both wrong: the label is asked for first, as the web asks.
    expect(linkProblem("", "not a url")).toEqual({ error: "Give the button a label." });
    expect(linkProblem("Shop", "not a url")).toEqual({ error: "That does not look like a web address." });
    expect(linkProblem(" Shop ", "a.b/x")).toEqual({ label: "Shop", url: "https://a.b/x" });
  });
});

function linkFake(answer: { data?: unknown; error?: unknown }) {
  const seen: unknown[][] = [];
  const client = {
    from(table: string) {
      seen.push(["from", table]);
      return {
        insert(values: Record<string, unknown>) {
          seen.push(["insert", values]);
          return {
            select(cols: string) {
              seen.push(["select", cols]);
              return { single: () => Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }) };
            },
          };
        },
        delete() {
          seen.push(["delete"]);
          return {
            eq(col: string, v: string) {
              seen.push(["eq", col, v]);
              return Promise.resolve({ data: null, error: answer.error ?? null });
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as LinkClient, seen };
}

describe("adding and removing links", () => {
  it("inserts at the end, as its owner, and hands back the row", async () => {
    const row = { id: "l9", label: "Shop", url: "https://a.b/", position: 2 };
    const { client, seen } = linkFake({ data: row });
    expect(await addCardLink(client, "u-1", { label: "Shop", url: "https://a.b/" }, 2)).toEqual({ ok: true, link: row });
    expect(seen).toEqual([
      ["from", "profile_links"],
      ["insert", { user_id: "u-1", label: "Shop", url: "https://a.b/", position: 2 }],
      ["select", "id, label, url, position"],
    ]);
  });

  it("says the cap when the database refuses for it, and a plain failure otherwise", async () => {
    const capped = await addCardLink(linkFake({ error: { message: "at most 8 links" } }).client, "u", { label: "a", url: "b" }, 8);
    expect(capped).toEqual({ ok: false, error: "A card holds up to 8 links." });
    const other = await addCardLink(linkFake({ error: { message: "boom" } }).client, "u", { label: "a", url: "b" }, 0);
    expect(other).toEqual({ ok: false, error: "Could not save that link." });
  });

  it("deletes by id, and reports a refusal", async () => {
    const ok = linkFake({});
    expect(await removeCardLink(ok.client, "l1")).toBe(true);
    expect(ok.seen).toEqual([["from", "profile_links"], ["delete"], ["eq", "id", "l1"]]);
    expect(await removeCardLink(linkFake({ error: { message: "no" } }).client, "l1")).toBe(false);
  });

  it("opens the editor only on your own card, from Edit profile's Profile card row", () => {
    const screen = code("apps/mobile/app/card/[username].tsx");
    expect(screen).toMatch(/useState<"card" \| "edit">\(edit === "1" \? "edit" : "card"\)/);
    expect(screen).toMatch(/pane === "edit" && card\.isOwn \?/);
    const settings = code("apps/mobile/app/settings/profile.tsx");
    expect(settings).toMatch(/pathname: "\/card\/\[username\]", params: \{ username: original, edit: "1" \}/);
  });

  it("holds a removal for Undo before deleting", () => {
    const editor = code("apps/mobile/src/profile/CardEditor.tsx");
    const body = editor.slice(editor.indexOf("function remove("), editor.indexOf("const canAdd"));
    expect(body).toMatch(/onChange\(links\.filter\(\(l\) => l\.id !== id\)\);\s*const held = undoable\(async \(\) => \{[\s\S]*removeCardLink\(client, id\)/);
  });
});
