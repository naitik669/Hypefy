import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { everythingCovers, loadShelf, reloadFolders, shareFoot, SOUNDS_EMPTY, SOUNDS_LIMIT, type ShelfDb } from "../apps/mobile/src/library/shelf";
import { ITEMS_LIMIT, PLAYLIST_EMPTY, countLine, loadPlaylist, type PlaylistDb } from "../apps/mobile/src/library/playlist";
import type { SavedItem } from "@hypefy/core/saved";

/**
 * The phone's playlists, part one (18 Dec 2026): the Library's shelf,
 * invitations and Sounds tab, and a playlist's own page. The loaders are
 * driven through a recording client; the screens are read only for what
 * cannot run here.
 */

type Answer = { data: unknown; error: unknown };

function fake(answers: Record<string, Answer> = {}) {
  const log: string[] = [];
  const chainFor = (table: string) => {
    const steps: string[] = [table];
    const answer = () => {
      log.push(steps.join(" | "));
      return answers[table] ?? { data: [], error: null };
    };
    const chain = {
      select(c: string) {
        steps.push(`select ${c}`);
        return chain;
      },
      delete() {
        steps.push("delete");
        return chain;
      },
      eq(c: string, v: unknown) {
        steps.push(`eq ${c} ${v}`);
        return chain;
      },
      order(c: string, o: { ascending: boolean }) {
        steps.push(`order ${c} ${o.ascending}`);
        return chain;
      },
      limit(n: number) {
        steps.push(`limit ${n}`);
        return chain;
      },
      maybeSingle() {
        steps.push("maybeSingle");
        return Promise.resolve(answer());
      },
      then(res: (v: Answer) => unknown, rej?: (e: unknown) => unknown) {
        return Promise.resolve(answer()).then(res, rej);
      },
    };
    return chain;
  };
  const db = {
    from: (t: string) => chainFor(t) as never,
    rpc: async (fn: string, args?: Record<string, unknown>) => {
      log.push(args ? `rpc ${fn} ${JSON.stringify(args)}` : `rpc ${fn}`);
      return answers[fn] ?? { data: [], error: null };
    },
  };
  return { db: db as ShelfDb & PlaylistDb, log };
}

const ok = (data: unknown) => ({ data, error: null });
const bad = { data: null, error: { message: "denied" } };

const folderRow = {
  id: "f1",
  name: "Fits",
  emoji: "👟",
  color: "cobalt",
  position: 0,
  cover_url: null,
  item_count: 3,
  covers: [{ kind: "post", thumb: "a.jpg", video: null }],
  is_owner: true,
  member_count: 0,
  owner_username: null,
};
const track = { id: "itunes:1", title: "Song", artist: "Band", artwork: "art.jpg", preview: "p.mp3" };

