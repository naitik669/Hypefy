import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { SEARCH_CATEGORIES } from "../packages/core/src/search-run";
import {
  buildSections,
  resultCount,
  suggestionTerm,
  SEARCH_TABS,
  GRID_COLUMNS,
  type SearchRow,
} from "../apps/mobile/src/search/rows";
import {
  search,
  suggestions,
  topicCards,
  loadSearchViewer,
  toggleTagFollow,
  NO_RESULTS,
  SHOT_LIMIT,
  SUGGESTION_LIMIT,
  TOPIC_LIMIT,
  type SearchResults,
} from "../apps/mobile/src/search/load";

/**
 * Search on the phone, against the web's /search page (15 Dec parity pass).
 *
 * What the web's page does that the phone did not: Shots, tags carved from
 * the posts, "did you mean", the topic cards and Browse grid before typing,
 * following a tag, the Top / People / Posts / Shots / Tags pills, and
 * dropping blocked accounts from every section. The loaders take their
 * client as an argument, so they are driven here; only the screen's words,
 * sizes and wiring are read as source.
 */

const WEB = "src/app/(app)/search/page.tsx";
const WEB_DISCOVERY = "src/components/search/SearchDiscovery.tsx";
const WEB_BAR = "src/components/ui/SearchBar.tsx";
const SCREEN = "apps/mobile/app/search.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Block comments first, then JSX comments, then line comments (the order matters). */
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

type Call = { fn: string; args: Record<string, unknown> | undefined };

function rpcStub(answers: Record<string, { data?: unknown; error?: unknown }> = {}) {
  const calls: Call[] = [];
  const client = {
    rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args });
      const answer = answers[fn] ?? { data: [], error: null };
      const result = { data: answer.data === undefined ? [] : answer.data, error: answer.error ?? null };
      return {
        select: () => Promise.resolve(result),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
      };
    },
  };
  return { client, calls };
}

const person = (id: string) => ({
  id,
  display_name: `Name ${id}`,
  username: id,
  avatar_hue: 200,
  avatar_url: null,
  is_verified: false,
});
const post = (id: string, user_id = "u", hashtags: string[] = []) => ({
  id,
  caption: "hello",
  hashtags,
  image_url: null,
  image_urls: null,
  aspect_ratio: null,
  created_at: "2026-12-15T00:00:00.000Z",
  user_id,
  hype_count: 0,
  comment_count: 0,
  profiles: null,
});
const shot = (id: string, user_id = "u") => ({ id, user_id, media_url: "m", poster_url: null, caption: null });

