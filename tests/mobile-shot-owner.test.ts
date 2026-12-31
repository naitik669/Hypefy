import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  CAPTION_MAX,
  OWNER_WORDS,
  deleteShotRow,
  deleteWithUndo,
  loadOwnerState,
  saveShotCaption,
  setShotShowcase,
  type OwnerDb,
} from "../apps/mobile/src/shots/owner";
import { releaseOnServer } from "../apps/mobile/src/media/release";
import { isOpenPath } from "@/lib/invite-gate";

/**
 * Your own Shot's rows in the phone's sound card (18 Dec 2026): the web's
 * "Your Shot" group (Edit caption, Showcase, Comments, Archive) and Delete
 * Shot with Undo, plus the clip and poster released through the site.
 * shots/owner and media/release are driven; the card and the reel's wiring
 * are read as text with comments stripped.
 */

function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const WEB = code("src/components/shots/ReelsFeed.tsx");
const CARD = code("apps/mobile/src/shots/SoundCard.tsx");
const REEL = code("apps/mobile/app/(tabs)/shots.tsx");

const A = "f7de5612-3fd9-41cb-9e0a-089c0a704576";
const BASE = "https://x.supabase.co/storage/v1/object/public";

/** A fake shots table: records each call, answers with `answer`. */
function fakeDb(answer: { data: unknown; error: { message?: string } | null }) {
  const calls: { op: string; args: unknown[] }[] = [];
  const chain = (): Record<string, unknown> => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "update", "delete"]) {
      q[m] = (...args: unknown[]) => {
        calls.push({ op: m, args });
        return q;
      };
    }
    q.maybeSingle = () => Promise.resolve(answer);
    q.then = (res: (v: unknown) => void) => res(answer);
    return q;
  };
  const db = { from: (t: string) => (calls.push({ op: "from", args: [t] }), chain()) } as unknown as OwnerDb;
  return { db, calls };
}

describe("reading where the rows stand", () => {
  it("both, from the Shot's own row", async () => {
    const { db, calls } = fakeDb({ data: { in_showcase: true, comments_off: false }, error: null });
    expect(await loadOwnerState(db, "s1")).toEqual({ inShowcase: true, commentsOff: false });
    expect(calls).toContainEqual({ op: "select", args: ["in_showcase, comments_off"] });
    expect(calls).toContainEqual({ op: "eq", args: ["id", "s1"] });
  });
  it("a refused read is null, so the rows stay disabled rather than guessed", async () => {
    expect(await loadOwnerState(fakeDb({ data: null, error: { message: "x" } }).db, "s1")).toBeNull();
    expect(await loadOwnerState(fakeDb({ data: null, error: null }).db, "s1")).toBeNull();
  });
});

describe("the caption", () => {
  it("trimmed, and empty clears it", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "s1" }], error: null });
    expect(await saveShotCaption(db, "s1", "  hi  ")).toEqual({ caption: "hi" });
    expect(calls).toContainEqual({ op: "update", args: [{ caption: "hi" }] });
    expect(await saveShotCaption(db, "s1", "   ")).toEqual({ caption: null });
    expect(calls).toContainEqual({ op: "update", args: [{ caption: null }] });
  });
  it("never more than the web's 300", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "s1" }], error: null });
    await saveShotCaption(db, "s1", "x".repeat(400));
    const row = calls.find((c) => c.op === "update")!.args[0] as { caption: string };
    expect(row.caption.length).toBe(300);
    expect(CAPTION_MAX).toBe(300);
    expect(WEB).toContain("e.target.value.slice(0, 300)");
  });
  it("refused, or zero rows back, is not saved", async () => {
    expect(await saveShotCaption(fakeDb({ data: null, error: { message: "x" } }).db, "s1", "hi")).toBeUndefined();
    expect(await saveShotCaption(fakeDb({ data: [], error: null }).db, "s1", "hi")).toBeUndefined();
  });
});

describe("Showcase", () => {
  it("writes in_showcase and asks the rows back", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "s1" }], error: null });
    expect(await setShotShowcase(db, "s1", true)).toBe(true);
    expect(calls).toContainEqual({ op: "update", args: [{ in_showcase: true }] });
    expect(calls).toContainEqual({ op: "select", args: ["id"] });
  });
  it("zero rows is a failure (the web's own check, since 0040)", async () => {
    expect(await setShotShowcase(fakeDb({ data: [], error: null }).db, "s1", true)).toBe(false);
    expect(await setShotShowcase(fakeDb({ data: null, error: { message: "x" } }).db, "s1", false)).toBe(false);
  });
});

