import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAKE_LIMIT,
  MAKE_SHOT_COLUMNS,
  MAKE_SHOW_COLUMNS,
  MAKE_WORDS,
  NAME_MAX,
  createBoard,
  loadMakeable,
  makeableTiles,
  orderOf,
  togglePick,
  uploadProblem,
  type Pick,
  type UploadFile,
} from "../apps/mobile/src/showcase/make";

/**
 * Making a Showcase on the phone (21 Dec 2026): the web's ShowcaseEditor.
 * The work is driven against fakes; the screens are read.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

const WEB_EDITOR = readFileSync("src/components/showcase/ShowcaseEditor.tsx", "utf8");
const WEB_PAGE = readFileSync("src/app/(app)/showcase/new/page.tsx", "utf8");

const photo = (over: Partial<UploadFile> = {}): UploadFile => ({
  uri: "file:///a.jpg",
  name: "a.jpg",
  mime: "image/jpeg",
  size: 1000,
  width: 4000,
  height: 3000,
  isVideo: false,
  ...over,
});
const clip = (over: Partial<UploadFile> = {}): UploadFile =>
  photo({ uri: "file:///c.mp4", name: "c.mp4", mime: "video/mp4", isVideo: true, ...over });

type Reply = { data: unknown; error: unknown };

/** A Supabase-shaped fake that writes every step down. */
function fake(opts: {
  blocked?: boolean;
  photoUpload?: { message: string } | null;
  signed?: Reply;
  board?: Reply;
  items?: Reply;
} = {}) {
  const steps: string[] = [];
  const inserted: Record<string, unknown[]> = {};
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      steps.push(`rpc ${fn} ${JSON.stringify(args)}`);
      return Promise.resolve({ data: opts.blocked ?? false, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, body: ArrayBuffer, o: { contentType: string; upsert: boolean }) => {
          steps.push(`upload ${bucket} ${path} ${o.contentType} ${body.byteLength}`);
          return Promise.resolve({ error: opts.photoUpload ?? null });
        },
        createSignedUploadUrl: (path: string) => {
          steps.push(`sign ${bucket} ${path}`);
          return Promise.resolve(opts.signed ?? { data: { signedUrl: `https://signed/${path}` }, error: null });
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://pub/${bucket}/${path}` } }),
      }),
    },
    from: (table: string) => ({
      insert: (row: unknown) => {
        steps.push(`insert ${table}`);
        inserted[table] = Array.isArray(row) ? row : [row];
        const reply = table === "showcases" ? (opts.board ?? { data: { id: "b1" }, error: null }) : (opts.items ?? { data: null, error: null });
        const p = Promise.resolve(reply);
        return Object.assign(p, { select: () => ({ single: () => Promise.resolve(reply) }) });
      },
      delete: () => ({
        eq: (col: string, v: string) => {
          steps.push(`delete ${table} ${col}=${v}`);
          return Promise.resolve({ data: null, error: null });
        },
      }),
    }),
  };
  return { client: client as never, steps, inserted };
}

const prepared = (hash: string | null = "h1") => async () => ({ bytes: new ArrayBuffer(7), hash });
const sentOk = async () => ({ ok: true as const });

describe("the web's words and limits", () => {
  it("every toast is the web's, word for word", () => {
    for (const words of Object.values(MAKE_WORDS)) expect(WEB_EDITOR).toContain(`"${words}"`);
  });

  it("the name stops at the web's 40", () => {
    expect(WEB_EDITOR).toContain(`e.target.value.slice(0, ${NAME_MAX})`);
    expect(NAME_MAX).toBe(40);
  });

  it("reads what the web page reads, plus a Show's poster", () => {
    expect(WEB_PAGE).toContain(`"${MAKE_SHOT_COLUMNS}"`);
    expect(MAKE_SHOW_COLUMNS).toBe("id, media_url, poster_url, caption, created_at");
    expect(WEB_PAGE).toContain(`.limit(${MAKE_LIMIT})`);
  });
});

