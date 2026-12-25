import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  SEEN_FILE,
  loadSpotlight,
  loadUpdates,
  markSeen,
  parseSeen,
  reactToPage,
  readSeen,
  replyToPage,
  togglePageHype,
  type SeenFs,
} from "../apps/mobile/src/spotlight/load";
import { NOTE_MAX, clearNote, noteValue, saveNote, typedNote } from "../apps/mobile/src/spotlight/note";
import { DECK, cardHeight, pose } from "../apps/mobile/src/spotlight/deck-pose";
import { OPEN_FILE, readOpen, writeOpen } from "../apps/mobile/src/spotlight/strip";

/**
 * Spotlight on the phone (24 Dec 2026): the pages of the people you talk
 * to, 24 hours each, read as a deck; the UpDates row across Messages; and
 * your own UpDate. Live has 9 pages and 72 page replies in DMs; the phone
 * had no way to read or write one.
 */

/** Comments out, so an assertion cannot be met by one. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

type Reply = { data?: unknown; error?: unknown };

/** A client whose tables answer by name and whose calls are recorded. */
function fakeDb(tables: Record<string, Reply | ((filters: [string, string][]) => Reply)>, rpcs: Record<string, Reply> = {}) {
  const reads: { table: string; columns: string; filters: [string, string][] }[] = [];
  const calls: [string, Record<string, unknown> | undefined][] = [];
  function chain(table: string) {
    const read = { table, columns: "", filters: [] as [string, string][] };
    reads.push(read);
    const answer = () => {
      const t = tables[table] ?? {};
      const r = typeof t === "function" ? t(read.filters) : t;
      return { data: r.data ?? null, error: r.error ?? null };
    };
    const c = {
      select(columns: string) {
        read.columns = columns;
        return c;
      },
      eq(column: string, value: string) {
        read.filters.push([column, value]);
        return c;
      },
      maybeSingle: async () => answer(),
      then(resolve: (v: { data: unknown; error: unknown }) => unknown) {
        return Promise.resolve(answer()).then(resolve);
      },
    };
    return c;
  }
  return {
    reads,
    calls,
    client: {
      from: (t: string) => chain(t),
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push([fn, args]);
        const r = rpcs[fn] ?? {};
        return { data: r.data ?? null, error: r.error ?? null };
      },
    },
  };
}

const row = (user_id: string, created_at: string, extra: Record<string, unknown> = {}) => ({
  user_id,
  text: `page of ${user_id}`,
  audience: "mutual",
  created_at,
  is_self: false,
  display_name: user_id.toUpperCase(),
  username: user_id,
  avatar_hue: 100,
  avatar_url: null,
  track: null,
  ...extra,
});