describe("search asks what the web asks, and keeps what the web keeps", () => {
  it("Shots come back, at the web's limit", async () => {
    const { client, calls } = rpcStub({ search_shots: { data: [shot("s1")] } });
    const out = await search(client as never, "art");
    expect(calls.find((c) => c.fn === "search_shots")?.args).toEqual({ p_q: "art", p_limit: SHOT_LIMIT });
    expect(SHOT_LIMIT).toBe(18);
    expect(code(WEB)).toMatch(/search_shots", \{ p_q: trimmed, p_limit: 18 \}/);
    expect(out.shots.map((s) => s.id)).toEqual(["s1"]);
  });

  it("@ does not ask for Shots", async () => {
    const { client, calls } = rpcStub();
    await search(client as never, "@maya");
    expect(calls.map((c) => c.fn)).toEqual(["search_people"]);
  });

  it("a blocked account is dropped from every section", async () => {
    const { client } = rpcStub({
      search_people: { data: [person("bad"), person("ok")] },
      search_shots: { data: [shot("s1", "bad"), shot("s2", "ok")] },
      search_posts: { data: [post("p1", "bad", ["art"]), post("p2", "ok")] },
    });
    const out = await search(client as never, "art", new Set(["bad"]));
    expect(out.people.map((p) => p.id)).toEqual(["ok"]);
    expect(out.shots.map((s) => s.id)).toEqual(["s2"]);
    expect(out.posts.map((p) => p.id)).toEqual(["p2"]);
    // And a blocked author's tags do not surface either: tags come from the kept posts.
    expect(out.tags).toEqual([]);
  });

  it("only Shots failing still shows people and posts", async () => {
    const { client } = rpcStub({
      search_people: { data: [person("a")] },
      search_shots: { error: { message: "boom" } },
      search_posts: { data: [post("p")] },
    });
    const out = await search(client as never, "maya");
    expect(out.failed).toBe(false);
    expect(out.shots).toEqual([]);
    expect(out.people).toHaveLength(1);
    expect(out.posts).toHaveLength(1);
  });

  it("Shots alone answering is not a failed search", async () => {
    const { client } = rpcStub({
      search_people: { error: { message: "boom" } },
      search_shots: { data: [shot("s1")] },
      search_posts: { error: { message: "boom" } },
    });
    const out = await search(client as never, "maya");
    expect(out.failed).toBe(false);
    expect(out.shots.map((s) => s.id)).toEqual(["s1"]);
  });

  it("a plain search offers the tags containing its words, a #search every tag, an @search none", async () => {
    const rows = [post("1", "u", ["art", "Artwork", "food"]), post("2", "u", ["#art"])];
    const plain = await search(rpcStub({ search_posts: { data: rows } }).client as never, "Art");
    expect(plain.tags).toEqual([
      { tag: "art", count: 2 },
      { tag: "artwork", count: 1 },
    ]);
    const tagged = await search(rpcStub({ search_posts: { data: rows } }).client as never, "#art");
    expect(tagged.tags.map((t) => t.tag).sort()).toEqual(["art", "artwork", "food"]);
    const user = await search(rpcStub({ search_posts: { data: rows } }).client as never, "@art");
    expect(user.tags).toEqual([]);
  });
});

describe("did you mean", () => {
  it("asks search_suggestions with the trimmed box, at the web's 3", async () => {
    const { client, calls } = rpcStub({ search_suggestions: { data: [{ term: "maya", kind: "user", extra: 1 }] } });
    const out = await suggestions(client as never, "  mya ");
    expect(calls).toEqual([{ fn: "search_suggestions", args: { p_q: "mya", p_limit: SUGGESTION_LIMIT } }]);
    expect(SUGGESTION_LIMIT).toBe(3);
    expect(out).toEqual([{ term: "maya", kind: "user" }]);
  });

  it("an empty box asks nothing", async () => {
    const { client, calls } = rpcStub();
    expect(await suggestions(client as never, "  ")).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("a suggestion that cannot be read is no suggestion, and is logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = rpcStub({ search_suggestions: { data: null, error: { message: "boom" } } });
    expect(await suggestions(client as never, "mya")).toEqual([]);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("a tag suggestion is searched as #tag, a person as typed", () => {
    expect(suggestionTerm({ term: "art", kind: "tag" })).toBe("#art");
    expect(suggestionTerm({ term: "maya", kind: "user" })).toBe("maya");
  });

  it("shown only under three results, as on the web", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/suggested\.length > 0 && count < 3/);
    expect(code(WEB)).toMatch(/suggestions\.length > 0 && resultCount < 3/);
    expect(src).toMatch(/Did you mean/);
    const full: SearchResults = {
      ...NO_RESULTS,
      people: [person("a")],
      posts: [post("p")],
      shots: [shot("s")],
      tags: [{ tag: "x", count: 1 }],
    };
    expect(resultCount(full)).toBe(4);
  });
});

describe("before anything is typed", () => {
  it("the topic cards are get_topic_cards at the web's 12", async () => {
    const card = { tag: "art", post_count: 3, recent_count: 1, cover_url: null };
    const { client, calls } = rpcStub({ get_topic_cards: { data: [card] } });
    expect(await topicCards(client as never)).toEqual([card]);
    expect(calls).toEqual([{ fn: "get_topic_cards", args: { p_limit: TOPIC_LIMIT } }]);
    expect(TOPIC_LIMIT).toBe(12);
    expect(code(WEB_DISCOVERY)).toMatch(/get_topic_cards", \{ p_limit: 12 \}/);
  });

  it("no topics when they cannot be read, rather than a broken row", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = rpcStub({ get_topic_cards: { data: null, error: { message: "boom" } } });
    expect(await topicCards(client as never)).toEqual([]);
    log.mockRestore();
  });

  it("Browse is core's categories, the web's list", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/SEARCH_CATEGORIES\.map/);
    expect(src).toMatch(/onSearch\(c\.toLowerCase\(\)\)/);
    expect(read(WEB_DISCOVERY)).toMatch(/SEARCH_CATEGORIES/);
    expect(SEARCH_CATEGORIES.length).toBe(10);
  });

  it("a topic card is the web's 162 by 132, and a Browse cell its 52 high", () => {
    const src = read(SCREEN);
    const topic = styleBlock(src, "topic");
    expect(topic).toMatch(/width: 162/);
    expect(topic).toMatch(/height: 132/);
    expect(read(WEB_DISCOVERY)).toMatch(/h-\[132px\] w-\[162px\]/);
    expect(styleBlock(src, "browseCell")).toMatch(/height: 52/);
  });
});