describe("loadMakeable", () => {
  it("asks for your Shows and Shots, newest first, 60 each, and lays Shots first", async () => {
    const steps: string[] = [];
    const rows: Record<string, unknown[]> = {
      shows: [{ id: "sw", media_url: "https://x/a.jpg", poster_url: null, caption: null }],
      shots: [{ id: "st", media_url: "https://x/a.mp4", poster_url: "https://x/p.jpg", caption: "c" }],
    };
    const client = {
      from: (t: string) => {
        const c = {
          select: (s: string) => (steps.push(`${t} select ${s}`), c),
          eq: (k: string, v: string) => (steps.push(`${t} ${k}=${v}`), c),
          order: (k: string, o: { ascending: boolean }) => (steps.push(`${t} order ${k} ${o.ascending}`), c),
          limit: (n: number) => (steps.push(`${t} limit ${n}`), c),
          then: (ok: (r: Reply) => unknown) => Promise.resolve({ data: rows[t], error: null }).then(ok),
        };
        return c;
      },
    };
    const tiles = await loadMakeable(client as never, "u1");
    expect(steps).toEqual(
      expect.arrayContaining([
        `shows select ${MAKE_SHOW_COLUMNS}`,
        "shows user_id=u1",
        "shows order created_at false",
        "shows limit 60",
        `shots select ${MAKE_SHOT_COLUMNS}`,
        "shots user_id=u1",
        "shots order created_at false",
        "shots limit 60",
      ]),
    );
    expect(tiles.map((t) => `${t.kind}:${t.id}`)).toEqual(["shot:st", "show:sw"]);
  });
});

describe("tiles", () => {
  it("a Shot draws its poster, a photo Show itself, a video Show its poster or the glyph", () => {
    const tiles = makeableTiles(
      [
        { id: "a", media_url: "https://x/a.mp4", poster_url: "https://x/a.jpg", caption: null },
        { id: "b", media_url: "https://x/b.mp4", poster_url: null, caption: null },
      ],
      [
        { id: "c", media_url: "https://x/c.jpg", poster_url: null, caption: null },
        { id: "d", media_url: "https://x/d.mp4", poster_url: "https://x/d.jpg", caption: null },
        { id: "e", media_url: "https://x/e.mp4", poster_url: null, caption: null },
      ],
    );
    expect(tiles.map((t) => [t.id, t.thumb, t.isVideo])).toEqual([
      ["a", "https://x/a.jpg", false],
      ["b", null, true],
      ["c", "https://x/c.jpg", false],
      ["d", "https://x/d.jpg", true],
      ["e", null, true],
    ]);
  });
});

describe("choosing is ordering", () => {
  const a: Pick = { kind: "shot", id: "1", thumb: null, isVideo: true };
  const b: Pick = { kind: "show", id: "1", thumb: null, isVideo: false };
  const c: Pick = { kind: "shot", id: "2", thumb: null, isVideo: true };

  it("a tap goes on the end, a second tap takes it out, and the rest close up", () => {
    let picks = togglePick([], a);
    picks = togglePick(picks, b);
    picks = togglePick(picks, c);
    expect(picks.map((p) => orderOf(picks, p.kind, p.id))).toEqual([1, 2, 3]);
    picks = togglePick(picks, a);
    expect(picks).toEqual([b, c]);
    expect(orderOf(picks, "shot", "2")).toBe(2);
    expect(orderOf(picks, "shot", "1")).toBe(0);
  });

  it("a Shot and a Show with the same id are different picks", () => {
    const picks = togglePick([a], b);
    expect(picks).toHaveLength(2);
    expect(orderOf(picks, "show", "1")).toBe(2);
  });
});

describe("uploadProblem", () => {
  it("the web's words for a format and for a size", () => {
    expect(uploadProblem(photo())).toBeNull();
    expect(uploadProblem(clip())).toBeNull();
    expect(uploadProblem(clip({ name: "x.avi", uri: "file:///x.avi", mime: "video/x-msvideo" }))).toBe("x.avi isn't a supported format");
    expect(uploadProblem(photo({ name: "d.pdf", mime: "application/pdf" }))).toBe("d.pdf isn't a supported format");
    expect(uploadProblem(clip({ size: 30 * 1024 * 1024 }))).toBe("c.mp4 is 30MB — the limit is 25MB");
    expect(uploadProblem(clip({ size: 25 * 1024 * 1024 }))).toBeNull();
  });

  it("a phone photo of any picture type goes, as it is re-encoded", () => {
    expect(uploadProblem(photo({ mime: "image/heic" }))).toBeNull();
  });
});

