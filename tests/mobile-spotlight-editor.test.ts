import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  PAGE_MAX,
  PAGE_WORDS,
  STARTERS,
  canPost,
  savePage,
  typedPage,
  uploadPagePhoto,
  type PageDraft,
} from "../apps/mobile/src/spotlight/page";
import { ARCHIVE_LIMIT, ARCHIVE_WORDS, forgetPage, loadArchive, without } from "../apps/mobile/src/spotlight/archive";
import { ENDED_LONG, ENDED_SHORT } from "../packages/core/src/spotlight";

/**
 * Writing your Spotlight page on the phone (24 Dec 2026): the web's page
 * editor (DiaryComposer) with its colour, photo, song and audience, in
 * place of the UpDate composer the phone's Spotlight used until now.
 */

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^import[\s\S]*?;$/gm, "");
}

function rpcDb(error: unknown = null) {
  const calls: [string, Record<string, unknown>][] = [];
  return {
    calls,
    db: {
      rpc(name: string, args: Record<string, unknown>) {
        calls.push([name, args]);
        return Promise.resolve({ data: null, error });
      },
    } as never,
  };
}

const track = { id: "t1", title: "Song", artist: "A", preview: "https://x/p.mp3", artwork: null };
const draft = (over: Partial<PageDraft> = {}): PageDraft => ({
  text: "  locked in  ",
  audience: "close",
  track: null,
  color: "mint",
  imageUrl: null,
  ...over,
});

describe("savePage: the web's post()", () => {
  it("sends the words trimmed, the audience and the colour, and nothing it does not have", async () => {
    const { db, calls } = rpcDb();
    const got = await savePage(db, draft());
    expect(calls).toEqual([["set_note", { p_text: "locked in", p_audience: "close", p_color: "mint" }]]);
    expect(got).toEqual({ ok: true, page: draft({ text: "locked in" }) });
  });

  it("sends the song and the photo when the page has them", async () => {
    const { db, calls } = rpcDb();
    const url = "https://fyaioseridqabockidyp.supabase.co/storage/v1/object/public/page-media/u/1.jpg";
    await savePage(db, draft({ track: track as never, imageUrl: url }));
    expect(calls[0][1]).toEqual({ p_text: "locked in", p_audience: "close", p_track: track, p_color: "mint", p_image_url: url });
  });

  it("posts a photo with no words, and refuses a page with neither without calling", async () => {
    const a = rpcDb();
    expect((await savePage(a.db, draft({ text: " ", imageUrl: "https://u/x.jpg" }))).ok).toBe(true);
    expect(a.calls[0][1].p_text).toBe("");
    const b = rpcDb();
    expect(await savePage(b.db, draft({ text: "   " }))).toEqual({ ok: false, problem: PAGE_WORDS.save });
    expect(b.calls).toEqual([]);
  });

  it("caps the words at 60 and says the web's words when the server refuses", async () => {
    const a = rpcDb();
    await savePage(a.db, draft({ text: "x".repeat(80) }));
    expect(a.calls[0][1].p_text).toBe("x".repeat(60));
    const b = rpcDb({ message: "Invalid color" });
    expect(await savePage(b.db, draft())).toEqual({ ok: false, problem: "Couldn't save. Try again." });
  });
});

describe("uploadPagePhoto", () => {
  function storage(error: unknown = null) {
    const seen: { bucket: string; path: string; options: unknown }[] = [];
    return {
      seen,
      client: {
        rpc: () => Promise.resolve({ data: null, error: null }),
        from: () => ({}),
        storage: {
          from(bucket: string) {
            return {
              upload(path: string, _b: ArrayBuffer, options: unknown) {
                seen.push({ bucket, path, options });
                return Promise.resolve({ error });
              },
              getPublicUrl: (path: string) => ({ data: { publicUrl: `https://pub/${bucket}/${path}` } }),
            };
          },
        },
      } as never,
    };
  }

  it("puts it in page-media under the writer's own folder, as JPEG, never over another", async () => {
    const s = storage();
    const got = await uploadPagePhoto(s.client, "user-1", new ArrayBuffer(4), () => 1700);
    expect(s.seen).toEqual([{ bucket: "page-media", path: "user-1/1700.jpg", options: { contentType: "image/jpeg", upsert: false } }]);
    expect(got).toEqual({ ok: true, url: "https://pub/page-media/user-1/1700.jpg" });
  });

  it("says the web's words when the upload fails", async () => {
    const s = storage({ message: "too big" });
    expect(await uploadPagePhoto(s.client, "u", new ArrayBuffer(1), () => 1)).toEqual({ ok: false, problem: "Couldn't add that photo. Try again." });
  });
});