describe("loadSpotlight reads what the web's Spotlight page reads", () => {
  const notes = [row("me", "2026-12-24T09:00:00Z", { is_self: true }), row("riya", "2026-12-24T08:00:00Z"), row("dev", "2026-12-24T07:00:00Z")];

  it("counts your reaction and hype only when they were left on the page that person has up now", async () => {
    const f = fakeDb(
      {
        profiles: { data: { display_name: "Me", username: "me", avatar_hue: 40, avatar_url: null } },
        note_reactions: (filters) =>
          filters.some(([c]) => c === "reactor_id")
            ? {
                data: [
                  { note_owner_id: "riya", emoji: "🔥", note_created_at: "2026-12-24T08:00:00Z" },
                  { note_owner_id: "dev", emoji: "😂", note_created_at: "2026-12-23T07:00:00Z" },
                ],
              }
            : { data: [] },
        note_hypes: (filters) =>
          filters.some(([c]) => c === "hyper_id")
            ? {
                data: [
                  { note_owner_id: "dev", note_created_at: "2026-12-24T07:00:00Z" },
                  { note_owner_id: "riya", note_created_at: "2026-12-22T08:00:00Z" },
                ],
              }
            : { data: [] },
      },
      { get_notes: { data: notes } },
    );
    const got = await loadSpotlight(f.client as never, "me");
    expect(got.myReactions).toEqual({ riya: "🔥" });
    expect(got.myHypes).toEqual(["dev"]);
    expect(got.me).toEqual({ name: "Me", hue: 40, avatarUrl: null });
    expect(got.entries.map((e) => e.userId)).toEqual(["me", "riya", "dev"]);
  });

  it("reads reactions and hypes on your page only for the page you have up, matched by when it was written", async () => {
    const f = fakeDb(
      {
        note_reactions: (filters) =>
          filters.some(([c]) => c === "note_owner_id")
            ? { data: [{ emoji: "❤️", created_at: "2026-12-24T09:30:00Z", reactor_id: "riya", reactor: { display_name: "Riya", username: "riya", avatar_hue: 1, avatar_url: null } }] }
            : { data: [] },
        note_hypes: { data: [] },
      },
      { get_notes: { data: notes } },
    );
    const got = await loadSpotlight(f.client as never, "me");
    const onMine = f.reads.filter((r) => r.filters.some(([c]) => c === "note_owner_id"));
    expect(onMine.map((r) => r.table).sort()).toEqual(["note_hypes", "note_reactions"]);
    for (const r of onMine) {
      expect(r.filters).toContainEqual(["note_owner_id", "me"]);
      expect(r.filters).toContainEqual(["note_created_at", "2026-12-24T09:00:00Z"]);
    }
    expect(got.onMine.length).toBe(1);
  });

  it("does not ask for reactions on your page when you have none up", async () => {
    const f = fakeDb({}, { get_notes: { data: [row("riya", "2026-12-24T08:00:00Z")] } });
    const got = await loadSpotlight(f.client as never, "me");
    expect(f.reads.some((r) => r.filters.some(([c]) => c === "note_owner_id"))).toBe(false);
    expect(got.onMine).toEqual([]);
  });

  it("says it couldn't load when get_notes is refused, rather than showing nobody wrote", async () => {
    const f = fakeDb({}, { get_notes: { error: { message: "permission denied" } } });
    await expect(loadSpotlight(f.client as never, "me")).rejects.toThrow("Couldn't load pages");
    await expect(loadUpdates(f.client as never, "me")).rejects.toThrow("Couldn't load pages");
  });

  it("loads the Messages row: the pages and you", async () => {
    const f = fakeDb({ profiles: { data: { display_name: null, username: "nai", avatar_hue: null, avatar_url: "a.jpg" } } }, { get_notes: { data: notes } });
    const got = await loadUpdates(f.client as never, "me");
    expect(got.entries.length).toBe(3);
    expect(got.me).toEqual({ name: "nai", hue: 280, avatarUrl: "a.jpg" });
    expect(f.reads.find((r) => r.table === "profiles")?.filters).toEqual([["id", "me"]]);
  });
});

describe("answering a page", () => {
  it("keeps an emoji on the page, then sends it to your DMs, in that order", async () => {
    const f = fakeDb({});
    expect(await reactToPage(f.client as never, "riya", "🔥")).toEqual({ ok: true });
    expect(f.calls).toEqual([
      ["react_to_note", { p_owner: "riya", p_emoji: "🔥" }],
      ["send_page_reply", { p_owner: "riya", p_body: "🔥" }],
    ]);
  });

  it("stops at a refused reaction and says why in the web's words", async () => {
    const f = fakeDb({}, { react_to_note: { error: { message: "No active note" } } });
    expect(await reactToPage(f.client as never, "riya", "🔥")).toEqual({ ok: false, problem: "This page has ended." });
    expect(f.calls.map((c) => c[0])).toEqual(["react_to_note"]);
  });

  it("says when the DM half is refused", async () => {
    const f = fakeDb({}, { send_page_reply: { error: { message: "dm_restricted" } } });
    expect(await reactToPage(f.client as never, "riya", "🔥")).toEqual({ ok: false, problem: "They only take DMs from people they follow." });
  });

  it("sends a reply trimmed, and sends nothing for an empty one", async () => {
    const f = fakeDb({});
    expect(await replyToPage(f.client as never, "riya", "  same!  ")).toEqual({ ok: true });
    expect(f.calls).toEqual([["send_page_reply", { p_owner: "riya", p_body: "same!" }]]);
    const g = fakeDb({});
    expect(await replyToPage(g.client as never, "riya", "   ")).toEqual({ ok: false, problem: "Type a reply first" });
    expect(g.calls).toEqual([]);
  });

  it("words a refused reply as the web does", async () => {
    const f = fakeDb({}, { send_page_reply: { error: { message: "user blocked you" } } });
    expect(await replyToPage(f.client as never, "riya", "hi")).toEqual({ ok: false, problem: "You can't reply to this account." });
  });

  it("lands a hype where the server says, not where the tap wanted", async () => {
    const f = fakeDb({}, { toggle_note_hype: { data: false } });
    expect(await togglePageHype(f.client as never, "riya", true)).toEqual({ ok: true, hyped: false });
    expect(f.calls).toEqual([["toggle_note_hype", { p_owner: "riya" }]]);
    const g = fakeDb({}, { toggle_note_hype: { error: { message: "x" } } });
    expect(await togglePageHype(g.client as never, "riya", true)).toEqual({ ok: false, problem: "Couldn't send. Try again." });
  });
});