describe("createBoard", () => {
  const show: Pick = { kind: "show", id: "s1", thumb: null, isVideo: false };
  const shot: Pick = { kind: "shot", id: "t1", thumb: null, isVideo: true };
  const up: Pick = { kind: "upload", id: "u-photo", thumb: null, isVideo: false, file: photo() };
  const upClip: Pick = { kind: "upload", id: "u-clip", thumb: null, isVideo: true, file: clip() };
  const base = { userId: "me", title: "  Trips  ", preparePhoto: prepared(), upload: sentOk, now: () => 5 };

  it("no name, nothing chosen: refused before anything happens", async () => {
    const f = fake();
    expect(await createBoard(f.client, { ...base, title: "  ", picks: [show] })).toEqual({ ok: false, message: MAKE_WORDS.noName });
    expect(await createBoard(f.client, { ...base, picks: [] })).toEqual({ ok: false, message: MAKE_WORDS.empty });
    expect(f.steps).toEqual([]);
  });

  it("checks, uploads, makes the board and its items in tap order", async () => {
    const f = fake();
    const res = await createBoard(f.client, { ...base, picks: [shot, up, show, upClip] });
    expect(res).toEqual({ ok: true, id: "b1" });
    expect(f.steps).toEqual([
      'rpc check_media {"p_hash":"h1"}',
      "upload show-media me/showcase-5-0.jpeg image/jpeg 7",
      "sign show-media me/showcase-5-1.mp4",
      "insert showcases",
      "insert showcase_items",
    ]);
    expect(f.inserted.showcases).toEqual([{ user_id: "me", title: "Trips" }]);
    expect(f.inserted.showcase_items).toEqual([
      { showcase_id: "b1", kind: "shot", position: 0, show_id: null, shot_id: "t1", media_url: null },
      { showcase_id: "b1", kind: "upload", position: 1, show_id: null, shot_id: null, media_url: "https://pub/show-media/me/showcase-5-0.jpeg" },
      { showcase_id: "b1", kind: "show", position: 2, show_id: "s1", shot_id: null, media_url: null },
      { showcase_id: "b1", kind: "upload", position: 3, show_id: null, shot_id: null, media_url: "https://pub/show-media/me/showcase-5-1.mp4" },
    ]);
  });

  it("a QuickTime clip keeps the web's .mov, and streams to the signed URL", async () => {
    const f = fake();
    const sent: string[] = [];
    const mov: Pick = { ...upClip, file: clip({ uri: "file:///m.mov", name: "m.mov", mime: "video/quicktime" }) };
    await createBoard(f.client, {
      ...base,
      picks: [mov],
      upload: async (url, uri, type) => (sent.push(`${url} ${uri} ${type}`), { ok: true }),
    });
    expect(sent).toEqual(["https://signed/me/showcase-5-0.mov file:///m.mov video/quicktime"]);
  });

  it("a blocked photo stops everything before a byte is stored", async () => {
    const f = fake({ blocked: true });
    expect(await createBoard(f.client, { ...base, picks: [upClip, up] })).toEqual({ ok: false, message: MAKE_WORDS.blocked });
    expect(f.steps).toEqual(['rpc check_media {"p_hash":"h1"}']);
  });

  it("a photo with no hash is not checked, as the web lets it through", async () => {
    const f = fake({ blocked: true });
    const res = await createBoard(f.client, { ...base, picks: [up], preparePhoto: prepared(null) });
    expect(res.ok).toBe(true);
    expect(f.steps.some((s) => s.startsWith("rpc"))).toBe(false);
  });

  it("a photo that can't be prepared, an upload that fails, a refused URL or stream: nothing is created", async () => {
    const throwing = async () => {
      throw new Error("no");
    };
    for (const [opts, extra] of [
      [{}, { preparePhoto: throwing, picks: [up] }],
      [{ photoUpload: { message: "x" } }, { picks: [up] }],
      [{ signed: { data: null, error: { message: "x" } } }, { picks: [upClip] }],
      [{ signed: { data: { signedUrl: "https://s" }, error: { message: "x" } } }, { picks: [upClip] }],
      [{ signed: { data: null, error: null } }, { picks: [upClip] }],
      [{}, { picks: [upClip], upload: async () => ({ ok: false as const, error: "x" }) }],
    ] as const) {
      const f = fake(opts);
      expect(await createBoard(f.client, { ...base, ...extra } as never)).toEqual({ ok: false, message: MAKE_WORDS.upload });
      expect(f.steps.some((s) => s.startsWith("insert"))).toBe(false);
    }
  });

  it("a board that won't insert says so and adds no items", async () => {
    const f = fake({ board: { data: null, error: { message: "rls" } } });
    expect(await createBoard(f.client, { ...base, picks: [show] })).toEqual({ ok: false, message: MAKE_WORDS.board });
    expect(f.steps).toEqual(["insert showcases"]);
  });

  it("items that won't insert take the board away with them", async () => {
    const f = fake({ items: { data: null, error: { message: "check" } } });
    expect(await createBoard(f.client, { ...base, picks: [show] })).toEqual({ ok: false, message: MAKE_WORDS.items });
    expect(f.steps).toEqual(["insert showcases", "insert showcase_items", "delete showcases id=b1"]);
  });
});

