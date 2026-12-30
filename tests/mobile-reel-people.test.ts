import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newerShots, olderShots } from "../apps/mobile/src/shots/reel";
import { loadShots, SHOT_COLUMNS, type Shot } from "../apps/mobile/src/shots/load";
import { loadPeek } from "../apps/mobile/src/feed/peek";

/**
 * The phone's half of tests/reel-people (30 Dec 2026): muted and blocked
 * people stay off the later pages, no Shot is skipped past the first, and
 * what an author hid stays hidden. The pages and reads are driven; only the
 * screen's own wiring is read as text.
 */
const at = (n: number) => new Date(Date.UTC(2026, 11, 1) - n * 3_600_000).toISOString();
const shot = (id: string, who: string, n: number, over: object = {}) =>
  ({ id, user_id: who, created_at: at(n), hype_count: 0, comment_count: 0, repost_count: 0, profiles: null, ...over }) as unknown as Shot;

/** The shots table, answering the steps the reel's pages take. */
function table(all: readonly Shot[]) {
  const q = (rows: readonly Shot[]): Record<string, unknown> => ({
    select: () => q(rows),
    is: () => q(rows),
    eq: () => q(rows),
    in: (_c: string, ids: string[]) => q(rows.filter((r) => ids.includes(r.id))),
    lt: (_c: string, v: string) => q(rows.filter((r) => r.created_at < v)),
    gt: (_c: string, v: string) => q(rows.filter((r) => r.created_at > v)),
    order: () => q([...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))),
    limit: (n: number) => q(rows.slice(0, n)),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
  });
  return { from: () => q(all) } as never;
}
const ids = (s: readonly Shot[]) => s.map((x) => x.id);

describe("the pages after the first", () => {
  it("an old Shot somebody rehyped does not decide where they start", async () => {
    const all = [shot("new", "a", 1), shot("mid", "b", 5), shot("old", "c", 500)];
    const held = [all[0], { ...all[2], _placed: true }];
    expect(ids((await olderShots(table(all), held)).shots)).toEqual(["mid"]);
  });

  it("leave out the people you muted, and read past a page that is all theirs", async () => {
    const theirs = Array.from({ length: 12 }, (_, i) => shot(`m${i}`, "muted", i + 2));
    const all = [shot("new", "a", 1), ...theirs, shot("kept", "b", 40)];
    const page = await olderShots(table(all), [all[0]], { leaveOut: (s) => s.user_id === "muted" });
    expect(ids(page.shots)).toEqual(["kept"]);
    expect(page.last).toBe(true);
  });

  it("go on from where the last one stopped, not from what is held", async () => {
    const all = [shot("new", "a", 1), shot("x", "b", 3), shot("y", "b", 9)];
    expect(ids((await olderShots(table(all), [all[0]], { from: at(3) })).shots)).toEqual(["y"]);
  });

  it("the check for new ones leaves them out too", async () => {
    const all = [shot("theirs", "muted", 0), shot("fresh", "b", 1), shot("held", "a", 2)];
    expect(ids(await newerShots(table(all), [all[2]], (s) => s.user_id === "muted"))).toEqual(["fresh"]);
  });
});

describe("a rehyped Shot from outside the newest eighty", () => {
  const client = (whole: Shot[], refuse = false) => {
    const near = table([shot("near", "a", 1)]) as unknown as { from: (t: string) => { select: () => object } };
    let reads = 0;
    return {
      from: (t: string) => {
        if (t !== "shots") return (table([]) as unknown as { from: (t: string) => unknown }).from(t);
        reads += 1;
        if (reads === 1) return near.from(t);
        if (!refuse) return (table(whole) as unknown as { from: (t: string) => unknown }).from(t);
        const no: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "down" } }).then(ok) };
        for (const op of ["select", "in", "is"]) no[op] = () => no;
        return no;
      },
      rpc: async (fn: string) => ({
        data: fn === "followed_shot_rehypes" ? [{ rehyped_at: at(1), rehyper_id: "r", shot: { id: "far", user_id: "b", created_at: at(900) } }] : null,
        error: null,
      }),
    } as never;
  };

  it("comes with its song and its author's settings, marked as placed", async () => {
    const out = await loadShots(client([shot("far", "b", 900, { track: { id: "t" }, hide_hype_count: true })]), "me");
    expect(out.find((s) => s.id === "far")).toMatchObject({ track: { id: "t" }, hide_hype_count: true, _placed: true, _rehypedById: "r" });
    expect(out.find((s) => s.id === "near")?._placed).toBeUndefined();
  });

  it("and is still shown when that read is refused", async () => {
    expect(ids(await loadShots(client([], true), "me")).sort()).toEqual(["far", "near"]);
  });
});

describe("what the author chose to hide", () => {
  const read = (row: object) =>
    loadPeek(
      { from: (t: string) => {
        const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: t === "shots" ? [row] : [], error: null }).then(ok) };
        for (const op of ["select", "eq", "in"]) q[op] = () => q;
        return q;
      } } as never,
      { kind: "shot", id: "s1" },
      "me",
    );
  it("is asked for with every Shot", () => {
    for (const c of ["hide_hype_count", "hide_share_count", "allow_rehype"]) expect(SHOT_COLUMNS).toContain(c);
  });
  it("stays hidden in the peek, except from the author", async () => {
    const row = { hype_count: 7, comment_count: 0, repost_count: 0, hide_hype_count: true, allow_rehype: false };
    expect((await read({ ...row, user_id: "tara" })).shows).toMatchObject({ hypes: false, rehype: false });
    expect((await read({ ...row, user_id: "me" })).shows).toMatchObject({ hypes: true, rehype: false });
  });
});

describe("the screen", () => {
  const code = (p: string) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/^import[^;]*;$/gm, "");
  const TAB = code("apps/mobile/app/(tabs)/shots.tsx");

  it("both kinds of page are told who to leave out", () => {
    const older = TAB.slice(TAB.indexOf("await olderShots("), TAB.indexOf("withMarks(page.shots)"));
    expect(older).toMatch(/from: pageFrom\.current,\s*leaveOut: \(s\) => isQuieted\(s, "shot", out\) \|\| goneAuthors\.has\(s\.user_id\)/);
    expect(TAB).toMatch(/newerShots\(supabase as never, shots, \(s\) => isQuieted\(s, "shot", out\) \|\| goneAuthors\.has\(s\.user_id\)\)/);
  });
  it("a mute can be undone, and Undo lands on the Shot it was pressed on", () => {
    const body = TAB.slice(TAB.indexOf("const mutedAuthor ="), TAB.indexOf("const checkForNew"));
    expect(body).toMatch(/unmuteUser\(supabase as never, viewerId, shot\.user_id\)/);
    expect(body).toMatch(/goTo\.current = shot\.id;\s*setGoneAuthors/);
  });
  it("a link to a blocked person's Shot does not open it", () => {
    expect(TAB).toMatch(/found && blocked && !blocked\.has\(found\.user_id\) \? await loadShotViewer/);
  });
  it("the rail keeps to the author's settings", () => {
    expect(TAB).toMatch(/count=\{shows\.hypes \? hype\.state\.count : undefined\}/);
    expect(TAB).toMatch(/\{shows\.rehype && \(\s*<RailButton/);
    expect(TAB).toMatch(/total=\{shows\.hypes \? hype\.state\.count : null\}/);
  });
  it("a failed load never shows the machine's own words", () => {
    expect(TAB).toMatch(/message: pageReason\(e\)/);
    expect(TAB).not.toMatch(/message: e instanceof Error \? e\.message : "Could/);
  });
});