describe("pages seen on this device", () => {
  function memoryFs(start: Record<string, string> = {}) {
    const files = { ...start };
    const fs: SeenFs = {
      read: async (n) => files[n] ?? null,
      write: async (n, t) => {
        files[n] = t;
      },
    };
    return { files, fs };
  }

  it("keeps only string times from the file, and nothing from a broken one", () => {
    expect(parseSeen('{"a":"2026-12-24","b":3}')).toEqual({ a: "2026-12-24" });
    expect(parseSeen("not json")).toEqual({});
    expect(parseSeen("[1]")).toEqual({});
    expect(parseSeen(null)).toEqual({});
  });

  it("marks the pages given and forgets anyone who no longer has one, as the web's markSeen does", async () => {
    const m = memoryFs({ [SEEN_FILE]: JSON.stringify({ gone: "2026-12-20T00:00:00Z" }) });
    await markSeen(m.fs, [{ userId: "riya", createdAt: "2026-12-24T08:00:00Z" }]);
    expect(JSON.parse(m.files[SEEN_FILE])).toEqual({ riya: "2026-12-24T08:00:00Z" });
    expect(await readSeen(m.fs)).toEqual({ riya: "2026-12-24T08:00:00Z" });
  });

  it("reads nothing seen when the file can't be read", async () => {
    const fs: SeenFs = {
      read: async () => {
        throw new Error("no");
      },
      write: async () => {},
    };
    expect(await readSeen(fs)).toEqual({});
  });

  it("keeps the UpDates row open unless it was shut on this device", async () => {
    const m = memoryFs();
    expect(await readOpen(m.fs)).toBe(true);
    await writeOpen(m.fs, false);
    expect(m.files[OPEN_FILE]).toBe("0");
    expect(await readOpen(m.fs)).toBe(false);
    await writeOpen(m.fs, true);
    expect(await readOpen(m.fs)).toBe(true);
  });
});

