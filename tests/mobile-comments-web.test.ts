import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  loadComments,
  countComments,
  commentsOff,
  hypeComment,
  deleteComment,
  editComment,
  pinComment,
  fetchComment,
  createComment,
  withPin,
  without,
  flipHype,
  PAGE,
  type Comment,
} from "../apps/mobile/src/comments/load";
import {
  heldActions,
  uploadCommentPhoto,
  undoable,
  COMMENT_PHOTO_MAX_EDGE,
  COMMENT_PHOTO_QUALITY,
  UNDO_MS,
} from "../apps/mobile/src/comments/actions";

/**
 * Comments on the phone against the web's CommentsSheet (15 Dec parity
 * pass): what the thread reads, every write, the held menu's rules, the
 * photo upload and the undo window. All driven; only words, sizes and
 * wiring are read as source.
 */

const WEB = "src/components/feed/CommentsSheet.tsx";
const WEB_PHOTO = "src/lib/comment-photo.ts";
const WEB_UNDO = "src/lib/undoable.ts";
const SCREEN = "apps/mobile/src/comments/CommentsView.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function code(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function styleBlock(src: string, key: string): string {
  const m = src.match(new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`));
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

/** A recording stub: every chained call is logged; the chain resolves to `answer(what)`. */
function db(answer: (what: string) => Record<string, unknown>) {
  const log: string[] = [];
  function chain(what: string): unknown {
    const proxy: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(answer(what)).then(ok, bad),
    };
    for (const m of ["select", "eq", "is", "gt", "in", "order", "limit", "maybeSingle"]) {
      proxy[m] = (...args: unknown[]) => {
        log.push(`${what}.${m}(${JSON.stringify(args)})`);
        return chain(what);
      };
    }
    return proxy;
  }
  return {
    log,
    client: {
      from: (t: string) => {
        log.push(`from(${t})`);
        return chain(t);
      },
      rpc: (fn: string, args?: unknown) => {
        log.push(`rpc(${fn},${JSON.stringify(args ?? null)})`);
        return chain(`rpc:${fn}`);
      },
    },
  };
}

const row = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  user_id: "u",
  body: "hi",
  image_url: null,
  created_at: `2026-12-15T00:00:0${id.length}.000Z`,
  updated_at: null,
  pinned_at: null,
  parent_id: null,
  hype_count: 2,
  profiles: [{ display_name: "A", username: "a", avatar_hue: 1, avatar_url: null, is_verified: false, is_premium: false, avatar_decoration: null }],
  ...extra,
});

describe("the thread reads what the web's sheet reads", () => {
  it("marks the comments the reader has hyped, in one read of their hypes", async () => {
    const { client, log } = db((w) => (w === "comments" ? { data: [row("c1"), row("c2")], error: null } : { data: [{ target_id: "c2" }], error: null }));
    const page = await loadComments(client as never, "p1", "post", { viewerId: "me" });
    expect(page.comments.map((c) => [c.id, c.hyped])).toEqual([
      ["c1", false],
      ["c2", true],
    ]);
    expect(log).toContain(`hypes.eq(${JSON.stringify(["user_id", "me"])})`);
    expect(log).toContain(`hypes.eq(${JSON.stringify(["target_type", "comment"])})`);
    expect(log).toContain(`hypes.in(${JSON.stringify(["target_id", ["c1", "c2"]])})`);
  });

  it("asks no hypes when nobody is signed in, or there is nothing to mark", async () => {
    const a = db(() => ({ data: [row("c1")], error: null }));
    await loadComments(a.client as never, "p1", "post", {});
    expect(a.log).not.toContain("from(hypes)");
    const b = db(() => ({ data: [], error: null }));
    await loadComments(b.client as never, "p1", "post", { viewerId: "me" });
    expect(b.log).not.toContain("from(hypes)");
  });

  it("a hypes read that fails marks none, rather than failing the thread", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = db((w) => (w === "comments" ? { data: [row("c1")], error: null } : { data: null, error: { message: "boom" } }));
    const page = await loadComments(client as never, "p1", "post", { viewerId: "me" });
    expect(page.comments[0].hyped).toBe(false);
    log.mockRestore();
  });

  it("the next page starts after the newest loaded, as the web's keyset", async () => {
    const { client, log } = db(() => ({ data: [], error: null }));
    await loadComments(client as never, "p1", "post", { after: "2026-12-15T01:00:00.000Z" });
    expect(log).toContain(`comments.gt(${JSON.stringify(["created_at", "2026-12-15T01:00:00.000Z"])})`);
    const first = db(() => ({ data: [], error: null }));
    await loadComments(first.client as never, "p1", "post", {});
    expect(first.log.some((l) => l.startsWith("comments.gt"))).toBe(false);
    expect(code(WEB)).toMatch(/if \(after\) q = q\.gt\("created_at", after\);/);
  });

  it("more means a full page", async () => {
    const full = db(() => ({ data: Array.from({ length: PAGE }, (_, i) => row(`c${i}`)), error: null }));
    expect((await loadComments(full.client as never, "p1")).more).toBe(true);
    const short = db(() => ({ data: [row("c1")], error: null }));
    expect((await loadComments(short.client as never, "p1")).more).toBe(false);
  });

  it("the title's total is an exact head count of live comments", async () => {
    const { client, log } = db(() => ({ data: null, error: null, count: 7 }));
    expect(await countComments(client as never, "s1", "shot")).toBe(7);
    expect(log).toContain(`comments.select(${JSON.stringify(["id", { count: "exact", head: true }])})`);
    expect(log).toContain(`comments.eq(${JSON.stringify(["shot_id", "s1"])})`);
    expect(log).toContain(`comments.is(${JSON.stringify(["deleted_at", null])})`);
    // A refused count is unknown, even if a number came with it.
    expect(await countComments(db(() => ({ data: null, error: { message: "x" }, count: 5 })).client as never, "p")).toBeNull();
    expect(code(SCREEN)).toMatch(/`Comments · \$\{shown\}`/);
    // 30 Dec 2026: and no count at all when the read failed, because a
    // number there is a claim about the post (tests/comments-failed-load).
    expect(code(WEB)).toMatch(/title=\{failed \? "Comments" : `Comments · \$\{total \?\? items\.length\}`\}/);
  });

  it("comments off is read from the post or the Shot", async () => {
    const p = db(() => ({ data: { comments_off: true }, error: null }));
    expect(await commentsOff(p.client as never, "p1", "post")).toBe(true);
    expect(p.log).toContain("from(posts)");
    const s = db(() => ({ data: null, error: null }));
    expect(await commentsOff(s.client as never, "s1", "shot")).toBe(false);
    expect(s.log).toContain("from(shots)");
  });

  it("and when off, only the post's author still gets the composer, as on the web", () => {
    expect(code(SCREEN)).toMatch(/off && viewerId !== owner \?[\s\S]{0,120}Comments are off for this one\./);
    expect(code(WEB)).toMatch(/commentsOff && currentUserId !== postOwnerId/);
  });
});

describe("every write is the web's call", () => {
  it("hype: toggle_hype on the comment, the server's words on failure", async () => {
    const ok = db(() => ({ data: null, error: null }));
    expect(await hypeComment(ok.client as never, "c1")).toEqual({ ok: true });
    expect(ok.log).toEqual([`rpc(toggle_hype,${JSON.stringify({ p_target_type: "comment", p_target_id: "c1" })})`]);
    const bad = db(() => ({ data: null, error: { message: "slow down" } }));
    expect(await hypeComment(bad.client as never, "c1")).toEqual({ error: "slow down" });
    const silent = db(() => ({ data: null, error: {} }));
    expect(await hypeComment(silent.client as never, "c1")).toEqual({ error: "Couldn't hype that comment." });
  });

  it("delete: delete_comment, and only a true answer counts", async () => {
    expect(await deleteComment(db(() => ({ data: true, error: null })).client as never, "c1")).toBe(true);
    expect(await deleteComment(db(() => ({ data: false, error: null })).client as never, "c1")).toBe(false);
    expect(await deleteComment(db(() => ({ data: true, error: { message: "x" } })).client as never, "c1")).toBe(false);
  });

  it("edit and pin: edit_comment and set_comment_pinned", async () => {
    const e = db(() => ({ data: null, error: null }));
    expect(await editComment(e.client as never, "c1", "new")).toBe(true);
    expect(e.log).toEqual([`rpc(edit_comment,${JSON.stringify({ p_id: "c1", p_body: "new" })})`]);
    const p = db(() => ({ data: null, error: null }));
    expect(await pinComment(p.client as never, "c1", true)).toBe(true);
    expect(p.log).toEqual([`rpc(set_comment_pinned,${JSON.stringify({ p_id: "c1", p_pinned: true })})`]);
    expect(await pinComment(db(() => ({ data: null, error: { message: "x" } })).client as never, "c1", false)).toBe(false);
  });

  it("a reply carries its thread's root, and a photo its URL", async () => {
    const { client, log } = db(() => ({ data: "new-id", error: null }));
    expect(await createComment(client as never, { postId: "p1", ownerId: "o", body: "yo", parentId: "root", imageUrl: "https://x/y.jpg" })).toEqual({ id: "new-id" });
    expect(log).toEqual([
      `rpc(create_comment,${JSON.stringify({ p_post_id: "p1", p_body: "yo", p_owner_id: "o", p_parent_id: "root", p_image_url: "https://x/y.jpg" })})`,
    ]);
    const shot = db(() => ({ data: "n", error: null }));
    await createComment(shot.client as never, { postId: "s1", ownerId: "o", body: "yo", kind: "shot", parentId: "r" });
    expect(shot.log[0]).toContain('"p_shot_id":"s1"');
    expect(shot.log[0]).toContain('"p_parent_id":"r"');
  });

  it("the new comment is read back by id and joins the thread unhyped", async () => {
    const { client, log } = db(() => ({ data: row("c9"), error: null }));
    const c = await fetchComment(client as never, "c9");
    expect(c?.id).toBe("c9");
    expect(c?.hyped).toBe(false);
    expect(c?.profiles?.username).toBe("a");
    expect(log).toContain(`comments.eq(${JSON.stringify(["id", "c9"])})`);
  });
});

describe("what the screen does with an answer", () => {
  const c = (id: string, extra: Partial<Comment> = {}) => ({ ...(row(id) as unknown as Comment), profiles: null, ...extra });

  it("a pin pins one and unpins the rest", () => {
    const out = withPin([c("a", { pinned_at: "t0" }), c("b")], "b", true, "t1");
    expect(out.map((n) => [n.id, n.pinned_at])).toEqual([
      ["a", null],
      ["b", "t1"],
    ]);
    expect(withPin([c("a", { pinned_at: "t0" })], "a", false).map((n) => n.pinned_at)).toEqual([null]);
  });

  it("deleting takes the comment's replies with it", () => {
    expect(without([c("a"), c("r", { parent_id: "a" }), c("b")], "a").map((n) => n.id)).toEqual(["b"]);
  });

  it("the star flips its count both ways", () => {
    const on = flipHype(c("a", { hyped: false, hype_count: 2 }));
    expect([on.hyped, on.hype_count]).toEqual([true, 3]);
    const off = flipHype(on);
    expect([off.hyped, off.hype_count]).toEqual([false, 2]);
  });

  it("a hype that fails is flipped back", () => {
    const src = code(SCREEN);
    const fn = src.slice(src.indexOf("const hype = useCallback"), src.indexOf("const remove = useCallback"));
    expect(fn).toMatch(/patch\(node\.id, flipHype\);\s*const res = await hypeComment[\s\S]*if \("error" in res\) \{\s*patch\(node\.id, flipHype\);/);
  });

  it("a delete that fails puts the thread back", () => {
    const src = code(SCREEN);
    const fn = src.slice(src.indexOf("const remove = useCallback"), src.indexOf("const takeBack"));
    expect(fn).toMatch(/if \(!\(await deleteComment\(supabase as never, cid\)\)\) \{\s*say\("Couldn't delete that comment\.", "error"\);\s*setComments\(restore\);/);
  });

  it("Undo puts it back and cancels the delete; leaving runs it", () => {
    const src = code(SCREEN);
    const fn = src.slice(src.indexOf("const takeBack"), src.indexOf("const pin = useCallback"));
    expect(fn).toMatch(/undo\.cancel\(\);[\s\S]*setComments\(undo\.restore\);/);
    expect(src).toMatch(/return \(\) => \{\s*cancelled = true;\s*pendingDelete\.current\?\.flush\(\);/);
  });

  it("a reply opens its thread", () => {
    expect(code(SCREEN)).toMatch(/if \(parentId\) setExpanded\(\(prev\) => new Set\(prev\)\.add\(parentId\)\);/);
  });
});

describe("the held menu", () => {
  const node = (user_id: string, body = "words", pinned_at: string | null = null, username: string | null = "a") => ({
    user_id,
    body,
    pinned_at,
    profiles: { username },
  });

  it("someone else's comment on someone else's post: reply, copy, report", () => {
    expect(heldActions(node("them"), "me", "owner")).toEqual(["reply", "copy", "report"]);
  });

  it("your own: reply, copy, edit, delete — never report", () => {
    expect(heldActions(node("me"), "me", "owner")).toEqual(["reply", "copy", "edit", "delete"]);
  });

  it("on your own post: pin (or unpin) and delete as well as report", () => {
    expect(heldActions(node("them"), "owner", "owner")).toEqual(["reply", "copy", "pin", "report", "delete"]);
    expect(heldActions(node("them", "w", "t"), "owner", "owner")).toContain("unpin");
  });

  it("a GIF has nothing to copy or edit; no username, no reply", () => {
    const gif = "https://media.giphy.com/media/x/giphy.gif";
    expect(heldActions(node("me", gif, null, null), "me", "owner")).toEqual(["delete"]);
  });

  it("signed out, only what can be read", () => {
    expect(heldActions(node("them"), null, "owner")).toEqual(["reply", "copy"]);
  });

  it("in the web's order and words", () => {
    const web = read(WEB);
    const order = ["reply", "forward", "copy", "pin", "edit", "report", "delete"].map((k) => web.indexOf(`key: "${k}"`));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const screen = read(SCREEN);
    for (const l of ["Reply", "Copy", "Pin", "Unpin", "Edit", "Report", "Delete"]) expect(screen).toContain(`label: "${l}"`);
  });
});

describe("photos and GIFs", () => {
  it("a photo is redrawn to the web's edge and quality and goes to comment-images under the uid", async () => {
    const calls: unknown[] = [];
    const url = await uploadCommentPhoto({
      bucket: {
        upload: (path, _b, opts) => {
          calls.push([path, opts]);
          return Promise.resolve({ error: null });
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn/${path}` } }),
      },
      render: async (_u, size, format, quality) => {
        calls.push([size, format, quality]);
        return new ArrayBuffer(10);
      },
      newId: () => "uuid",
      userId: "me",
      photo: { uri: "file://p", width: 2880, height: 1440 },
    });
    expect(url).toBe("https://cdn/me/uuid.jpg");
    expect(calls[0]).toEqual([{ width: 1440, height: 720 }, "jpeg", 0.85]);
    expect(calls[1]).toEqual(["me/uuid.jpg", { contentType: "image/jpeg", upsert: false }]);
    expect(read(WEB_PHOTO)).toMatch(new RegExp(`COMMENT_PHOTO_MAX_EDGE = ${COMMENT_PHOTO_MAX_EDGE};`));
    expect(read(WEB_PHOTO)).toMatch(new RegExp(`const QUALITY = ${COMMENT_PHOTO_QUALITY};`));
    expect(code(SCREEN)).toMatch(/supabase\.storage\.from\("comment-images"\)/);
  });

  it("a failed upload is null, and nothing is posted", async () => {
    const bucket = { upload: () => Promise.resolve({ error: { message: "x" } }), getPublicUrl: () => ({ data: { publicUrl: "u" } }) };
    const render = async () => new ArrayBuffer(4);
    expect(await uploadCommentPhoto({ bucket, render, newId: () => "i", userId: "me", photo: { uri: "f", width: 10, height: 10 } })).toBeNull();
    const empty = async () => new ArrayBuffer(0);
    expect(await uploadCommentPhoto({ bucket, render: empty, newId: () => "i", userId: "me", photo: { uri: "f", width: 10, height: 10 } })).toBeNull();
    expect(code(SCREEN)).toMatch(/if \(!imageUrl\) \{\s*setPosting\(false\);\s*onProblem\("Couldn't upload that picture"\);\s*return;/);
  });

  it("a GIF is posted as its link, as the web posts it", () => {
    expect(code(SCREEN)).toMatch(/const ok = await onSubmit\(gif\.gifUrl\);/);
    expect(code(WEB)).toMatch(/const ok = await onSubmit\(url\);/);
  });
});