describe("the viewer's tags and blocks", () => {
  function tableStub(answers: Record<string, { data: unknown; error: unknown }>) {
    const asked: string[] = [];
    const client = {
      from(table: string) {
        return {
          select(columns: string) {
            return {
              eq(column: string, value: string) {
                asked.push(`${table}.${columns} ${column}=${value}`);
                return Promise.resolve(answers[table]);
              },
            };
          },
        };
      },
    };
    return { client, asked };
  }

  it("reads the follows and the blocks for this person", async () => {
    const { client, asked } = tableStub({
      hashtag_follows: { data: [{ tag: "art" }], error: null },
      blocked_users: { data: [{ blocked_id: "bad" }], error: null },
    });
    const out = await loadSearchViewer(client as never, "me");
    expect(asked.sort()).toEqual(["blocked_users.blocked_id blocker_id=me", "hashtag_follows.tag user_id=me"]);
    expect([...out.followedTags]).toEqual(["art"]);
    expect([...out.blocked]).toEqual(["bad"]);
  });

  it("a part that cannot be read is empty, not a broken search", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = tableStub({
      hashtag_follows: { data: null, error: { message: "boom" } },
      blocked_users: { data: [{ blocked_id: "bad" }], error: null },
    });
    const out = await loadSearchViewer(client as never, "me");
    expect(out.followedTags.size).toBe(0);
    expect([...out.blocked]).toEqual(["bad"]);
    log.mockRestore();
  });

  it("the screen hands the blocks to every search", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/blocked\.current = viewer\.blocked/);
    expect(src).toMatch(/search\(supabase as never, q, blocked\.current\)/);
  });
});

