import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from "@supabase/supabase-js";
import { NOTIF_TARGET_KINDS, type NotifTarget } from "@hypefy/core/notif-target";
import { TAG_LIMIT_MESSAGE } from "@hypefy/core/caption-tags";
import { OFFLINE, signedIn } from "../apps/mobile/src/auth/who";
import { mobileRoute, phoneBody } from "../apps/mobile/src/notifications/route";
import { createComment, ownerOf } from "../apps/mobile/src/comments/load";
import { REACTION_LOT, THREAD_PAGE, loadReactions, loadThread, sendMessage, withOlder } from "../apps/mobile/src/messages/load";
import { isRenderable } from "../apps/mobile/src/feed/post-view";
import { deleteOwn, flushHeld, isGone, onGone, takeAway } from "../apps/mobile/src/own/held";
import { currentToast, toast } from "../apps/mobile/src/ui/toast";
import { UNDO_MS } from "../apps/mobile/src/comments/actions";
import {
  EDIT_BODY_MAX,
  EDIT_CAPTION_MAX,
  OWN_WORDS,
  deletePostRow,
  deleteShowRow,
  loadPostState,
  loadShowKept,
  savePostWords,
  type OwnDb,
} from "../apps/mobile/src/own/rows";
import { editsNow, rememberWords, wordsOf } from "../apps/mobile/src/own/words";
import { loadRing } from "../apps/mobile/src/shows/ring";
import { loadYourShows } from "../apps/mobile/src/shows/mine";

/**
 * The Android app's everyday-use fixes from the end-to-end audit (25 Dec
 * 2026). Everything that takes its dependencies as arguments is driven; the
 * screens are read as text with comments stripped.
 */
function code(p: string): string {
  return readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

type Call = { op: string; args: unknown[] };
/** A table that records every step of a chain and answers with `answer`. */
function fake(answer: { data: unknown; error: unknown } | ((table: string) => { data: unknown; error: unknown })) {
  const calls: Call[] = [];
  const chain = (table: string) => {
    const got = () => (typeof answer === "function" ? answer(table) : answer);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt", "lt", "in", "not", "is", "order", "limit", "update", "delete"]) {
      q[m] = (...args: unknown[]) => {
        calls.push({ op: m, args });
        return q;
      };
    }
    q.maybeSingle = () => Promise.resolve(got());
    q.then = (ok: (v: unknown) => void) => ok(got());
    return q;
  };
  const db = {
    from: (t: string) => (calls.push({ op: "from", args: [t] }), chain(t)),
    rpc: (fn: string, args: unknown) => (calls.push({ op: fn, args: [args] }), Promise.resolve(typeof answer === "function" ? answer(fn) : answer)),
  };
  return { db: db as never, own: db as unknown as OwnDb, calls };
}

describe("no signal is not signed out", () => {
  const user = { id: "me" };
  it("the user, when there is one", () => {
    expect(signedIn({ data: { user }, error: null })).toBe(user);
  });
  it("null only when the session has gone", () => {
    expect(signedIn({ data: { user: null }, error: null })).toBeNull();
    expect(signedIn({ data: { user: null }, error: new AuthSessionMissingError() })).toBeNull();
    for (const status of [400, 401, 403, 404]) {
      expect(signedIn({ data: { user: null }, error: new AuthApiError("no", status, "x") }), String(status)).toBeNull();
    }
  });
  it("anything that never got an answer is thrown, in words to show", () => {
    const unasked = [
      new AuthRetryableFetchError("Network request failed", 0),
      new AuthRetryableFetchError("bad gateway", 502),
      new AuthApiError("slow down", 429, "over_request_rate_limit"),
      new AuthApiError("oops", 500, "unexpected_failure"),
      new TypeError("Network request failed"),
    ];
    for (const error of unasked) expect(() => signedIn({ data: { user: null }, error }), String(error)).toThrow(OFFLINE);
  });

  /*
   * Every screen that sends a signed-out person to the launch screen has to
   * ask through signedIn. Shots is left to the thread rebuilding it, and is
   * named here so that it is not forgotten.
   */
  it("no screen decides it from the error alone", () => {
    const screens = [
      "(tabs)/home", "(tabs)/messages", "(tabs)/discover", "(tabs)/profile", "messages/[id]", "messages/new", "messages/spotlight",
      "notifications", "requests", "hypers", "activity", "creator", "create-show", "create-shot", "create/post", "create/scheduled",
      "settings/account", "settings/profile", "settings/archive", "showcase/new",
    ];
    for (const s of screens) {
      const src = code(`apps/mobile/app/${s}.tsx`);
      expect(src, s).toMatch(/signedIn\(await supabase\.auth\.getUser\(\)\)/);
      expect(src, s).not.toMatch(/authError \|\| !|res\.error \|\| !res\.data\.user|if \(error \|\| !data\.user\)/);
    }
  });
  it("the launch screen says so too, with Try again before Sign in", () => {
    const src = code("apps/mobile/app/index.tsx");
    expect(src).toMatch(/refused && !sessionGone\(refused\) \? \{ message: OFFLINE \} : refused/);
    expect(src.indexOf("Try again")).toBeGreaterThan(0);
    expect(src.indexOf("Try again")).toBeLessThan(src.indexOf("Sign in"));
  });
});

