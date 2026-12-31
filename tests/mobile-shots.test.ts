import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { shotScore, WATCHED_PENALTY } from "../packages/core/src/shot-reel";
import {
  trimOf,
  rankShots,
  loadShots,
  normaliseShot,
  SHOT_COLUMNS,
  SHOT_LIMIT,
  type Shot,
} from "../apps/mobile/src/shots/load";

/**
 * The Shots reel.
 *
 * The first screen that needs a native module, and the first that can
 * fail in a way the others cannot: a video player holds a decoder, and a
 * reel that keeps one per off-screen clip runs the phone out of them.
 */

const WEB = "src/app/(app)/shots/page.tsx";
const LOAD = "apps/mobile/src/shots/load.ts";
const SCREEN = "apps/mobile/app/(tabs)/shots.tsx";
const APP_JSON = "apps/mobile/app.json";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function body(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .split("\n")
    .filter((line) => !/^\s*import\b/.test(line))
    .join("\n");
}

function code(path: string): string {
  return read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const shot = (over: Partial<Shot> & { id: string; user_id: string }): Shot => ({
  media_url: "https://example.test/a.mp4",
  poster_url: null,
  caption: null,
  created_at: "2026-11-19T11:00:00.000Z",
  hype_count: 0,
  comment_count: 0,
  save_count: 0,
  repost_count: 0,
  duration_secs: null,
  trim_start: null,
  trim_end: null,
  profiles: null,
  ...over,
});

describe("a trimmed Shot plays only what its author kept", () => {
  /*
   * A Shot is trimmed by storing two offsets, not by cutting the file —
   * so a player that ignores them shows footage the author removed, which
   * on a Shot is often exactly what they did not want seen.
   */
  it("no trim means the whole clip", () => {
    expect(trimOf({ duration_secs: 30, trim_start: null, trim_end: null })).toEqual({
      start: 0,
      end: 30,
    });
    expect(trimOf({ duration_secs: null, trim_start: null, trim_end: null })).toEqual({
      start: 0,
      end: null,
    });
  });

  it("a stored zero start is a real value, not an absent one", () => {
    expect(trimOf({ duration_secs: 30, trim_start: 0, trim_end: 10 })).toEqual({
      start: 0,
      end: 10,
    });
  });

  it("an end past the clip is clamped rather than trusted", () => {
    expect(trimOf({ duration_secs: 30, trim_start: 2, trim_end: 99 })).toEqual({
      start: 2,
      end: 30,
    });
  });

  it("and bad data plays the whole thing rather than nothing", () => {
    // An end at or before the start is not a trim. Honouring it would
    // leave a Shot that never advances past its first frame.
    expect(trimOf({ duration_secs: 30, trim_start: 10, trim_end: 10 })).toEqual({
      start: 0,
      end: 30,
    });
    expect(trimOf({ duration_secs: 30, trim_start: 20, trim_end: 5 })).toEqual({
      start: 0,
      end: 30,
    });
  });

  it("a negative start is not a start", () => {
    expect(trimOf({ duration_secs: 30, trim_start: -5, trim_end: 10 }).start).toBe(0);
  });

  it("the player seeks to it, and loops back to it rather than past the end", () => {
    /*
     * expo-video loops the WHOLE file, so a Shot trimmed to its first
     * three seconds would run on into the part that was cut.
     */
    const src = body(SCREEN);
    expect(src).toMatch(/if \(trim\.start > 0\) p\.currentTime = trim\.start/);
    // 14 Dec 2026: the same check, now in the loop that also moves the
    // progress line, and the seek moved out to seek() for the compiler.
    expect(src).toMatch(/if \(trim\.end !== null && player\.currentTime >= trim\.end\) seek\(player, trim\.start\)/);
    expect(src).toMatch(/function seek\(player: VideoPlayer, t: number\) \{\s*player\.currentTime = t;/);
  });
});

describe("only the Shot on screen plays", () => {
  it("and only while the tab is on screen", () => {
    /*
     * Two halves. A decoder per off-screen clip is how a phone's video
     * pipeline runs out, and audio from a tab nobody is looking at is
     * worse than no audio — a tab navigator keeps the scene mounted, so
     * a plain effect would not notice the tab being left.
     */
    const src = body(SCREEN);
    expect(src).toMatch(/active=\{index === current && focused\}/);
    expect(src).toMatch(/useFocusEffect\(/);
    expect(src).toMatch(/return \(\) => setFocused\(false\)/);
    // 14 Dec 2026: a tap pauses the Shot on screen, as on the web.
    // 25 Dec 2026: so do the share sheet and a finger on the line.
    expect(src).toMatch(/const running = active && !paused && !shareOpen && !scrubbing && !pinching;/);
    expect(src).toMatch(/if \(running\) player\.play\(\);\s*else player\.pause\(\)/);
  });

  it("the window is small enough that decoders do not stack up", () => {
    const src = body(SCREEN);
    expect(src).toMatch(/windowSize=\{3\}/);
    expect(src).toMatch(/initialNumToRender=\{1\}/);
    expect(src).toMatch(/removeClippedSubviews/);
  });

  it("and a clip counts as current only when it is most of the screen", () => {
    /*
     * At 50% a slow swipe makes two clips viewable at once and both take
     * a turn at being the one playing, which is audible.
     */
    const src = body(SCREEN);
    expect(src).toMatch(/itemVisiblePercentThreshold: 80/);
  });

  it("the viewability handler is stable, because changing it throws", () => {
    // FlatList refuses a changed onViewableItemsChanged mid-list. A lazy
    // useState keeps the identity without reading a ref during render,
    // which react-hooks/refs rejects.
    const src = body(SCREEN);
    expect(src).toMatch(/const \[onViewable\] = useState<Viewable>\(/);
    expect(src, "a ref is read during render again").not.toMatch(/useRef\([\s\S]{0,80}\)\.current/);
  });
});

describe("the reel is paged to the screen, not to a guess", () => {
  it("one page per Shot, measured", () => {
    /*
     * A reel that stops between two clips is the single thing that makes
     * a player feel broken, and a hard-coded page height is wrong on
     * every device but the one it was written on.
     */
    const src = body(SCREEN);
    expect(src).toMatch(/useWindowDimensions\(\)/);
    expect(src).toMatch(/const pageHeight = height - navSpace\(insets\.bottom\)/);
    expect(src).toMatch(/snapToInterval=\{pageHeight\}/);
    expect(src).toMatch(/pagingEnabled/);
    expect(src).toMatch(/getItemLayout=/);
  });

  it("and it pads for its own notch, because this tab has no header", () => {
    // Shots is the one tab with headerShown false; every other scene
    // starts below TopBar, which pads for the notch on their behalf.
    expect(body("apps/mobile/app/(tabs)/_layout.tsx")).toMatch(
      /headerShown: d\.href !== "\/shots"/,
    );
    expect(body(SCREEN)).toMatch(/topInset=\{insets\.top\}/);
  });
});

describe("the ranking and the filters are the website's", () => {
  /*
   * 24 Dec 2026: the phone ranked with feed-rank's shotFeedScore, a
   * different formula from the web's page (which boosts affinity and
   * demotes what you watched, and does not boost follows). It now calls
   * the page's own shotScore, moved to core.
   */
  it("the page's shotScore, from core, not a ranking of the phone's own", () => {
    const src = body(LOAD);
    expect(src).toMatch(/shotScore\(s, now, authorAff, seen\)/);
    expect(src).not.toMatch(/shotFeedScore/);
    expect(code(WEB)).toMatch(/shotScore\(s, now, authorAff, seen\)/);
  });

  const at = "2026-11-19T11:00:00.000Z";
  const now = Date.parse("2026-11-19T12:00:00.000Z");
  const base = { blocked: new Set<string>(), hidden: new Set<string>(), now };

  it("an author you interact with outranks a stranger posted at the same moment", () => {
    const out = rankShots(
      [shot({ id: "stranger", user_id: "s", created_at: at }), shot({ id: "friend", user_id: "f", created_at: at })],
      { ...base, authorAff: { f: 4 } },
    );
    expect(out[0].id).toBe("friend");
  });

  it("a Shot you have watched drops behind one you have not", () => {
    const out = rankShots(
      [shot({ id: "seen", user_id: "a", created_at: at, hype_count: 5 }), shot({ id: "fresh", user_id: "b", created_at: at })],
      { ...base, watched: new Set(["seen"]) },
    );
    expect(out.map((s) => s.id)).toEqual(["fresh", "seen"]);
    expect(WATCHED_PENALTY).toBeGreaterThan(15);
  });

  it("an old Shot a friend rehyped just now is ranked by the rehype, with the boost", () => {
    const old = shot({ id: "old", user_id: "a", created_at: "2026-11-01T00:00:00.000Z" });
    const plain = shot({ id: "plain", user_id: "b", created_at: "2026-11-18T00:00:00.000Z" });
    expect(rankShots([plain, old], base).map((s) => s.id)).toEqual(["plain", "old"]);
    const out = rankShots([plain, { ...old, _rehypedAt: at, _rehypedById: "r" }], base);
    expect(out.map((s) => s.id)).toEqual(["old", "plain"]);
    expect(shotScore({ ...old, created_at: at }, now, {})).toBeGreaterThan(shotScore(plain, now, {}));
  });

  it("the rehype boost decides between a rehype and a Shot posted at that moment", () => {
    const rehyped = { ...shot({ id: "rehyped", user_id: "a", created_at: "2026-11-01T00:00:00.000Z" }), _rehypedAt: at };
    // Two hypes: 6 points, less than the boost (8), more than nothing.
    const posted = shot({ id: "posted", user_id: "b", created_at: at, hype_count: 2 });
    expect(rankShots([posted, rehyped], base).map((s) => s.id)).toEqual(["rehyped", "posted"]);
  });

  it("the Ghost Shared Shot is placed, not left where it ranked", () => {
    const list = ["a", "b", "c", "d", "e", "g"].map((id, i) =>
      shot({ id, user_id: id, created_at: at, hype_count: 20 - i }),
    );
    const without = rankShots(list, base).map((s) => s.id);
    const withGhost = rankShots(list, { ...base, ghostId: "g" }).map((s) => s.id);
    expect(without.indexOf("g")).toBe(5);
    expect(withGhost.indexOf("g")).toBeLessThan(5);
    expect(withGhost).toHaveLength(6);
  });

  it("a blocked or muted author is left out", () => {
    const out = rankShots([shot({ id: "a", user_id: "blocked" }), shot({ id: "b", user_id: "ok" })], {
      blocked: new Set(["blocked"]),
      hidden: new Set(),
    });
    expect(out.map((s) => s.id)).toEqual(["b"]);
  });

  it("a hidden Shot is left out without hiding its author", () => {
    const out = rankShots([shot({ id: "hidden", user_id: "a" }), shot({ id: "kept", user_id: "a" })], {
      blocked: new Set(),
      hidden: new Set(["hidden"]),
    });
    expect(out.map((s) => s.id)).toEqual(["kept"]);
  });

  it("muted ids join the blocked set, as they do on the feed", () => {
    expect(body(LOAD)).toMatch(/for \(const id of quiet\.muted\) blocked\.add\(id\)/);
  });

  it("one author does not take two slots in a row when it can be avoided", () => {
    const out = rankShots(
      [
        shot({ id: "a1", user_id: "a", hype_count: 100 }),
        shot({ id: "a2", user_id: "a", hype_count: 99 }),
        shot({ id: "b1", user_id: "b", hype_count: 10 }),
      ],
      { blocked: new Set(), hidden: new Set() },
    );
    expect(out.map((s) => s.user_id)).toEqual(["a", "b", "a"]);
    expect(out.length, "diversify dropped a Shot").toBe(3);
  });
});

describe("a removed Shot never reaches a reel", () => {
  it("the filter is there, on both clients", () => {
    /*
     * Not an optimisation. The select policy allows `removed_at is null
     * OR user_id = auth.uid() OR is_admin()`, which is right for an
     * author's own archive and wrong for a feed — a Shot taken down by a
     * moderator was still served into its author's reel, and every
     * removed Shot on Hypefy into an admin's.
     */
    expect(code(WEB)).toMatch(/\.is\("removed_at", null\)/);
    expect(body(LOAD)).toMatch(/\.is\("removed_at", null\)/);
  });

  it("and the reason is recorded where someone might remove it", () => {
    expect(read(LOAD)).toMatch(/is_admin\(\)|moderator/);
  });
});

describe("the query is the website's query", () => {
  it("the same window", () => {
    // 80, not 60 — I wrote 60, and the assertion against the web's own
    // page caught it. At 60 the phone's reel would end a third early.
    expect(SHOT_LIMIT).toBe(80);
    expect(code(WEB)).toMatch(/\.limit\(80\)/);
  });

  it("the trim columns are asked for, or a trimmed Shot plays whole", () => {
    for (const column of ["duration_secs", "trim_start", "trim_end"]) {
      expect(SHOT_COLUMNS, `${column} is not asked for`).toMatch(
        new RegExp(`(^|[ ,])${column}[,\\s]`),
      );
      expect(code(WEB), `the web no longer reads ${column}`).toContain(column);
    }
  });

  it("and an embedded profile is read whether it is a row or a list", () => {
    expect(normaliseShot({ id: "a", profiles: { display_name: "Maya" } }).profiles?.display_name).toBe(
      "Maya",
    );
    expect(
      normaliseShot({ id: "a", profiles: [{ display_name: "Maya" }] }).profiles?.display_name,
    ).toBe("Maya");
    expect(normaliseShot({ id: "a", profiles: [] }).profiles).toBeNull();
  });
});

describe("the native module, and the version that protects the installed app", () => {
  it("expo-video is a dependency and a config plugin", () => {
    const pkg = JSON.parse(read("apps/mobile/package.json"));
    expect(pkg.dependencies["expo-video"], "expo-video is not installed").toBeTruthy();
    const app = JSON.parse(read(APP_JSON));
    expect(app.expo.plugins, "expo-video is not a config plugin").toContain("expo-video");
  });

  it("the version moved, so the 1.0.0 app is not handed JS that would crash it", () => {
    /*
     * `runtimeVersion` follows `version`. Without the bump, an update
     * carrying a native import would be served to the binary installed
     * before that module existed — which is a crash on launch, not a
     * missing feature.
     */
    const app = JSON.parse(read(APP_JSON));
    expect(app.expo.runtimeVersion).toEqual({ policy: "appVersion" });
    expect(app.expo.version, "the version is still the pre-native one").not.toBe("1.0.0");
  });

  it("and the screen says why the over-the-air run ended", () => {
    expect(read(SCREEN)).toMatch(/runtimeVersion/);
  });
});

describe("the screen can be reached, and what it does not do", () => {
  it("Shots is a destination in the bar", () => {
    expect(existsSync(SCREEN)).toBe(true);
    expect(read("packages/core/src/navigation.ts")).toMatch(/href: "\/shots"/);
  });

  it("hyping works, and goes through the same shared rules as a post", () => {
    const src = body(SCREEN);
    expect(src).toMatch(/useHype\(shot\.id, shot\.user_id/);
    // 25 Dec 2026: through pressHype, which adds the web's burst and buzz.
    expect(src).toMatch(/onPress=\{pressHype\}/);
    expect(src.slice(src.indexOf("function pressHype"), src.indexOf("taps.answer("))).toMatch(/if \(hype\.pending\) return;[\s\S]*hype\.toggle\(\);\s*\}/);
  });

  it("comments open over the Shot, as the website's do", () => {
    const src = body(SCREEN);
    expect(src).toMatch(/label="Comments"\s*count=\{comments\}\s*onPress=\{\(\) => setTalking\(true\)\}/);
    // As a Shot: without that the screen read post_id and wrote through
    // create_comment, so a Shot's comments never showed (tests/mobile-shot-comments).
    expect(src).toContain("<CommentsSheet sheet={talk} shotId={shot.id} ownerId={shot.user_id} onCount={setComments} />");
  });

  it("every rail button does something, Share included", () => {
    /*
     * 14 Dec 2026: Share was a count with no handler. It now opens the
     * system share sheet with the Shot's link (the web's ShareButton opens
     * its own sheet, not ported). The rail is the web's five plus More.
     * 15 Dec 2026: it now opens the web's Send to sheet (mobile-share-sheet).
     * 18 Dec 2026: More is gone; the rail is the web's five and the sound
     * disc, which opens the sound card (mobile-shot-disc).
     */
    const src = body(SCREEN);
    const rail = src.slice(src.indexOf("<View style={[styles.rail, "), src.indexOf("<SoundCard"));
    expect(rail.length, "the rail block could not be found").toBeGreaterThan(0);
    // 25 Dec 2026: Share and Save answer a hold too (mobile-shot-holds).
    expect([...rail.matchAll(/<RailButton/g)].length).toBe(3);
    expect([...rail.matchAll(/<HoldButton/g)].length).toBe(2);
    expect([...rail.matchAll(/onPress=/g)].length).toBe(4);
    expect(rail).toMatch(/<HoldButton label=\{shares \? `Share, \$\{shares\}` : "Share"\}[^>]*\{\.\.\.quickShare\.press\}[^>]*>\s*<ShareIcon/);
    expect(src).toMatch(/onOpenSheet: \(\) => setShareOpen\(true\)/);
    expect(rail).toMatch(/<SoundDisc track=\{sound\} spinning=\{running\} onPress=\{openCard\} expanded=\{cardOpen\} \/>/);
  });

  it("the author opens their profile, and nothing happens without a username", () => {
    const src = body(SCREEN);
    expect(src).toMatch(/pathname: "\/u\/\[username\]"/);
    expect(src).toMatch(/disabled=\{!profile\?\.username\}/);
  });

  it("the three states are said out loud, and empty is not blank", () => {
    const src = body(SCREEN);
    expect(src).toMatch(/ActivityIndicator/);
    expect(src).toMatch(/Could not load Shots/);
    expect(src).toMatch(/\{error\}/);
    // 25 Dec 2026: the web's own empty reel now (tests/mobile-shot-ends).
    expect(src).toMatch(/if \(shots\.length === 0 \|\| \(noMore && shown\.length === 0\)\) \{[\s\S]{0,160}<EmptyReel \/>/);
  });

  // 24 Dec 2026: the list of what the reel lacked (Ghost Share, the seen
  // penalty, affinity) is gone because all three are ported; the driven
  // tests in "loadShots reads what the web's page reads" stand in for it.
  it("the reel's comment no longer claims anything is missing", () => {
    expect(read(LOAD)).not.toMatch(/What the web has and this does not/);
  });
});

describe("loadShots reads what the web's page reads", () => {
  type Call = { table: string; ops: [string, unknown[]][] };
  function fake(answers: {
    shots?: Record<string, unknown>[];
    rehypes?: unknown;
    ghost?: string | null;
    ghostRow?: Record<string, unknown> | null;
    views?: { shot_id: string }[];
    viewsError?: boolean;
    affinity?: unknown;
  }) {
    const calls: Call[] = [];
    const rpcs: [string, unknown][] = [];
    const client = {
      from(table: string) {
        const call: Call = { table, ops: [] };
        calls.push(call);
        const done = () => {
          if (table === "shot_views")
            return answers.viewsError
              ? { data: null, error: { message: "refused" } }
              : { data: answers.views ?? [], error: null };
          return { data: answers.shots ?? [], error: null };
        };
        const b: Record<string, unknown> = {
          then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) =>
            Promise.resolve(done()).then(ok, no),
          maybeSingle: () => Promise.resolve({ data: answers.ghostRow ?? null, error: null }),
        };
        for (const op of ["select", "eq", "is", "order", "limit", "in"]) {
          b[op] = (...args: unknown[]) => {
            call.ops.push([op, args]);
            return b;
          };
        }
        return b;
      },
      rpc(fn: string, args?: unknown) {
        rpcs.push([fn, args]);
        const data =
          fn === "get_affinity"
            ? (answers.affinity ?? null)
            : fn === "followed_shot_rehypes"
              ? (answers.rehypes ?? [])
              : fn === "claim_ghost_share"
                ? (answers.ghost ?? null)
                : fn === "feed_exclusions"
                  ? null
                  : [];
        return Promise.resolve({ data, error: null });
      },
    };
    return { client, calls, rpcs };
  }
  const row = (id: string, user_id: string, extra: Record<string, unknown> = {}) => ({
    ...shot({ id, user_id }),
    profiles: [{ id: user_id }],
    ...extra,
  });

  it("asks for affinity, friends' rehypes and a Ghost Share with the page's arguments", async () => {
    const f = fake({});
    await loadShots(f.client as never, "me");
    const args = Object.fromEntries(f.rpcs);
    expect(args.get_affinity).toEqual({ p_lookback_days: 60 });
    expect(args.followed_shot_rehypes).toEqual({ p_limit: 20 });
    expect(args.claim_ghost_share).toEqual({ p_kind: "shot" });
  });

  it("reads your shot_views for exactly the candidates, and demotes them", async () => {
    const f = fake({
      shots: [row("seen", "a", { hype_count: 5 }), row("fresh", "b")],
      views: [{ shot_id: "seen" }],
    });
    const out = await loadShots(f.client as never, "me");
    const views = f.calls.find((c) => c.table === "shot_views");
    expect(views?.ops).toContainEqual(["eq", ["viewer_id", "me"]]);
    expect(views?.ops).toContainEqual(["in", ["shot_id", ["seen", "fresh"]]]);
    expect(out.map((s) => s.id)).toEqual(["fresh", "seen"]);
  });

  it("a refused shot_views read still gives a reel", async () => {
    const f = fake({ shots: [row("a", "a")], viewsError: true });
    expect((await loadShots(f.client as never, "me")).map((s) => s.id)).toEqual(["a"]);
  });

  it("a friend's rehype labels the row already in the window, keeping its song", async () => {
    const f = fake({
      shots: [row("x", "a", { track: { id: "t" } })],
      rehypes: [{ rehyped_at: "2026-11-19T11:00:00.000Z", rehyper_id: "r", shot: { id: "x", user_id: "a" } }],
    });
    const out = await loadShots(f.client as never, "me");
    expect(out).toHaveLength(1);
    expect(out[0]._rehypedById).toBe("r");
    expect(out[0].track).toEqual({ id: "t" });
  });

  it("a rehyped Shot outside the window joins the reel", async () => {
    const f = fake({
      shots: [row("x", "a")],
      rehypes: [{ rehyped_at: "2026-11-19T11:00:00.000Z", rehyper_id: "r", shot: { id: "y", user_id: "b", created_at: "2026-10-01T00:00:00.000Z", profiles: { id: "b" } } }],
    });
    const out = await loadShots(f.client as never, "me");
    expect(out.map((s) => s.id).sort()).toEqual(["x", "y"]);
    expect(out.find((s) => s.id === "y")?.profiles).toEqual({ id: "b" });
  });

  it("a Ghost Shared Shot outside the window is fetched by id, live only", async () => {
    const f = fake({ shots: [row("x", "a")], ghost: "g", ghostRow: row("g", "b") });
    const out = await loadShots(f.client as never, "me");
    expect(out.map((s) => s.id)).toContain("g");
    const fetch = f.calls.find((c) => c.ops.some(([op, a]) => op === "eq" && a[0] === "id"));
    expect(fetch?.ops).toContainEqual(["eq", ["id", "g"]]);
    expect(fetch?.ops).toContainEqual(["is", ["removed_at", null]]);
  });

  it("affinity's authors reach the score", async () => {
    const f = fake({
      shots: [row("s", "stranger"), row("f", "friend")],
      affinity: { authors: { friend: 5 } },
    });
    expect((await loadShots(f.client as never, "me"))[0].id).toBe("f");
  });
});
