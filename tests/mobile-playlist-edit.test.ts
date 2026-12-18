import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  createPlaylist,
  deletePlaylist,
  draftName,
  fileInto,
  savePlaylist,
  setCover,
  split,
  takeOut,
  toggleIn,
  words,
  type EditDb,
} from "../apps/mobile/src/library/edit";
import type { SavedItem } from "@hypefy/core/saved";

/**
 * The phone's playlists, part two (18 Dec 2026): making, changing,
 * deleting and filling playlists. Every write is driven through a recording
 * client; the screens are read only for what cannot run here.
 */

type Answer = { data: unknown; error: { message?: string } | null };

function fake(answers: Record<string, Answer> = {}) {
  const log: string[] = [];
  const db: EditDb = {
    from(table) {
      const steps: string[] = [table];
      const done = () => {
        const line = steps.join(" | ");
        log.push(line);
        // A key with " | " in it answers only the call whose steps contain it.
        const exact = Object.keys(answers).find((k) => k.includes(" | ") && line.includes(k));
        return answers[exact ?? table] ?? { data: [{ id: "x" }], error: null };
      };
      const chain = {
        select(c: string) {
          steps.push(`select ${c}`);
          return chain;
        },
        insert(r: Record<string, unknown>) {
          steps.push(`insert ${JSON.stringify(r)}`);
          return chain;
        },
        update(r: Record<string, unknown>) {
          steps.push(`update ${JSON.stringify(r)}`);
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
        in(c: string, v: string[]) {
          steps.push(`in ${c} ${v.join(",")}`);
          return chain;
        },
        single() {
          steps.push("single");
          return Promise.resolve(done());
        },
        then(res: (v: Answer) => unknown, rej?: (e: unknown) => unknown) {
          return Promise.resolve(done()).then(res, rej);
        },
      };
      return chain as never;
    },
    rpc: async (fn, args) => {
      log.push(`rpc ${fn} ${JSON.stringify(args)}`);
      return answers[fn] ?? { data: null, error: null };
    },
  };
  return { db, log };
}

const bad = { data: null, error: { message: "denied" } };
const post = (id: string): SavedItem => ({ id, kind: "post", thumb: `${id}.jpg`, video: null, caption: null, savedAt: "", multi: false }) as SavedItem;
const shot = (id: string): SavedItem => ({ id, kind: "shot", thumb: null, video: "v.mp4", caption: null, savedAt: "", multi: false }) as SavedItem;

describe("making and changing a playlist", () => {
  it("makes one at the end of yours, after the highest position", async () => {
    const f = fake({ collections: { data: { id: "n1", name: "Fits", emoji: null, color: "plum", position: 5, cover_url: null }, error: null } });
    const made = await createPlaylist(f.db, "me", { name: "Fits", emoji: null, color: "plum" }, [{ position: 2 }, { position: 4 }]);
    expect(f.log).toEqual([
      'collections | insert {"user_id":"me","name":"Fits","emoji":null,"color":"plum","position":5} | select id, name, emoji, color, position, cover_url | single',
    ]);
    expect(made?.id).toBe("n1");
    expect(await createPlaylist(fake({ collections: bad }).db, "me", { name: "x", emoji: null, color: "plum" }, [])).toBeNull();
  });

  it("the editor only submits a name of 1-40 characters, tidied", () => {
    expect(draftName({ name: "  Road   trip ", emoji: null, color: "" })).toBe("Road trip");
    expect(draftName({ name: "   ", emoji: null, color: "" })).toBeNull();
    expect(draftName({ name: "x".repeat(41), emoji: null, color: "" })).toBeNull();
  });

  it("saves name, emoji and colour to that playlist only", async () => {
    const f = fake();
    expect(await savePlaylist(f.db, "f1", { name: "A", emoji: "🔥", color: "teal" })).toBeNull();
    expect(f.log).toEqual(['collections | update {"name":"A","emoji":"🔥","color":"teal"} | eq id f1']);
    expect(await savePlaylist(fake({ collections: bad }).db, "f1", { name: "A", emoji: null, color: "teal" })).toBe("Couldn't save that");
  });

  it("delete asks for the row back, so row security's silent refusal is not read as done", async () => {
    const f = fake();
    expect(await deletePlaylist(f.db, "f1")).toBeNull();
    expect(f.log).toEqual(["collections | delete | eq id f1 | select id"]);
    expect(await deletePlaylist(fake({ collections: { data: [], error: null } }).db, "f1")).toBe("Couldn't delete that playlist");
    expect(await deletePlaylist(fake({ collections: bad }).db, "f1")).toBe("Couldn't delete that playlist");
  });

  it("the cover is set or cleared on that playlist", async () => {
    const f = fake();
    await setCover(f.db, "f1", "a.jpg");
    await setCover(f.db, "f1", null);
    expect(f.log).toEqual(['collections | update {"cover_url":"a.jpg"} | eq id f1', 'collections | update {"cover_url":null} | eq id f1']);
    expect(await setCover(fake({ collections: bad }).db, "f1", null)).toBe("Couldn't change the cover");
  });
});

describe("filling a playlist", () => {
  it("splits posts and Shots", () => {
    expect(split([post("p1"), shot("s1"), post("p2")])).toEqual({ p_posts: ["p1", "p2"], p_shots: ["s1"] });
  });

  it("takes things out of that playlist by kind, and skips a kind with none", async () => {
    const f = fake();
    expect(await takeOut(f.db, "f1", [post("p1"), shot("s1")])).toBeNull();
    expect([...f.log].sort()).toEqual(["collection_items | delete | eq collection_id f1 | in post_id p1", "collection_items | delete | eq collection_id f1 | in shot_id s1"]);
    const g = fake();
    await takeOut(g.db, "f1", [post("p1")]);
    expect(g.log).toEqual(["collection_items | delete | eq collection_id f1 | in post_id p1"]);
    expect(await takeOut(fake({ collection_items: bad }).db, "f1", [post("p1")])).toBe("Couldn't take those out");
    // Only the Shot half refused: still a failure, and said.
    expect(await takeOut(fake({ "delete | eq collection_id f1 | in shot_id": bad }).db, "f1", [post("p1"), shot("s1")])).toBe("Couldn't take those out");
    // Only Shots: no posts call at all.
    const h = fake();
    await takeOut(h.db, "f1", [shot("s1")]);
    expect(h.log).toEqual(["collection_items | delete | eq collection_id f1 | in shot_id s1"]);
  });

  it("files into a playlist with file_items; moving names where from", async () => {
    const f = fake();
    expect(await fileInto(f.db, "t1", [post("p1"), shot("s1")])).toBeNull();
    expect(await fileInto(f.db, "t1", [post("p1")], "f1")).toBeNull();
    expect(f.log).toEqual([
      'rpc file_items {"p_folder":"t1","p_posts":["p1"],"p_shots":["s1"]}',
      'rpc file_items {"p_folder":"t1","p_posts":["p1"],"p_shots":[],"p_from":"f1"}',
    ]);
    expect(await fileInto(fake({ file_items: bad }).db, "t1", [post("p1")])).toBe("Couldn't add to that playlist");
    expect(await fileInto(fake({ file_items: bad }).db, "t1", [post("p1")], "f1")).toBe("Couldn't move those");
  });

  it("the Add picker puts one in or takes it out, by its kind's column", async () => {
    const f = fake();
    await toggleIn(f.db, "f1", post("p1"), false);
    await toggleIn(f.db, "f1", shot("s1"), true);
    expect(f.log).toEqual([
      'collection_items | insert {"collection_id":"f1","post_id":"p1"}',
      "collection_items | delete | eq collection_id f1 | eq shot_id s1",
    ]);
  });

  it("already there is what was wanted; any other refusal says so", async () => {
    const dup = { data: null, error: { message: 'duplicate key value violates unique constraint "x"' } };
    expect(await toggleIn(fake({ collection_items: dup }).db, "f1", post("p1"), false)).toBeNull();
    expect(await toggleIn(fake({ collection_items: bad }).db, "f1", post("p1"), false)).toBe("Couldn't add that");
    expect(await toggleIn(fake({ collection_items: bad }).db, "f1", post("p1"), true)).toBe("Couldn't take that out");
  });
});

describe("the web's words and the screens", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const phone = (f: string) => strip(readFileSync(`apps/mobile/${f}`, "utf8"));
  const web = (f: string) => readFileSync(f, "utf8");

  it("the toasts and the delete question are the web's", () => {
    const screen = web("src/components/saved/FolderScreen.tsx");
    expect(screen).toContain("title={`Delete ${folder.name}?`}");
    expect(words.deleteTitle("X")).toBe("Delete X?");
    expect(screen).toContain(`body="${words.deleteBody}"`);
    expect(screen).toContain('toast(list.length === 1 ? "Taken out" : `Took out ${list.length}`');
    expect([words.takenOut(1), words.takenOut(3)]).toEqual(["Taken out", "Took out 3"]);
    expect(screen).toContain('toast(cover ? "Cover set" : "Cover cleared")');
    const lib = web("src/components/saved/SavedScreen.tsx");
    expect(lib).toContain("toast(`Made ${made.name}`");
    expect(lib).toContain("toast(`Added to ${folder.name}`");
  });

  it("only the owner is offered Delete", () => {
    expect(phone("app/collections/[collectionId].tsx")).toMatch(/onDelete=\{owner \? confirmDelete : undefined\}/);
  });

  it("a made playlist files the selection when it was made for one", () => {
    expect(phone("app/library.tsx")).toMatch(/if \(makingForSelection\) \{\s*setMakingForSelection\(false\);\s*void fileSelection\(made\);/);
  });

  it("a take-out is held for Undo and still runs if you leave", () => {
    const src = phone("app/collections/[collectionId].tsx");
    expect(src).toMatch(/const held = undoable\(async \(\) => \{[\s\S]{0,120}await takeOut\(/);
    expect(src).toMatch(/useEffect\(\(\) => \(\) => pending\.current\?\.flush\(\), \[\]\);/);
  });
});