describe("the screens", () => {
  const rail = code("apps/mobile/src/showcase/ShowcaseRail.tsx");
  const screen = code("apps/mobile/app/showcase/new.tsx");

  it("your own rail starts with New and shows with no boards; someone else's empty one doesn't", () => {
    expect(rail).toMatch(/if \(!boards\) return null;\s*if \(boards\.length === 0 && !isOwn\) return null;/);
    expect(rail).toMatch(/\{isOwn && \(\s*<Pressable[\s\S]*?onPress=\{\(\) => router\.push\("\/showcase\/new"\)\}/);
    expect(rail).not.toMatch(/boards\.length === 0\) return null/);
  });

  it("the profile tells the rail whose it is", () => {
    expect(code("apps/mobile/app/u/[username].tsx")).toContain("<ShowcaseRail userId={p.id} isOwn={view.isOwn} />");
  });

  it("the rail reads again when the profile comes back into view", () => {
    expect(rail).toMatch(/useFocusEffect\(\s*useCallback\(\(\) => \{[\s\S]*?loadBoards\(/);
  });

  it("the screen makes the board with what was chosen and opens it", () => {
    expect(screen).toMatch(/await createBoard\(supabase as never, \{\s*userId,\s*title,\s*picks,/);
    expect(screen).toMatch(/if \(!result\.ok\) \{\s*setNote\(result\.message\);\s*return;\s*\}/);
    expect(screen).toContain("router.replace(`/showcase/${result.id}`)");
    expect(screen).toMatch(/const disabled = busy \|\| !title\.trim\(\) \|\| picks\.length === 0;/);
    expect(screen).toContain('{busy ? "Creating…" : "Create Showcase"}');
  });

  it("uploads come first in the grid, then everything else, each numbered by its place", () => {
    const at = (s: string) => screen.indexOf(s);
    expect(at("{uploads.map((p) =>")).toBeGreaterThan(-1);
    expect(at("{uploads.map((p) =>")).toBeLessThan(at("{tiles.map((t) =>"));
    expect(screen.match(/order=\{orderOf\(picks, /g)).toHaveLength(2);
    expect(screen).toMatch(/\{order > 0 && \(\s*<View style=\{styles\.badge\}>\s*<Text style=\{styles\.badgeText\}>\{order\}<\/Text>/);
  });

  it("the empty state is the web's", () => {
    expect(screen).toMatch(/\{tiles\.length === 0 && picks\.length === 0 \? \(/);
    expect(screen).toContain("Nothing to add yet");
    expect(WEB_EDITOR).toContain("Nothing to add yet");
  });
});