describe("the undo window", () => {
  function fakeTimers() {
    let fn: (() => void) | null = null;
    return {
      fire: () => fn?.(),
      timers: {
        set: ((f: () => void) => {
          fn = f;
          return 1;
        }) as unknown as typeof setTimeout,
        clear: (() => {
          fn = null;
        }) as unknown as typeof clearTimeout,
      },
    };
  }

  it("commits once when the time is up", () => {
    const commit = vi.fn();
    const t = fakeTimers();
    const job = undoable(commit, UNDO_MS, t.timers);
    t.fire();
    job.flush();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("cancel stops it; flush runs it now, once", () => {
    const a = vi.fn();
    const ta = fakeTimers();
    undoable(a, UNDO_MS, ta.timers).cancel();
    ta.fire();
    expect(a).not.toHaveBeenCalled();
    const b = vi.fn();
    const tb = fakeTimers();
    const job = undoable(b, UNDO_MS, tb.timers);
    job.flush();
    job.flush();
    tb.fire();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("five seconds, the web's", () => {
    expect(read(WEB_UNDO)).toMatch(new RegExp(`UNDO_MS = ${UNDO_MS};`));
  });
});

describe("it looks like the web's sheet", () => {
  it("replies fold under a lime 'N replies', on a rule 17 in", () => {
    const src = read(SCREEN);
    expect(code(SCREEN)).toMatch(/open \? "Hide replies" : `\$\{replies\.length\} \$\{replies\.length === 1 \? "reply" : "replies"\}`/);
    const replies = styleBlock(src, "replies");
    expect(replies).toMatch(/marginLeft: 17/);
    expect(replies).toMatch(/borderLeftWidth: 2/);
    expect(replies).toMatch(/paddingLeft: 20/);
    expect(styleBlock(src, "toggle")).toMatch(/marginLeft: 52/);
  });

  it("the composer: 36 tools, a 40 pill, a 40 lime key rounded 13", () => {
    const src = read(SCREEN);
    expect(styleBlock(src, "input")).toMatch(/height: 40, borderRadius: 999/);
    expect(styleBlock(src, "send")).toMatch(/width: 40, height: 40, borderRadius: 13, backgroundColor: palette\.accent/);
    expect(styleBlock(src, "tool")).toMatch(/width: 36, height: 36, borderRadius: 8/);
    expect(src).toContain('placeholder={replyTo ? `Reply to @${replyTo.username}...` : photo ? "Say something about it..." : "Add a comment..."}');
  });

  it("avatars are 34, 28 in replies", () => {
    expect(code(SCREEN)).toMatch(/const size = compact \? 28 : 34;/);
    expect(code(WEB)).toMatch(/const size = compact \? 28 : 34;/);
  });
});