describe("Activity rows open what they are about", () => {
  const FILES: Record<string, string> = {
    "/u/[username]": "u/[username]",
    "/messages/[id]": "messages/[id]",
    "/post/[id]": "post/[id]/index",
    "/post/[id]/comments": "post/[id]/comments",
    "/shots": "(tabs)/shots",
    "/shows/[showId]": "shows/[showId]",
    "/show-answers/[showId]": "show-answers/[showId]",
    "/shows/collab/[collabId]": "shows/collab/[collabId]",
    "/messages/spotlight": "messages/spotlight",
    "/library": "library",
    "/settings/security": "settings/security",
    "/notifications": "notifications",
  };
  it("each to its own screen, carrying what that screen reads", () => {
    const cases: [NotifTarget, unknown][] = [
      [{ kind: "post", id: "p1" }, { pathname: "/post/[id]", params: { id: "p1" } }],
      [{ kind: "shot", id: "s1" }, { pathname: "/shots", params: { start: "s1" } }],
      [{ kind: "show-answers", id: "w1" }, { pathname: "/show-answers/[showId]", params: { showId: "w1" } }],
      [{ kind: "show-collab", id: "c1" }, { pathname: "/shows/collab/[collabId]", params: { collabId: "c1" } }],
      [{ kind: "spotlight", page: "g1" }, { pathname: "/messages/spotlight", params: { page: "g1" } }],
      [{ kind: "spotlight", page: null }, { pathname: "/messages/spotlight" }],
      [{ kind: "diary" }, { pathname: "/messages/spotlight" }],
      [{ kind: "library" }, { pathname: "/library" }],
      [{ kind: "security" }, { pathname: "/settings/security" }],
    ];
    for (const [t, to] of cases) expect(mobileRoute(t), t.kind).toEqual(to);
    // The names those screens read.
    expect(code("apps/mobile/app/(tabs)/shots.tsx")).toMatch(/useLocalSearchParams<\{ start\?: string \}>/);
    expect(code("apps/mobile/app/messages/spotlight.tsx")).toMatch(/useLocalSearchParams<\{ page\?: string \}>/);
  });
  it("every route is a screen that exists", () => {
    for (const kind of NOTIF_TARGET_KINDS) {
      const r = mobileRoute({ kind, username: "u", id: "i", postId: "p", commentId: "c", page: null } as never);
      if (!r) continue;
      expect(FILES[r.pathname], r.pathname).toBeTruthy();
      expect(existsSync(`apps/mobile/app/${FILES[r.pathname]}.tsx`), r.pathname).toBe(true);
    }
  });
  it("the trial reminder says when, never the price", () => {
    const sql = readFileSync("supabase/migrations/0080_trial_reminders.sql", "utf8");
    const sent = sql.match(/'(Your free trial[^']*)'/)![1];
    expect(sent).toContain("₹");
    expect(phoneBody("trial_reminder", sent)).toBe("Your free trial ends in 2 days.");
    expect(phoneBody("security_alert", sent)).toBe(sent);
    const screen = code("apps/mobile/app/notifications.tsx");
    expect(screen).toMatch(/const words = phoneBody\(g\.type, g\.body\);/);
    expect(screen).not.toMatch(/\{g\.body\}|\$\{g\.body/);
  });
});