describe("Delete", () => {
  it("the row, with its id; zero rows is the web's failure words", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "s1" }], error: null });
    expect(await deleteShotRow(db, "s1")).toBeNull();
    expect(calls.map((c) => c.op)).toEqual(["from", "delete", "eq", "select"]);
    expect(await deleteShotRow(fakeDb({ data: [], error: null }).db, "s1")).toBe(OWNER_WORDS.deleteFailed);
    expect(await deleteShotRow(fakeDb({ data: null, error: { message: "nope" } }).db, "s1")).toBe("nope");
  });

  function drive(remove: () => Promise<string | null>) {
    const log: string[] = [];
    let commit: (() => Promise<void>) | null = null;
    let undo: (() => void) | null = null;
    deleteWithUndo({
      drop: () => log.push("drop"),
      restore: () => log.push("restore"),
      remove: async () => (log.push("remove"), remove()),
      release: () => log.push("release"),
      schedule: (c) => {
        commit = c;
        return () => log.push("cancel");
      },
      offerUndo: (u) => (undo = u),
      failed: (p) => log.push(`failed:${p}`),
    });
    return { log, commit: () => commit!(), undo: () => undo!() };
  }

  it("off at once, gone only when the window closes, then the files", async () => {
    const d = drive(async () => null);
    expect(d.log).toEqual(["drop"]);
    await d.commit();
    expect(d.log).toEqual(["drop", "remove", "release"]);
  });
  it("Undo stops it happening and puts it back", () => {
    const d = drive(async () => null);
    d.undo();
    expect(d.log).toEqual(["drop", "cancel", "restore"]);
  });
  it("a refused delete comes back with the reason, and nothing is released", async () => {
    const d = drive(async () => "Couldn't delete that Shot.");
    await d.commit();
    expect(d.log).toEqual(["drop", "remove", "restore", "failed:Couldn't delete that Shot."]);
  });
});

describe("the files, through the site", () => {
  const row = { media_url: `${BASE}/shot-media/${A}/1.mp4`, poster_url: `${BASE}/shot-media/${A}/1.jpg` };

  it("posts the row's files with the phone's token", async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
    expect(await releaseOnServer({ fetch, origin: "https://app.hypefy.chat", token: "t", row })).toBe(true);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://app.hypefy.chat/api/media/release");
    expect(init.headers.authorization).toBe("Bearer t");
    expect(JSON.parse(init.body)).toEqual({
      files: [
        { bucket: "shot-media", path: `${A}/1.mp4` },
        { bucket: "shot-media", path: `${A}/1.jpg` },
      ],
    });
  });
  it("to a path the invite wall leaves open, which the phone can never pass", async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
    await releaseOnServer({ fetch, origin: "https://app.hypefy.chat", token: "t", row });
    const url = (fetch.mock.calls[0] as unknown as [string])[0];
    expect(isOpenPath(new URL(url).pathname)).toBe(true);
  });
  it("no files, no call; no token, no call; never throws", async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
    expect(await releaseOnServer({ fetch, origin: "o", token: "t", row: { media_url: null } })).toBe(true);
    expect(await releaseOnServer({ fetch, origin: "o", token: null, row })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    const throws = async () => {
      throw new Error("offline");
    };
    expect(await releaseOnServer({ fetch: throws, origin: "o", token: "t", row })).toBe(false);
    expect(await releaseOnServer({ fetch: async () => ({ ok: false }), origin: "o", token: "t", row })).toBe(false);
  });
});