describe("following a tag", () => {
  it("is toggle_hashtag_follow with the bare, lower-case tag", async () => {
    const { client, calls } = rpcStub();
    expect(await toggleTagFollow(client as never, "#ArT")).toEqual({ ok: true });
    expect(calls).toEqual([{ fn: "toggle_hashtag_follow", args: { p_tag: "art" } }]);
  });

  it("a failure says the web's words", async () => {
    const { client } = rpcStub({ toggle_hashtag_follow: { error: { message: "boom" } } });
    expect(await toggleTagFollow(client as never, "art")).toEqual({ error: "Couldn't update that topic" });
    expect(code(WEB)).toMatch(/Couldn't update that topic/);
  });

  it("the screen flips at once and flips back when it fails", () => {
    const src = code(SCREEN);
    const fn = src.slice(src.indexOf("async function flipTag"), src.indexOf("const sections"));
    expect(fn).toMatch(/flip\(!was\);\s*const res = await toggleTagFollow/);
    expect(fn).toMatch(/if \("error" in res\) \{\s*flip\(was\);/);
    expect(fn).toMatch(/Following #\$\{t\} — more of it in your feed/);
  });

  it("the button shows only to someone signed in, Follow lime and Following outlined", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/\{viewerId \? \(\s*<Pressable/);
    expect(styleBlock(read(SCREEN), "followOff")).toMatch(/palette\.accent/);
    expect(styleBlock(read(SCREEN), "followOn")).toMatch(/borderWidth: 1/);
  });
});

describe("the results, in the web's order and on the web's pills", () => {
  const all: SearchResults = {
    ...NO_RESULTS,
    tags: [{ tag: "art", count: 2 }],
    people: [person("a")],
    shots: [shot("s1"), shot("s2"), shot("s3"), shot("s4")],
    posts: [post("p1"), post("p2")],
  };
  const kinds = (rows: SearchRow[]) => rows.map((r) => (r.kind === "heading" ? r.label : r.kind));

  it("Top is Tags, People, Shots, Posts", () => {
    expect(kinds(buildSections(all))).toEqual([
      "Tags",
      "tag",
      "People",
      "person",
      "Shots",
      "shots",
      "shots",
      "Posts",
      "posts",
    ]);
  });

  it("each pill shows its own section only", () => {
    expect(kinds(buildSections(all, "Tags"))).toEqual(["Tags", "tag"]);
    expect(kinds(buildSections(all, "People"))).toEqual(["People", "person"]);
    expect(kinds(buildSections(all, "Shots"))).toEqual(["Shots", "shots", "shots"]);
    expect(kinds(buildSections(all, "Posts"))).toEqual(["Posts", "posts"]);
  });

  it("the grids are three across, the last row short", () => {
    expect(GRID_COLUMNS).toBe(3);
    const rows = buildSections(all, "Shots").filter((r) => r.kind === "shots");
    expect(rows.map((r) => (r.kind === "shots" ? r.shots.map((s) => s.id) : []))).toEqual([
      ["s1", "s2", "s3"],
      ["s4"],
    ]);
  });

  it("the pills are the web's, in its order", () => {
    expect([...SEARCH_TABS]).toEqual(["Top", "People", "Posts", "Shots", "Tags"]);
    expect(code(WEB)).toMatch(/options=\{\["Top", "People", "Posts", "Shots", "Tags"\]\}/);
  });

  it("the pills show only once something is typed", () => {
    expect(code(SCREEN)).toMatch(/\{typed \? <Pills tab=\{tab\} onChange=\{setTab\} \/> : null\}/);
  });

  it("a #search moves off People, which it never asks", () => {
    expect(code(SCREEN)).toMatch(/found\.scope\.kind === "tag"\) setTab\(\(t\) => \(t === "People" \? "Posts" : t\)\)/);
  });
});

describe("the screen looks like the web's", () => {
  it("the bar's placeholder and debounce are the web's", () => {
    const src = read(SCREEN);
    expect(src).toMatch(/placeholder="Search people, posts, Shots, #tags"/);
    expect(read(WEB)).toMatch(/Search people, posts, Shots, #tags/);
    expect(src).toMatch(/const DEBOUNCE_MS = 350;/);
    expect(read(WEB)).toMatch(/const SEARCH_DEBOUNCE_MS = 350;/);
  });

  it("the field is h-11 rounded-2xl with a clear button once there is text", () => {
    const field = styleBlock(read(SCREEN), "field");
    expect(field).toMatch(/height: 44/);
    expect(field).toMatch(/borderRadius: 16/);
    expect(read(WEB_BAR)).toMatch(/h-11 items-center gap-2 rounded-2xl/);
    expect(code(SCREEN)).toMatch(/\{query \? \(\s*<Pressable\s+accessibilityRole="button"\s+accessibilityLabel="Clear search"/);
  });

  it("the chosen pill is lime with dark ink, the rest surface and muted", () => {
    const src = read(SCREEN);
    expect(styleBlock(src, "pillOn")).toMatch(/palette\.accent/);
    expect(styleBlock(src, "pillTextOn")).toMatch(/palette\.accentInk/);
    expect(styleBlock(src, "pillOff")).toMatch(/palette\.surface/);
    expect(styleBlock(src, "pillTextOff")).toMatch(/palette\.muted/);
  });

  it("a person row shows the follower count beside the handle", () => {
    expect(code(SCREEN)).toMatch(/follower\$\{followers === 1 \? "" : "s"\}/);
    expect(code(SCREEN)).toMatch(/size=\{44\}/);
  });

  it("post tiles are square and rounded-2xl, Shot tiles 9:16 and rounded-xl", () => {
    const src = read(SCREEN);
    expect(styleBlock(src, "postTile")).toMatch(/aspectRatio: 1,/);
    expect(styleBlock(src, "postTile")).toMatch(/borderRadius: 16/);
    expect(styleBlock(src, "shotTile")).toMatch(/aspectRatio: 9 \/ 16/);
    expect(styleBlock(src, "shotTile")).toMatch(/borderRadius: 12/);
  });

  it("a Shot tile opens the reel at that Shot", () => {
    expect(code(SCREEN)).toMatch(/router\.push\(\{ pathname: "\/shots", params: \{ start: shot\.id \} \}\)/);
  });

  it("Try again runs the same search again", () => {
    const src = code(SCREEN);
    expect(src).toMatch(/onPress=\{\(\) => void ask\(query\)\}[\s\S]{0,80}Try again/);
  });
});