describe("a reply opened from Activity", () => {
  it("sends without being told whose post it is", async () => {
    const { db, calls } = fake({ data: "c9", error: null });
    expect(await createComment(db, { postId: "p1", body: "hi" })).toEqual({ id: "c9" });
    expect(calls[0].op).toBe("create_comment");
    expect((calls[0].args[0] as Record<string, unknown>).p_owner_id).toBeUndefined();
    const shot = fake({ data: "c9", error: null });
    await createComment(shot.db, { postId: "s1", body: "hi", kind: "shot" });
    expect((shot.calls[0].args[0] as Record<string, unknown>).p_owner_id).toBeUndefined();
  });
  it("the author is read, so they can still pin and delete", async () => {
    const { db, calls } = fake({ data: { user_id: "them" }, error: null });
    expect(await ownerOf(db, "p1")).toBe("them");
    expect(calls).toEqual([
      { op: "from", args: ["posts"] },
      { op: "select", args: ["user_id"] },
      { op: "eq", args: ["id", "p1"] },
    ]);
    const shot = fake({ data: { user_id: "them" }, error: null });
    await ownerOf(shot.db, "s1", "shot");
    expect(shot.calls[0]).toEqual({ op: "from", args: ["shots"] });
    expect(await ownerOf(fake({ data: null, error: { message: "x" } }).db, "p1")).toBeNull();
    const src = code("apps/mobile/app/post/[id]/comments.tsx");
    expect(src).toMatch(/named \? Promise\.resolve\(named\) : ownerOf\(supabase as never, id, target\)/);
    expect(src).toMatch(/const owner = named \?\? found;/);
  });
});

describe("a post that is only words", () => {
  const post = (over: object) => ({ image_url: null, image_urls: null, media: null, caption: null, body: null, ...over }) as never;
  it("is drawn, whichever box the words went in", () => {
    expect(isRenderable(post({ body: "Thinking out loud" }))).toBe(true);
    expect(isRenderable(post({ caption: "hello" }))).toBe(true);
    expect(isRenderable(post({ image_url: "https://x/y.jpg" }))).toBe(true);
  });
  it("and one with nothing is not", () => {
    expect(isRenderable(post({}))).toBe(false);
    expect(isRenderable(post({ caption: " ", body: "\n" }))).toBe(false);
  });
});