describe("the card's own rows are the web's", () => {
  it("Your Shot: Edit caption, Showcase, the Comments switch, Archive", () => {
    expect(CARD).toMatch(/<MoreGroup title="Your Shot">\s*<MoreRow icon=\{Pencil\} label="Edit caption" onPress=\{run\(actions\.onEditCaption\)\} \/>/);
    expect(CARD).toMatch(/label=\{owner\.inShowcase \? "Remove from Showcase" : "Add to Showcase"\}\s*hint="Profile highlights"/);
    expect(CARD).toMatch(/<MoreSwitch\s*icon=\{owner\.commentsOff \? MessageCircleOff : MessageCircle\}\s*label="Comments"\s*checked=\{owner\.commentsOff === false\}/);
    expect(CARD).toMatch(/icon=\{Archive\}\s*label="Archive"\s*hint="Kept for you"/);
    // The web's wording, so a rename there shows up here.
    for (const w of ['label="Edit caption"', 'hint="Profile highlights"', 'label="Archive"', 'hint="Kept for you"', 'label="Delete Shot"', 'hint="5 seconds to undo"']) {
      expect(WEB).toContain(w);
    }
  });
  it("Delete Shot on its own, in red, closing the card first", () => {
    expect(CARD).toMatch(/<MoreGroup danger>\s*<MoreRow icon=\{Trash2\} label="Delete Shot" hint="5 seconds to undo" danger disabled=\{busy !== null\} onPress=\{run\(actions\.onDelete\)\} \/>/);
  });
  it("Showcase, Comments and Archive are not closed by the card (the reel decides)", () => {
    expect(CARD).toMatch(/onPress=\{actions\.onToggleShowcase\}/);
    expect(CARD).toMatch(/onChange=\{actions\.onToggleComments\}/);
    expect(CARD).toMatch(/onPress=\{actions\.onArchive\}/);
  });
  it("Showcase and Comments wait for their read; any row working holds the rest", () => {
    expect(CARD).toMatch(/disabled=\{busy !== null \|\| owner\.inShowcase === undefined\}/);
    expect(CARD).toMatch(/disabled=\{busy !== null \|\| owner\.commentsOff === undefined\}/);
  });
  it("only for your own Shot", () => {
    expect(REEL).toMatch(/owner=\{isOwner \? owner : undefined\}/);
  });
});

describe("the reel does what the web's does with them", () => {
  it("Delete goes to the screen's held delete, with the files released after", () => {
    expect(REEL).toMatch(/onDelete: \(\) => onDelete\(shot\)/);
    expect(REEL).toMatch(/onDelete=\{deleteShot\}/);
    expect(REEL).toMatch(/remove: \(\) => deleteShotRow\(supabase as never, shot\.id\)/);
    expect(REEL).toMatch(/release: \(\) =>[\s\S]*?releaseOnServer\(\{[\s\S]*?origin: siteOrigin\(\),[\s\S]*?row: \{ media_url: shot\.media_url, poster_url: shot\.poster_url \}/);
    expect(REEL).toMatch(/text: OWNER_WORDS\.deleted,/);
  });
  it("the held delete still runs if you leave inside the window", () => {
    expect(REEL).toMatch(/useEffect\(\(\) => \(\) => held\.forEach\(\(h\) => h\.flush\(\)\), \[held\]\);/);
    const del = REEL.slice(REEL.indexOf("const deleteShot = useCallback"), REEL.indexOf("[gone, held, say]"));
    expect(del).toMatch(/held\.add\(h\);/);
  });
  it("Archive leaves the reel only once it has gone through", () => {
    const fn = REEL.slice(REEL.indexOf("async function archive()"), REEL.indexOf("OWNER_WORDS.archived"));
    expect(fn).toMatch(/if \(problem\) \{\s*say\(problem, "error"\);\s*return;\s*\}\s*setCardOpen\(false\);\s*onGone\(shot\.id\);/);
  });
  it("Comments keeps the card open; Showcase closes it", () => {
    const comments = REEL.slice(REEL.indexOf("async function toggleComments()"), REEL.indexOf("async function archive()"));
    expect(comments).not.toMatch(/setCardOpen/);
    expect(comments).toMatch(/setCommentsOff\(supabase as never, "shot", shot\.id, next\)/);
    const showcase = REEL.slice(REEL.indexOf("async function toggleShowcase()"), REEL.indexOf("async function toggleComments()"));
    expect(showcase).toMatch(/setCardOpen\(false\);/);
  });
  it("a saved caption shows at once, under the reel's own words", () => {
    expect(REEL).toMatch(/setCaption\(saved\.caption\);/);
    expect(REEL).toMatch(/<ShotLine caption=\{caption\} /);
    expect(REEL).not.toMatch(/\{shot\.caption\}/);
  });
  it("the Edit caption sheet: the box at 300, its count, Save caption", () => {
    expect(REEL).toMatch(/<Sheet\s*open\s*onClose=\{\(\) => setEditCaption\(null\)\}\s*title="Edit caption"/);
    expect(REEL).toMatch(/maxLength=\{CAPTION_MAX\}/);
    expect(REEL).toMatch(/\{editCaption\.length\}\/\{CAPTION_MAX\}/);
    expect(REEL).toContain(">Save caption</Text>");
    expect(WEB).toContain('placeholder="Say something about it…"');
    expect(REEL).toContain('placeholder="Say something about it…"');
  });
  it("the web's toasts, word for word", () => {
    for (const w of Object.values(OWNER_WORDS)) expect(WEB).toContain(w);
  });
});
