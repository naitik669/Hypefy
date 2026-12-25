import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { loadNotifs, PAGE, resolveRequest } from "../apps/mobile/src/notifications/load";
import { mobileRoute } from "../apps/mobile/src/notifications/route";

/**
 * The phone's Activity, matched to the web's notifications page (14 Dec).
 *
 * The loader and the request answer are driven with a fake client. The
 * screen's JSX and styles cannot be run here, so they are read, comments
 * stripped first.
 */

const SCREEN = "apps/mobile/app/notifications.tsx";
const WEB = "src/app/(app)/notifications/page.tsx";

/** Block comments first, then {} left behind in JSX, then line comments. */
function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\s*\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function styleBlock(src: string, key: string): string {
  const m = new RegExp(`\\n\\s*${key}: \\{([^}]*)\\}`).exec(src);
  if (!m) throw new Error(`no style ${key}`);
  return m[1];
}

function fake(answers: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const filters: string[] = [];
  const rpcs: { fn: string; args?: Record<string, unknown> }[] = [];
  const builder: Record<string, unknown> = {};
  const chain = (note: string) => {
    filters.push(note);
    return builder;
  };
  builder.select = () => chain("select");
  builder.eq = (c: string, v: unknown) => chain(`eq:${c}=${String(v)}`);
  builder.in = (c: string) => chain(`in:${c}`);
  builder.order = (c: string, o: { ascending: boolean }) => chain(`order:${c}:${o.ascending ? "asc" : "desc"}`);
  builder.limit = (k: number) => chain(`limit:${k}`);
  builder.lt = (c: string, v: string) => chain(`lt:${c}=${v}`);
  builder.then = (resolve: (a: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  return {
    filters,
    rpcs,
    client: {
      from: () => builder,
      rpc: (fn: string, args?: Record<string, unknown>) => {
        rpcs.push({ fn, args });
        return Promise.resolve(answers[fn] ?? { data: null, error: null });
      },
    },
  };
}

describe("older pages, as the web's infinite scroll", () => {
  it("the first page has no cut-off", async () => {
    const f = fake();
    await loadNotifs(f.client as never, "me");
    expect(f.filters.some((x) => x.startsWith("lt:"))).toBe(false);
    expect(f.filters).toContain(`limit:${PAGE}`);
  });

  it("an older page is the fifty before the oldest shown, newest first", async () => {
    const f = fake();
    await loadNotifs(f.client as never, "me", "2026-12-01T00:00:00Z");
    expect(f.filters).toContain("lt:created_at=2026-12-01T00:00:00Z");
    expect(f.filters).toContain("order:created_at:desc");
    expect(f.filters).toContain("eq:user_id=me");
    expect(f.filters).toContain(`limit:${PAGE}`);
  });

  it("the screen asks from the oldest row it has, and reads only what arrived", () => {
    const src = code(SCREEN);
    const older = src.slice(src.indexOf("const loadOlder = useCallback"), src.indexOf("const visible = useMemo"));
    expect(older).toMatch(/if \(!hasMore \|\| loadingMore \|\| !me \|\| !notifs\?\.length\) return;/);
    expect(older).toMatch(/loadNotifs\(supabase as never, me, notifs\[notifs\.length - 1\]\.created_at\)/);
    expect(older).toMatch(/setHasMore\(older\.length === PAGE\)/);
    expect(older).toMatch(/markRead\(supabase as never, older\.filter\(\(n\) => !n\.is_read\)\.map\(\(n\) => n\.id\)\)/);
    expect(src).toMatch(/onEndReached=\{\(\) => void loadOlder\(\)\}/);
  });
});

describe("a follow request is answered from its row", () => {
  it("Approve and Deny call the web's two RPCs with the requester", async () => {
    const f = fake();
    expect(await resolveRequest(f.client as never, "u1", true)).toEqual({ ok: true });
    expect(await resolveRequest(f.client as never, "u2", false)).toEqual({ ok: true });
    expect(f.rpcs).toEqual([
      { fn: "approve_follow_request", args: { p_requester: "u1" } },
      { fn: "deny_follow_request", args: { p_requester: "u2" } },
    ]);
  });

  it("a refusal says which, in the web's words", async () => {
    const f = fake({
      approve_follow_request: { error: { message: "no" } },
      deny_follow_request: { error: { message: "no" } },
    });
    expect(await resolveRequest(f.client as never, "u1", true)).toEqual({ error: "Couldn't approve that request." });
    expect(await resolveRequest(f.client as never, "u1", false)).toEqual({ error: "Couldn't deny that request." });
  });

  it("the row goes, and comes back if the answer failed", () => {
    const src = code(SCREEN);
    const answer = src.slice(src.indexOf("const answerRequest = useCallback"), src.indexOf("const toggleFollow"));
    expect(answer).toMatch(/const prior = notifs;/);
    expect(answer).toMatch(/setNotifs\(\(prev\) => prev\?\.filter\(\(n\) => !g\.ids\.includes\(n\.id\)\) \?\? prev\)/);
    expect(answer).toMatch(/if \("error" in result\) \{\s*setNotifs\(prior\);\s*setNote\(result\.error\);/);
    expect(src).toMatch(/g\.type === "follow_request" && \(/);
  });
});

describe("Follow back, as the web's inline FollowButton", () => {
  it("only on follow rows with nowhere else to go, once where I stand is known", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/\{isFollowType && g\.actorId && !g\.thumb && followState && \(/);
    expect(src).toMatch(/const isFollowType = g\.type === "follow" \|\| g\.type === "follow_accepted";/);
    expect(code(WEB)).toMatch(/\{isFollowType && g\.actorId && !g\.thumb && followState && \(/);
  });

  it("states are looked up for every page, first and older", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/void lookFollows\(result\.list, result\.userId\)/);
    expect(src).toMatch(/void lookFollows\(older, me\)/);
    expect(src).toMatch(/lookupFollowStates\(supabase as never, myId, ids\)/);
    expect(src).toMatch(/setFollowStates\(\(prev\) => mergeFollowStates\(prev, found\)\)/);
  });

  it("a press is optimistic and puts the old state back on failure", () => {
    const src = code(SCREEN);
    const toggle = src.slice(src.indexOf("const toggleFollow = useCallback"), src.indexOf("const anyUnread"));
    expect(toggle).toMatch(/setFollowStates\(\(s\) => \(\{ \.\.\.s, \[id\]: optimisticFollow\(prev\) \}\)\)/);
    expect(toggle).toMatch(/const rpc = followAction\(prev\);/);
    expect(toggle).toMatch(/if \("error" in result\) \{\s*setFollowStates\(\(s\) => \(\{ \.\.\.s, \[id\]: prev \}\)\);/);
    expect(toggle).toMatch(/settleFollow\(result\.raw\)/);
  });

  it("inline: h-8, rounded-[10px], px-4, text-xs bold; raised when Follow, hollow otherwise", () => {
    const src = code(SCREEN);
    expect(styleBlock(src, "follow")).toMatch(/height: 32, borderRadius: 10, paddingHorizontal: 16/);
    expect(styleBlock(src, "followFilled")).toMatch(/palette\.elevated.*rgba\(255, 255, 255, 0\.14\)/);
    expect(styleBlock(src, "followHollow")).toMatch(/palette\.border/);
  });
});

describe("a Show row opens the Show", () => {
  it("in the phone's Show viewer", () => {
    expect(mobileRoute({ kind: "show", id: "w1" })).toEqual({ pathname: "/shows/[showId]", params: { showId: "w1" } });
    // 25 Dec: its answers open too, on the page PR 290 brought.
    expect(mobileRoute({ kind: "show-answers", id: "w1" })).toEqual({ pathname: "/show-answers/[showId]", params: { showId: "w1" } });
  });
});

describe("the screen, as the web draws it", () => {
  const src = code(SCREEN);

  it("PageHeader with Read all on the right, only when something is unread", () => {
    expect(styleBlock(src, "heading")).toMatch(/fontFamily: family\.extrabold, fontSize: 17, letterSpacing: -0\.425/);
    expect(src).toMatch(/height: 56 \+ insets\.top/);
    expect(src).toMatch(/\{anyUnread && \(/);
    expect(src).toMatch(/const anyUnread = groups\.some\(\(g\) => !g\.isRead\);/);
    expect(src).toMatch(/<CheckCheck size=\{15\} color=\{palette\.accent\} \/>\s*<Text style=\{styles\.readAllText\}>Read all<\/Text>/);
  });

  it("section labels: 11px bold, widest tracking, faint, px-4 pb-1 pt-3", () => {
    expect(styleBlock(src, "section")).toMatch(/paddingHorizontal: 16,\s*paddingTop: 12,\s*paddingBottom: 4,[\s\S]*fontSize: 11,\s*letterSpacing: 1\.1/);
  });

  it("Needs you sits on its own surface card, the rest on the page", () => {
    expect(styleBlock(src, "cardWrap")).toMatch(/marginHorizontal: 12, overflow: "hidden"/);
    expect(styleBlock(src, "cardTop")).toMatch(/borderTopLeftRadius: 18/);
    expect(styleBlock(src, "onCard")).toMatch(/palette\.surface/);
    expect(styleBlock(src, "onPage")).toMatch(/palette\.background/);
    expect(src).toMatch(/const ground = card \? styles\.onCard : styles\.onPage;/);
  });

  it("an unread row: a faint lime wash, a 3px lime edge and the ringed dot", () => {
    expect(styleBlock(src, "unread")).toMatch(/rgba\(163, 230, 53, 0\.04\)/);
    expect(styleBlock(src, "edge")).toMatch(/left: 0, top: 4, bottom: 4, width: 3/);
    expect(styleBlock(src, "dot")).toMatch(/width: 14,\s*height: 14,[\s\S]*borderWidth: 2,\s*borderColor: palette\.background/);
    expect(src).toMatch(/\{!g\.isRead && <View style=\{styles\.edge\} \/>\}/);
  });

  it("badge tiles are tinted, a report row names nobody", () => {
    expect(styleBlock(src, "badgeTile")).toMatch(/rgba\(163, 230, 53, 0\.15\)/);
    expect(styleBlock(src, "alertTile")).toMatch(/rgba\(255, 69, 69, 0\.15\)/);
    expect(src).toMatch(/g\.type === "report_received" \? \(/);
  });

  it("Approve and Deny: h-9 rounded-xl, lime and bordered, under the words", () => {
    expect(styleBlock(src, "requestRow")).toMatch(/paddingLeft: 68/);
    expect(styleBlock(src, "approve")).toMatch(/height: 36, borderRadius: 12, backgroundColor: palette\.accent/);
    expect(styleBlock(src, "deny")).toMatch(/height: 36, borderRadius: 12, borderWidth: 1/);
  });

  it("the empty scene's words and button, the skeleton while loading", () => {
    expect(src).toContain("Hello? …hello?");
    expect(src).toContain("Post something to get hypes.");
    expect(src).toMatch(/router\.push\("\/create\/post"\)[\s\S]{0,80}Make a post/);
    expect(code(WEB)).toContain('title="Hello? …hello?"');
    expect(src).toMatch(/Array\.from\(\{ length: 7 \}\)/);
    expect(styleBlock(src, "skelFace")).toMatch(/width: 44, height: 44/);
  });

  it("what is not ported is written in the file", () => {
    const raw = readFileSync(SCREEN, "utf8");
    for (const absent of ["Tune sheet", "swipe to clear or mute", "Spotlight question", "arriving live"]) {
      expect(raw, absent).toContain(absent);
    }
  });
});
