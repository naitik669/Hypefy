import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { COVER_EDGE, COVER_WORDS, uploadCover } from "../apps/mobile/src/showcase/cover";
import { loadBoardGrid } from "../apps/mobile/src/showcase/boards";

/**
 * A Showcase's cover, colour and emoji from the phone (21 Dec 2026): the
 * web's CoverSheet. The upload is driven; the sheet and its wiring are read.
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

const WEB_GRID = readFileSync("src/components/showcase/ShowcaseGrid.tsx", "utf8");

function fake(opts: { blocked?: boolean; uploadError?: boolean } = {}) {
  const steps: string[] = [];
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      steps.push(`rpc ${fn} ${JSON.stringify(args)}`);
      return Promise.resolve({ data: opts.blocked ?? false, error: null });
    },
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, body: ArrayBuffer, o: { contentType: string; upsert: boolean }) => {
          steps.push(`upload ${bucket} ${path} ${o.contentType} ${body.byteLength}`);
          return Promise.resolve({ error: opts.uploadError ? { message: "x" } : null });
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://pub/${bucket}/${path}` } }),
      }),
    },
  };
  return { client: client as never, steps };
}

const photo = (hash: string | null = "h") => async () => ({ bytes: new ArrayBuffer(5), hash });

describe("the web's words and size", () => {
  it("are the web's", () => {
    for (const w of Object.values(COVER_WORDS)) expect(WEB_GRID).toContain(`"${w}"`);
    expect(WEB_GRID).toContain(`shrinkForUpload(file, ${COVER_EDGE})`);
  });
});

describe("uploadCover", () => {
  it("checks, stores under the web's name, and hands the URL to the board", async () => {
    const f = fake();
    const picked: string[] = [];
    const released: unknown[] = [];
    const got = await uploadCover(f.client, {
      userId: "me",
      photo: photo(),
      pick: async (url) => (picked.push(url), null),
      release: async (w) => (released.push(w), true),
      now: () => 9,
    });
    expect(got).toBeNull();
    expect(f.steps).toEqual(['rpc check_media {"p_hash":"h"}', "upload show-media me/showcase-cover-9.jpg image/jpeg 5"]);
    expect(picked).toEqual(["https://pub/show-media/me/showcase-cover-9.jpg"]);
    expect(released).toEqual([]);
  });

  it("a blocked photo is never stored", async () => {
    const f = fake({ blocked: true });
    const got = await uploadCover(f.client, { userId: "me", photo: photo(), pick: async () => null, release: async () => true });
    expect(got).toBe(COVER_WORDS.blocked);
    expect(f.steps.some((s) => s.startsWith("upload"))).toBe(false);
  });

  it("no hash: not checked; a photo that can't be made or stored: the web's upload words, and no pick", async () => {
    const f = fake({ blocked: true });
    expect(await uploadCover(f.client, { userId: "me", photo: photo(null), pick: async () => null, release: async () => true })).toBeNull();
    expect(f.steps.some((s) => s.startsWith("rpc"))).toBe(false);

    let picks = 0;
    const pick = async () => (picks++, null);
    const failing = async () => {
      throw new Error("no");
    };
    expect(await uploadCover(fake().client, { userId: "me", photo: failing, pick, release: async () => true })).toBe(COVER_WORDS.upload);
    expect(await uploadCover(fake({ uploadError: true }).client, { userId: "me", photo: photo(), pick, release: async () => true })).toBe(COVER_WORDS.upload);
    expect(picks).toBe(0);
  });

  it("a cover the board refused is released, and its words shown", async () => {
    const released: unknown[] = [];
    const got = await uploadCover(fake().client, {
      userId: "me",
      photo: photo(),
      pick: async () => "Couldn't change the cover, try again",
      release: async (w) => (released.push(w), true),
      now: () => 3,
    });
    expect(got).toBe("Couldn't change the cover, try again");
    expect(released).toEqual([{ files: [{ bucket: "show-media", path: "me/showcase-cover-3.jpg" }] }]);
  });
});

describe("the board read carries its colour, and whether styling can be saved", () => {
  function client(first: { data: unknown; error: unknown }) {
    const queue = [first, { data: { id: "b", user_id: "u", title: "T", cover_url: null }, error: null }];
    const chain = (table: string) => {
      const c = {
        select: () => c,
        eq: () => c,
        order: () => c,
        maybeSingle: () => Promise.resolve(table === "showcases" ? queue.shift() : { data: null, error: null }),
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok),
      };
      return c;
    };
    return { from: chain } as never;
  }

  it("with the style columns", async () => {
    const g = await loadBoardGrid(client({ data: { id: "b", user_id: "u", title: "T", cover_url: null, color: "lime", emoji: "🔥" }, error: null }), "b");
    expect(g).toMatchObject({ color: "lime", emoji: "🔥", styling: true });
  });

  it("without them (0229 not run)", async () => {
    const g = await loadBoardGrid(client({ data: null, error: { code: "42703" } }), "b");
    expect(g).toMatchObject({ color: null, emoji: null, styling: false });
  });
});

describe("the screen", () => {
  const page = code("apps/mobile/app/showcase/[showcaseId]/grid.tsx");
  const sheets = code("apps/mobile/src/showcase/OwnerSheets.tsx");

  it("picking a cover releases the old one through core's setBoardCover", () => {
    expect(page).toMatch(/await setBoardCover\(supabase as never, release, board\.id, url, coverUrl\);\s*if \(problem\) return problem;\s*setCoverUrl\(url\);/);
  });

  it("only stills from the board are offered, and the pickers only when styling can be saved", () => {
    expect(page).toContain("choices={coverChoices(entries)}");
    expect(page).toContain("style={grid.styling ? style : null}");
  });

  it("a photo cover is fitted to 1080 and goes through uploadCover; a video is refused", () => {
    expect(page).toMatch(/if \(asset\.type === "video"\) return COVER_WORDS\.notPhoto;/);
    expect(page).toMatch(/fitWithin\(asset\.width, asset\.height, COVER_EDGE\)/);
    expect(page).toMatch(/return uploadCover\(supabase as never, \{/);
  });

  it("delete releases the cover as it is now, not as it was loaded", () => {
    expect(page).toMatch(/const ownFiles = \[\.\.\.entries\.map\(\(e\) => e\.ownFile\), coverUrl\];/);
  });

  it("the sheet has the web's rows: Photo, the stills, first item, colour and emoji", () => {
    expect(sheets).toContain("Use the first item instead");
    expect(sheets).toMatch(/\{current && \(/);
    expect(sheets).toMatch(/\{style && \(/);
    expect(sheets).toContain("SHOWCASE_COLORS.map((c)");
    expect(sheets).toContain("SHOWCASE_EMOJI.map((e)");
    expect(sheets).toContain("onStyle({ ...style, emoji: cleanEmoji(e) })");
  });
});