describe("your UpDate", () => {
  it("stores the emoji at the front, at most 60 characters", () => {
    expect(noteValue({ emoji: "🔥", text: " on one " })).toBe("🔥 on one");
    expect(noteValue({ emoji: "", text: "x".repeat(80) }).length).toBe(NOTE_MAX);
  });

  it("types one line, at most 57, leaving room for the emoji", () => {
    expect(typedNote("a\nb")).toBe("ab");
    expect(typedNote("y".repeat(70)).length).toBe(57);
  });

  it("shares with set_note, the song only when there is one", async () => {
    const f = fakeDb({});
    const got = await saveNote(f.client as never, { emoji: "🎧", text: "locked in" }, "close", null);
    // An UpDate sends no colour or photo: set_note keeps the colour and
    // clears the photo (its body on live), so the screen is told the same.
    expect(got).toEqual({ ok: true, note: { text: "🎧 locked in", audience: "close", track: null, imageUrl: null } });
    expect(f.calls).toEqual([["set_note", { p_text: "🎧 locked in", p_audience: "close" }]]);
    const track = { id: "t1", title: "Song", artist: "A", previewUrl: "u", artworkUrl: null } as never;
    const g = fakeDb({});
    await saveNote(g.client as never, { emoji: "", text: "hi" }, "mutual", track);
    expect(g.calls[0][1]).toEqual({ p_text: "hi", p_audience: "mutual", p_track: track });
  });

  it("sends nothing when there is nothing written, and says a refusal", async () => {
    const f = fakeDb({});
    expect(await saveNote(f.client as never, { emoji: "", text: "   " }, "mutual", null)).toEqual({ ok: false, problem: "Write something first" });
    expect(f.calls).toEqual([]);
    const g = fakeDb({}, { set_note: { error: { message: "x" } } });
    expect(await saveNote(g.client as never, { emoji: "", text: "hi" }, "mutual", null)).toEqual({ ok: false, problem: "Couldn't share your UpDate. Try again." });
  });

  it("takes it down with clear_note and says a refusal", async () => {
    const f = fakeDb({});
    expect(await clearNote(f.client as never)).toBeNull();
    expect(f.calls).toEqual([["clear_note", undefined]]);
    const g = fakeDb({}, { clear_note: { error: { message: "x" } } });
    expect(await clearNote(g.client as never)).toBe("Couldn't remove your UpDate. Try again.");
  });

  it("holds Remove for Undo's window before clear_note goes", () => {
    const hook = code("apps/mobile/src/spotlight/useMyUpdate.tsx");
    const remove = hook.slice(hook.indexOf("const remove = useCallback"));
    // clear_note is sent only inside the held commit, never straight away.
    expect(remove).toMatch(/undoable\(async \(\) => \{[\s\S]*?await clearNote\(/);
    expect(remove.slice(0, remove.indexOf("undoable("))).not.toContain("clearNote(");
    // Undo cancels it and puts the UpDate back.
    expect(remove).toMatch(/run: \(\) => \{\s*h\.cancel\(\);[\s\S]*?setJustSaved\(was\)/);
  });
});

describe("the deck", () => {
  it("uses the web's numbers", () => {
    const web = readFileSync("src/components/diary/DiaryStack.tsx", "utf8");
    expect(web).toContain(`const VISIBLE = ${DECK.visible};`);
    expect(web).toContain(`const THROW_PX = ${DECK.throwPx};`);
    expect(web).toContain(`const FULL_PX = ${DECK.fullPx};`);
    expect(web).toContain(`const THROW_MS = ${DECK.throwMs};`);
    expect(web).toContain(`const INSET = ${DECK.inset};`);
  });

  it("fans the cards behind like the web's pose", () => {
    expect(pose(0, 4)).toEqual({ x: 0, y: 0, scale: 1, rot: 1.2 });
    expect(pose(1, 4)).toEqual({ x: -6, y: 12, scale: 0.97, rot: -5 });
    expect(pose(2, -4)).toEqual({ x: 8, y: 22, scale: 0.94, rot: 5 });
  });

  it("sizes the card a tenth taller than wide, between 260 and the room", () => {
    expect(cardHeight(404, 1000)).toBe(330);
    expect(cardHeight(300, 1000)).toBe(260);
    expect(cardHeight(404, 300)).toBe(300);
  });

  it("plays the top page's song while it is on top, released when it moves on", () => {
    const deck = code("apps/mobile/src/spotlight/Deck.tsx");
    expect(deck).toMatch(/return preview\.claim\(topTrack, \{ loop: true, restart: true \}\);/);
    expect(deck).toMatch(/\}, \[topId, topTrack\]\);/);
  });

  it("throws a card past the line and springs it back short of it", () => {
    const deck = code("apps/mobile/src/spotlight/Deck.tsx");
    expect(deck).toMatch(/if \(Math\.abs\(g\.dx\) > DECK\.throwPx \|\| fast\) \{[\s\S]*?setDeck\(\(d\) => cycleDeck\(d, 1\)\)[\s\S]*?\} else \{\s*Animated\.spring\(dx, \{ toValue: 0/);
  });
});

describe("the screens", () => {
  it("opens Spotlight from a face in the UpDates row on that person's page", () => {
    const strip = code("apps/mobile/src/spotlight/PagesStrip.tsx");
    expect(strip).toContain('router.push({ pathname: "/messages/spotlight", params: { page: p.userId } })');
    const screen = code("apps/mobile/app/messages/spotlight.tsx");
    expect(screen).toMatch(/startFrom\(storyOrder\(data\?\.entries \?\? \[\], fresh\), startAt\)/);
  });

  it("marks pages seen only after reading what was new", () => {
    const screen = code("apps/mobile/app/messages/spotlight.tsx");
    const read = screen.indexOf("await readSeen(deviceFiles)");
    const fresh = screen.indexOf("setFresh(new Set(unseen(got.entries, seen)");
    const mark = screen.indexOf("markSeen(deviceFiles, got.entries)");
    expect(read).toBeGreaterThan(-1);
    expect(fresh).toBeGreaterThan(read);
    expect(mark).toBeGreaterThan(fresh);
  });

  it("puts the row and its chip in Messages, and the row never marks anything seen", () => {
    const inbox = code("apps/mobile/app/(tabs)/messages.tsx");
    expect(inbox).toContain("{level === \"normal\" && <PagesTrigger open={pagesOpen} pages={pages} me={me} onToggle={togglePages} />}");
    // Not on the locked lists, which are the same screen (24 Dec 2026).
    expect(inbox).toMatch(/\{level === "normal" && pagesOpen && <PagesStrip mine=\{update\.mine\} others=\{others\}/);
    expect(inbox).not.toContain("markSeen");
  });

  it("draws the full-screen button only where it opens the page", () => {
    const card = code("apps/mobile/src/spotlight/PageCard.tsx");
    expect(card).toMatch(/\{onOpen && \(\s*<Pressable[^>]*full-screen/);
    const screen = code("apps/mobile/app/messages/spotlight.tsx");
    // Every onOpen on the screen opens Stories; none is left empty.
    const opens = screen.match(/onOpen=\{[^\n]*/g) ?? [];
    expect(opens).toHaveLength(2);
    for (const o of opens) expect(o).toMatch(/setStoryAt\(/);
    // Not while its page is being reported: one Modal at a time.
    expect(screen).toMatch(/storyAt !== null && !reporting && others\.length > 0 && \(\s*<Stories/);
  });
});