describe("typing and posting", () => {
  it("keeps one line of at most 60", () => {
    expect(typedPage("a\nb")).toBe("a b");
    expect(typedPage("y".repeat(70))).toHaveLength(PAGE_MAX);
    expect(PAGE_MAX).toBe(60);
  });

  it("lets a photo alone post, and nothing post while saving or uploading", () => {
    expect(canPost("", "https://u", false, false)).toBe(true);
    expect(canPost(" ", null, false, false)).toBe(false);
    expect(canPost("hi", null, true, false)).toBe(false);
    expect(canPost("hi", null, false, true)).toBe(false);
    expect(canPost("hi", null, false, false)).toBe(true);
  });
});

describe("the same words as the web", () => {
  const web = readFileSync("src/components/diary/DiaryEditor.tsx", "utf8");

  it("offers the web's starters, in order", () => {
    const block = web.match(/const STARTERS = \[([\s\S]*?)\];/)![1];
    const webStarters = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(webStarters.length).toBeGreaterThan(0);
    expect(STARTERS).toEqual(webStarters);
  });

  it("says what the web says when something fails", () => {
    expect(web).toContain(`"${PAGE_WORDS.photo}"`);
    expect(web).toContain(`"${PAGE_WORDS.down}"`);
    expect(web.replace(/&apos;/g, "'")).toContain(PAGE_WORDS.save);
  });
});