describe("older messages", () => {
  const msg = (id: string) => ({ id, created_at: id }) as never;
  it("asks for the page before a moment, newest first, and hands it back in reading order", async () => {
    const { db, calls } = fake({ data: [msg("3"), msg("2"), msg("1")], error: null });
    const got = await loadThread(db, "c1", "2026-12-01T00:00:00Z");
    expect(got.map((m) => m.id)).toEqual(["1", "2", "3"]);
    expect(calls).toContainEqual({ op: "lt", args: ["created_at", "2026-12-01T00:00:00Z"] });
    expect(calls).toContainEqual({ op: "order", args: ["created_at", { ascending: false }] });
    expect(calls).toContainEqual({ op: "limit", args: [THREAD_PAGE] });
  });
  it("the first page asks for no moment", async () => {
    const { db, calls } = fake({ data: [], error: null });
    await loadThread(db, "c1");
    expect(calls.some((c) => c.op === "lt")).toBe(false);
  });
  it("goes above what is on screen, each message once", () => {
    expect(withOlder([msg("3"), msg("4")], [msg("1"), msg("2"), msg("3")]).map((m) => m.id)).toEqual(["1", "2", "3", "4"]);
  });
  it("reactions are asked about in lots, and none are lost", async () => {
    const { db, calls } = fake({ data: [{ message_id: "x", user_id: "u", emoji: "🔥" }], error: null });
    const ids = Array.from({ length: REACTION_LOT * 2 + 1 }, (_, i) => String(i));
    expect(await loadReactions(db, ids)).toHaveLength(3);
    expect(calls.filter((c) => c.op === "in").flatMap((c) => c.args[1] as string[])).toEqual(ids);
  });
  it("the chat asks at the top, and never while it is locked", () => {
    const src = code("apps/mobile/app/messages/[id].tsx");
    expect(src).toMatch(/inverted[\s\S]*?onEndReached=\{\(\) => void loadOlder\(\)\}/);
    // Shut sets messages to null, and loadOlder needs one to start from.
    expect(src).toMatch(/if \(result\.kind === "shut"\) \{\s*setShut\(true\);\s*setMessages\(null\);/);
    expect(src).toMatch(/const oldest = messages\?\.\[0\];\s*if \(!oldest \|\| !hasOlder \|\| olderBusy\.current\) return;/);
    // A page asked for before it was shut is dropped.
    expect(src).toMatch(/const apply = useCallback\(\(result[^\n]*\n\s*visit\.current \+= 1;/);
    expect(src).toMatch(/if \(visit\.current !== asked\) return;\s*setMessages\(/);
  });
});

describe("a message that did not send", () => {
  it("is said in the web's words, not the server's", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const message of ["blocked", "TypeError: Network request failed", 'violates check constraint "messages_body_len"']) {
      expect(await sendMessage(fake({ data: null, error: { message } }).db, "c1", "hi")).toEqual({ error: "Couldn't send. Try again." });
    }
    expect(code("src/components/messages/RealChatView.tsx")).toContain(`showToast("Couldn't send. Try again.")`);
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe("your own post and Show: the writes", () => {
  it("pinned and comments, from the post's own row", async () => {
    const { own } = fake({ data: { comments_off: true, pinned_at: null }, error: null });
    expect(await loadPostState(own, "p1")).toEqual({ pinned: false, commentsOff: true });
    expect(await loadPostState(fake({ data: null, error: { message: "x" } }).own, "p1")).toBeNull();
  });
  it("an edit is trimmed, capped at the web's limits, and empty clears", async () => {
    const { own, calls } = fake({ data: [{ id: "p1" }], error: null });
    expect(await savePostWords(own, "p1", { caption: "  hi ", body: "  " })).toEqual({ saved: { caption: "hi", body: null } });
    expect(calls).toContainEqual({ op: "update", args: [{ caption: "hi", body: null }] });
    expect(calls).toContainEqual({ op: "eq", args: ["id", "p1"] });
    const long = await savePostWords(own, "p1", { caption: "a".repeat(400), body: "b".repeat(1200) });
    expect(long).toEqual({ saved: { caption: "a".repeat(300), body: "b".repeat(1000) } });
    const web = code("src/components/feed/EditPostSheet.tsx");
    expect(web).toContain(`slice(0, ${EDIT_CAPTION_MAX})`);
    expect(web).toContain(`slice(0, ${EDIT_BODY_MAX})`);
  });
  it("nothing changed is not saved, and a seventh tag is refused before asking", async () => {
    expect(await savePostWords(fake({ data: [], error: null }).own, "p1", { caption: "x", body: "" })).toEqual({ problem: OWN_WORDS.editFailed });
    expect(await savePostWords(fake({ data: null, error: { message: "x" } }).own, "p1", { caption: "x", body: "" })).toEqual({ problem: OWN_WORDS.editFailed });
    const { own, calls } = fake({ data: [{ id: "p1" }], error: null });
    expect(await savePostWords(own, "p1", { caption: "#a #b #c #d", body: "#e #f #g" })).toEqual({ problem: TAG_LIMIT_MESSAGE });
    expect(calls).toEqual([]);
  });
  it("a delete hands back what names its files, and null when nothing went", async () => {
    const row = { image_url: "u", image_urls: null, media: null };
    const { own, calls } = fake({ data: [row], error: null });
    expect(await deletePostRow(own, "p1")).toBe(row);
    expect(calls).toEqual([
      { op: "from", args: ["posts"] },
      { op: "delete", args: [] },
      { op: "eq", args: ["id", "p1"] },
      { op: "select", args: ["image_url, image_urls, media"] },
    ]);
    const show = fake({ data: [{ media_url: "m" }], error: null });
    await deleteShowRow(show.own, "w1");
    expect(show.calls[0]).toEqual({ op: "from", args: ["shows"] });
    expect(show.calls[3]).toEqual({ op: "select", args: ["media_url, poster_url"] });
    expect(await deletePostRow(fake({ data: [], error: null }).own, "p1")).toBeNull();
    expect(await deleteShowRow(fake({ data: null, error: { message: "x" } }).own, "w1")).toBeNull();
  });
  it("on a Showcase only while its item is still there", async () => {
    expect(await loadShowKept(fake({ data: [{ id: "i", removed_at: null }], error: null }).own, "w1")).toBe(true);
    expect(await loadShowKept(fake({ data: [{ id: "i", removed_at: "2026-12-01" }], error: null }).own, "w1")).toBe(false);
    expect(await loadShowKept(fake({ data: null, error: { message: "x" } }).own, "w1")).toBeNull();
  });
  it("the words are the web's", () => {
    const web = code("src/components/feed/PostActionsSheet.tsx") + code("src/components/shows/ShowViewer.tsx");
    for (const w of Object.entries(OWN_WORDS)) if (w[0] !== "editFailed") expect(web, w[0]).toContain(w[1]);
    const menus = code("apps/mobile/src/own/PostMenu.tsx") + code("apps/mobile/src/own/ShowMenu.tsx");
    for (const label of ["Edit post", "Pin to profile", "Unpin from profile", "Turn comments off", "Turn comments on", "Archive", "Only you can see it", "Delete post", "Add to Showcase", "Remove from Showcase", "Delete Show", "You get 5 seconds to undo"]) {
      expect(web, label).toContain(label);
      expect(menus, label).toContain(`"${label}"`);
    }
  });
});

describe("deleting your own, with Undo", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const start = (id: string, remove: () => Promise<string | null>) => {
    const release = vi.fn();
    const spied = vi.fn(remove);
    deleteOwn({ kind: "post", id, said: "Post deleted", remove: spied, release });
    return { release, remove: spied };
  };

  it("leaves the screen at once and the database after Undo's window", async () => {
    const { remove, release } = start("a", async () => null);
    expect(isGone("post", "a")).toBe(true);
    expect(isGone("show", "a")).toBe(false);
    expect(currentToast()).toMatchObject({ text: "Post deleted", action: { label: "Undo" } });
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1);
    expect(remove).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(remove).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(isGone("post", "a")).toBe(true);
    expect(currentToast()).toBeNull();
  });
  it("Undo brings it back and nothing is deleted", async () => {
    const { remove, release } = start("b", async () => null);
    currentToast()!.action!.run();
    expect(isGone("post", "b")).toBe(false);
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    flushHeld();
    expect(remove).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });
  it("a refused delete brings it back, says why, and keeps its files", async () => {
    const { release } = start("c", async () => OWN_WORDS.postDeleteFailed);
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    expect(isGone("post", "c")).toBe(false);
    expect(currentToast()).toMatchObject({ text: OWN_WORDS.postDeleteFailed, action: null });
    expect(release).not.toHaveBeenCalled();
  });
  it("a second delete does not cancel the first", async () => {
    const one = start("d", async () => null);
    await vi.advanceTimersByTimeAsync(1000);
    const two = start("e", async () => null);
    await vi.advanceTimersByTimeAsync(UNDO_MS - 1000);
    expect(one.remove).toHaveBeenCalledOnce();
    expect(two.remove).not.toHaveBeenCalled();
    // The first finishing leaves the second's Undo up.
    expect(currentToast()?.action?.label).toBe("Undo");
    await vi.advanceTimersByTimeAsync(1000);
    expect(two.remove).toHaveBeenCalledOnce();
  });
  it("leaving the app runs what is waiting, once", async () => {
    const { remove } = start("f", async () => null);
    flushHeld();
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    expect(remove).toHaveBeenCalledOnce();
    expect(code("apps/mobile/src/ui/ToastHost.tsx")).toMatch(/if \(state === "background"\) flushHeld\(\);/);
  });
  it("whoever listens is told each time, until they stop", () => {
    const heard = vi.fn();
    const stop = onGone(heard);
    takeAway("post", "g");
    expect(heard).toHaveBeenCalledOnce();
    stop();
    takeAway("post", "h");
    expect(heard).toHaveBeenCalledOnce();
  });
  it("a plain toast goes by itself", async () => {
    toast("Unpinned");
    expect(currentToast()?.text).toBe("Unpinned");
    await vi.advanceTimersByTimeAsync(1800);
    expect(currentToast()).toBeNull();
  });
});

describe("what you deleted is off every list", () => {
  it("your Show, from the ring and from Your Shows, while its row is still there", async () => {
    takeAway("show", "dead");
    const { db } = fake((t) => (t === "shows" ? { data: [{ id: "dead", expires_at: "2999" }, { id: "live", expires_at: "2999" }], error: null } : { data: t === "profiles" ? null : [], error: null }));
    const ring = await loadRing(db, "me");
    expect(ring.own).toMatchObject({ hasActiveShow: true, showId: "live", latestShowId: "live" });
    expect((await loadYourShows(db, "me")).live.map((s) => s.id)).toEqual(["live"]);
    expect(code("apps/mobile/src/shows/reel.ts")).toMatch(/\.filter\(\(s\) => !isGone\("show", s\.id\)\)/);
  });
  it("your post, from Home, its page and your profile", () => {
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toMatch(/!isGone\("post", p\.id\)/);
    expect(code("apps/mobile/app/post/[id]/index.tsx")).toMatch(/!isGone\("post", p\.id\)/);
    expect(code("apps/mobile/app/u/[username].tsx")).toMatch(/posts\.filter\(\(p\) => !isGone\("post", p\.id\)\)/);
  });
});

describe("the words you just rewrote", () => {
  it("are drawn over the ones that were loaded, and over nothing newer", () => {
    rememberWords("p1", { caption: "old", body: null }, { caption: "new", body: null });
    expect(wordsOf(editsNow(), "p1", { caption: "old", body: null }).caption).toBe("new");
    // A read that did not name the body is the same words.
    expect(wordsOf(editsNow(), "p1", { caption: "old" }).caption).toBe("new");
    // Changed again on the website since: that is what shows.
    expect(wordsOf(editsNow(), "p1", { caption: "newer", body: null }).caption).toBe("newer");
    expect(wordsOf(editsNow(), "p2", { caption: "old", body: null }).caption).toBe("old");
  });
});

describe("the menus are reachable, and only on your own", () => {
  it("a post's", () => {
    const card = code("apps/mobile/src/feed/FeedCard.tsx");
    expect(card).toMatch(/const own = !!viewerId && viewerId === post\.user_id;/);
    expect(card).toMatch(/const hasMenu = own \|\| safetyRows\(target, viewerId\)\.length > 0;/);
    expect(card).toMatch(/\{own \? \(\s*<PostMenu\s+open=\{menuOpen\}/);
  });
  it("a Show's, which closes the viewer when it deletes", () => {
    const viewer = code("apps/mobile/app/shows/[showId].tsx");
    expect(viewer).toMatch(/\{hasMenu && own && <ShowMenu open=\{menuOpen\}[^\n]*onDeleted=\{onClose\} \/>\}/);
    expect(viewer).toMatch(/\{hasMenu && !own && \(\s*<SafetyMenu/);
    expect(viewer).toMatch(/const own = !!viewerId && viewerId === show\.user_id;/);
  });
  it("the toast is drawn once, over every screen and under the app lock", () => {
    const root = code("apps/mobile/app/_layout.tsx");
    expect(root).toMatch(/<ToastHost \/>[\s\S]*<AppLockGate \/>/);
  });
});