describe("the Library's shelf", () => {
  it("reads the web page's three things, the viewer's sounds only, newest first", async () => {
    const f = fake({
      get_folders: ok([folderRow]),
      saved_sounds: ok([{ track }, { track: "not a track" }]),
      my_playlist_invites: ok([{ collection_id: "p9", name: "Road trip", emoji: null, item_count: 2, owner_name: "Maya", owner_username: "maya", owner_hue: 30, owner_avatar: null }]),
    });
    const got = await loadShelf(f.db, "me");
    // Asked together, so the log's order is the fake's, not the loader's.
    expect([...f.log].sort()).toEqual([
      "rpc get_folders",
      `saved_sounds | select track | eq user_id me | order created_at false | limit ${SOUNDS_LIMIT}`,
      "rpc my_playlist_invites",
    ].sort());
    expect(SOUNDS_LIMIT).toBe(200);
    expect(got.folders.map((x) => [x.id, x.name, x.itemCount, x.color])).toEqual([["f1", "Fits", 3, "cobalt"]]);
    expect(got.sounds.map((t) => t.id)).toEqual(["itunes:1"]);
    expect(got.invites.map((i) => [i.playlistId, i.name, i.owner.username])).toEqual([["p9", "Road trip", "maya"]]);
  });

  it("a refusal of any of the three throws rather than drawing an empty shelf", async () => {
    for (const k of ["get_folders", "saved_sounds", "my_playlist_invites"]) {
      await expect(loadShelf(fake({ [k]: bad }).db, "me"), k).rejects.toThrow();
    }
  });

  it("reloading after a join reads get_folders again, and answers null on a refusal", async () => {
    expect((await reloadFolders(fake({ get_folders: ok([folderRow]) }).db))?.map((x) => x.id)).toEqual(["f1"]);
    expect(await reloadFolders(fake({ get_folders: bad }).db)).toBeNull();
  });

  it("Everything's mosaic: the newest four you can see, else what is on screen", () => {
    const item = (id: string): SavedItem => ({ id, kind: "post", thumb: `${id}.jpg`, video: null, caption: null, savedAt: "", multi: false } as SavedItem);
    const newest = ["a", "b", "c", "d", "e"].map(item);
    expect(everythingCovers(newest, [], new Set()).map((c) => c.thumb)).toEqual(["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
    expect(everythingCovers(newest, [], new Set(["post:a"])).map((c) => c.thumb)).toEqual(["b.jpg", "c.jpg", "d.jpg", "e.jpg"]);
    expect(everythingCovers([], [item("z")], new Set()).map((c) => c.thumb)).toEqual(["z.jpg"]);
  });

  it("the share line under a tile: nothing for your own unshared one", () => {
    expect(shareFoot({ isOwner: true, memberCount: 0, ownerUsername: null })).toBeNull();
    expect(shareFoot({ isOwner: true, memberCount: 2, ownerUsername: null })).toBe("3");
    expect(shareFoot({ isOwner: false, memberCount: 0, ownerUsername: "maya" })).toBe("@maya");
    expect(shareFoot({ isOwner: false, memberCount: 1, ownerUsername: null })).toBe("Shared");
  });
});

describe("a playlist's page", () => {
  const row = { id: "f1", user_id: "owner1", name: "Fits", emoji: null, color: "plum", position: 0, cover_url: null };
  const itemRow = { created_at: "2026-12-01", posts: { id: "p1", image_url: "x.jpg", image_urls: null, caption: "hi" }, shots: null };

  it("reads the playlist, what is in it and your role, as the web page does", async () => {
    const f = fake({ collections: ok(row), collection_items: ok([itemRow]), collection_role: ok("owner") });
    const got = await loadPlaylist(f.db, "f1");
    expect([...f.log].sort()).toEqual([
      "collections | select id, user_id, name, emoji, color, position, cover_url | eq id f1 | maybeSingle",
      `collection_items | select created_at, posts(id, image_url, image_urls, caption), shots(id, media_url, poster_url, caption) | eq collection_id f1 | order created_at false | limit ${ITEMS_LIMIT}`,
      'rpc collection_role {"p_collection":"f1"}',
    ].sort());
    expect(ITEMS_LIMIT).toBe(500);
    if (got.kind !== "ready") throw new Error(got.kind);
    expect(got.role).toBe("owner");
    expect(got.items.map((i) => i.id)).toEqual(["p1"]);
    expect(got.folder.isOwner).toBe(true);
    expect(got.folder.itemCount).toBe(1);
  });

  it("someone who joined sees whose it is", async () => {
    const f = fake({ collections: ok(row), collection_items: ok([]), collection_role: ok("editor"), profiles: ok({ username: "maya" }) });
    const got = await loadPlaylist(f.db, "f1");
    expect(f.log).toContain("profiles | select username | eq id owner1 | maybeSingle");
    if (got.kind !== "ready") throw new Error(got.kind);
    expect(got.folder.isOwner).toBe(false);
    expect(got.folder.ownerUsername).toBe("maya");
  });

  it("the owner's own page does not look itself up", async () => {
    const f = fake({ collections: ok(row), collection_items: ok([]), collection_role: ok("owner") });
    await loadPlaylist(f.db, "f1");
    expect(f.log.some((l) => l.startsWith("profiles"))).toBe(false);
  });

  it("gone when the row is missing; not yours when invited but not joined", async () => {
    expect((await loadPlaylist(fake({ collections: ok(null), collection_role: ok("owner") }).db, "f1")).kind).toBe("gone");
    expect((await loadPlaylist(fake({ collections: ok(row), collection_role: ok("invited") }).db, "f1")).kind).toBe("not-member");
    expect((await loadPlaylist(fake({ collections: ok(row), collection_role: ok(null) }).db, "f1")).kind).toBe("not-member");
  });

  it("a refused read throws rather than drawing an empty playlist", async () => {
    for (const k of ["collections", "collection_items", "collection_role"]) {
      await expect(loadPlaylist(fake({ collections: ok(row), collection_role: ok("owner"), [k]: bad }).db, "f1"), k).rejects.toThrow();
    }
  });

  it("the count line", () => {
    expect(countLine(1, true, null)).toBe("1 item");
    expect(countLine(3, true, "maya")).toBe("3 items");
    expect(countLine(0, false, "maya")).toBe("0 items · by @maya");
  });
});

describe("the web's words and the screens", () => {
  const web = (f: string) => readFileSync(f, "utf8");
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const phone = (f: string) => strip(readFileSync(`apps/mobile/${f}`, "utf8"));

  it("empty states match the web's", () => {
    const sounds = web("src/components/saved/LibrarySounds.tsx");
    expect(sounds).toContain(`title="${SOUNDS_EMPTY.title}"`);
    expect(sounds).toContain(`text="${SOUNDS_EMPTY.text}"`);
    const screen = web("src/components/saved/FolderScreen.tsx");
    expect(screen).toContain(`title="${PLAYLIST_EMPTY.title}"`);
    expect(screen).toContain(`text="${PLAYLIST_EMPTY.text}"`);
  });

  it("the Library draws invites, the shelf and a Sounds tab, and pages only saved things", () => {
    const lib = phone("app/library.tsx");
    expect(lib).toMatch(/<PlaylistInvites\s/);
    expect(lib).toMatch(/<Shelf\s/);
    expect(lib).toMatch(/\["sounds", "Sounds"\]/);
    expect(lib).toMatch(/tab === "sounds" \? \(\s*<LibrarySounds /);
    expect(lib).toMatch(/if \(!done && tab !== "sounds"\) void loadMore\(\);/);
  });

  it("a shelf tile opens the playlist's own page, at the web's address", () => {
    expect(phone("src/library/Shelf.tsx")).toMatch(/pathname: "\/collections\/\[collectionId\]"/);
    expect(readFileSync("apps/mobile/app/collections/[collectionId].tsx", "utf8").length).toBeGreaterThan(0);
  });

  it("invited but not joined goes back to the Library, as on the web", () => {
    expect(phone("app/collections/[collectionId].tsx")).toMatch(/if \(p\.kind === "not-member"\) router\.replace\("\/library"\);/);
  });
});