describe("the editor and the screen", () => {
  const editor = code("apps/mobile/src/spotlight/PageEditor.tsx");
  const screen = code("apps/mobile/app/messages/spotlight.tsx");

  it("saves and uploads through the page module", () => {
    expect(editor).toMatch(/await savePage\(supabase as never, \{ text, audience, track, color, imageUrl: photo\?\.url \?\? null \}\)/);
    expect(editor).toMatch(/await uploadPagePhoto\(supabase as never, userId, bytes\)/);
    expect(editor).toMatch(/onSaved\(done\.page\)/);
  });

  it("draws the colours, starters, titles and Take it down", () => {
    expect(editor).toMatch(/pageColorGroups\(hue\)\.map/);
    expect(editor).toMatch(/\{!text && \(/);
    expect(editor).toMatch(/STARTERS\.map/);
    expect(editor).toMatch(/current \? "Your page" : "New page"/);
    expect(editor).toMatch(/current \? "Update" : "Post"/);
    expect(editor).toMatch(/\{current && \([\s\S]*?onRemove\(\);[\s\S]*?Take it down/);
    expect(editor).toMatch(/Math\.min\(Math\.round\(noteSize\(text \|\| "What's on your mind\?"\)\.size \* 1\.1\), 46\)/);
  });

  it("is what Spotlight opens to write your page, with the page's words for taking it down", () => {
    expect(screen).toMatch(/<PageEditor[\s\S]*?userId=\{userId\}/);
    expect(screen).not.toMatch(/UpdateComposer/);
    expect(screen).toMatch(/Page taken down/);
    expect(screen).not.toMatch(/UpDate removed/);
    expect(screen).toMatch(/if \(removeFailed\) say\(PAGE_WORDS\.down, "error"\)/);
  });

  it("shows a saved page's colour and photo straight away", () => {
    const hook = code("apps/mobile/src/spotlight/useMyUpdate.tsx");
    expect(hook).toMatch(/current\.color !== undefined \? \{ color: current\.color \}/);
    expect(hook).toMatch(/current\.imageUrl !== undefined \? \{ imageUrl: current\.imageUrl \}/);
  });
});

describe("past pages on the phone", () => {
  function db(reply: { data?: unknown; error?: unknown }) {
    const calls: [string, unknown][] = [];
    return {
      calls,
      client: {
        from: () => ({}),
        rpc(name: string, args: unknown) {
          calls.push([name, args]);
          return Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null });
        },
      } as never,
    };
  }
  const row = { text: "hi", audience: "close", track: null, written_at: "2026-12-20T10:00:00Z", ended_how: "taken_down", color: "mint", image_url: null };

  it("reads 200 of your past pages, as the web does, and reads them as pages", async () => {
    const d = db({ data: [row] });
    const got = await loadArchive(d.client);
    expect(d.calls).toEqual([["get_diary_archive", { p_limit: 200 }]]);
    expect(ARCHIVE_LIMIT).toBe(200);
    expect(got).toEqual([{ text: "hi", audience: "close", track: null, writtenAt: "2026-12-20T10:00:00Z", endedHow: "taken_down", color: "mint", imageUrl: null }]);
  });

  it("says it failed rather than showing an empty shelf", async () => {
    expect(await loadArchive(db({ error: { message: "x" } }).client)).toBeNull();
  });

  it("deletes one page by when it went up, and says whether the server did", async () => {
    const ok = db({});
    expect(await forgetPage(ok.client, "2026-12-20T10:00:00Z")).toBe(true);
    expect(ok.calls).toEqual([["forget_diary", { p_written_at: "2026-12-20T10:00:00Z" }]]);
    expect(await forgetPage(db({ error: { message: "no" } }).client, "w")).toBe(false);
  });

  it("takes only that page off the shelf", () => {
    const a = { writtenAt: "a" } as never;
    const b = { writtenAt: "b" } as never;
    expect(without([a, b], "a")).toEqual([b]);
    expect(without(null, "a")).toEqual([]);
  });

  it("says what the web says", () => {
    const sheet = readFileSync("src/components/diary/DiaryArchiveSheet.tsx", "utf8").replace(/&apos;/g, "'");
    const view = readFileSync("src/components/diary/PastPageView.tsx", "utf8");
    expect(sheet).toContain(ARCHIVE_WORDS.failed);
    expect(sheet).toContain(ARCHIVE_WORDS.empty);
    expect(view).toContain(ARCHIVE_WORDS.forget);
    expect(ENDED_SHORT.taken_down).toBe("Taken down");
    expect(ENDED_LONG.expired).toBe("Ran its 24 hours");
  });

  it("is opened from Spotlight's header, and deletes from the opened page after asking", () => {
    const screen = code("apps/mobile/app/messages/spotlight.tsx");
    const sheet = code("apps/mobile/src/spotlight/ArchiveSheet.tsx");
    expect(screen).toMatch(/accessibilityLabel="Past pages" onPress=\{\(\) => setArchiveOpen\(true\)\}/);
    expect(screen).toMatch(/<ArchiveSheet\s+open=\{archiveOpen\}/);
    expect(sheet).toMatch(/await loadArchive\(supabase as never\)|loadArchive\(supabase as never\)\.then/);
    expect(sheet).toMatch(/\{confirming && \([\s\S]*?onPress=\{\(\) => onDelete\(page\.writtenAt\)\}/);
    expect(sheet).toMatch(/onPress=\{\(\) => setConfirming\(true\)\}/);
    expect(sheet).toMatch(/if \(!done\) \{\s*setFailed\(true\);\s*return;\s*\}\s*setItems\(\(prev\) => without\(prev, writtenAt\)\)/);
    expect(sheet).toMatch(/Clipboard\.setStringAsync\(text\)/);
    // No Save: the reason is written in the file (native module missing).
    expect(sheet).not.toMatch(/"Save"/);
  });
});
