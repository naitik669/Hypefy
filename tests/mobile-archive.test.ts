import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { EMPTY, NOTE, loadMyArchive, putBack, putBackLabel, type ArchiveDb } from "../apps/mobile/src/profile/archive";
import type { ArchivedItem } from "@hypefy/core/post-controls";

/** The phone's Archive (18 Dec 2026), the web's /settings/archive. */

function fake(answers: Record<string, { data: unknown; error: unknown }>) {
  const log: string[] = [];
  const db: ArchiveDb = {
    rpc: async (fn, args) => {
      log.push(args ? `${fn} ${JSON.stringify(args)}` : fn);
      return answers[fn] ?? { data: null, error: null };
    },
  };
  return { db, log };
}

const shot: ArchivedItem = { kind: "shot", id: "s1", caption: null, thumb: null, media_url: "m", archived_at: "" };
const post: ArchivedItem = { ...shot, kind: "post", id: "p1" };

describe("reading the archive", () => {
  it("asks my_archive and keeps only well-formed rows", async () => {
    const { db, log } = fake({
      my_archive: { data: [{ kind: "post", id: "p1" }, { kind: "video", id: "x" }, { kind: "shot" }], error: null },
    });
    expect((await loadMyArchive(db)).map((i) => i.id)).toEqual(["p1"]);
    expect(log).toEqual(["my_archive"]);
  });

  it("a refused read throws — never 'Nothing archived' over a failure", async () => {
    await expect(loadMyArchive(fake({ my_archive: { data: null, error: { message: "x" } } }).db)).rejects.toThrow();
  });
});

describe("putting one back", () => {
  it("set_archived false for that kind and id, and says which came back", async () => {
    const { db, log } = fake({});
    expect(await putBack(db, shot)).toEqual({ ok: true, notice: "Shot is back" });
    expect(await putBack(db, post)).toEqual({ ok: true, notice: "Post is back" });
    expect(log).toEqual([
      'set_archived {"p_kind":"shot","p_id":"s1","p_archived":false}',
      'set_archived {"p_kind":"post","p_id":"p1","p_archived":false}',
    ]);
  });

  it("a refusal keeps the tile and gives core's words", async () => {
    const { db } = fake({ set_archived: { data: null, error: { message: "x" } } });
    expect(await putBack(db, post)).toEqual({ ok: false, notice: "Couldn't put that back. Try again." });
  });

  it("labels say which", () => {
    expect(putBackLabel(shot)).toBe("Put this Shot back");
    expect(putBackLabel(post)).toBe("Put this post back");
  });
});

describe("the web's words", () => {
  it("the note and the empty state", () => {
    expect(readFileSync("src/app/(app)/settings/archive/page.tsx", "utf8").replace(/\s+/g, " ")).toContain(NOTE);
    const list = readFileSync("src/components/profile/ArchiveList.tsx", "utf8");
    expect(list).toContain(`title="${EMPTY.title}"`);
    expect(list).toContain(`text="${EMPTY.text}"`);
  });

  it("the screen drops a tile only after the server agreed", () => {
    const src = readFileSync("apps/mobile/app/settings/archive.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const body = src.slice(src.indexOf("const restore = async"), src.indexOf("return (\n    <View"));
    expect(body).toMatch(/if \(got\.ok\) \{\s*setState\(/);
    expect(body.match(/filter\(/g)).toHaveLength(1);
  });
});
