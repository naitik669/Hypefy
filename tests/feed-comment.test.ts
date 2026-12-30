import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FEED_COMMENT_SPREAD,
  fetchFeedComments,
  pickFeedComments,
  type FeedCommentDb,
  type FeedCommentRow,
} from "@hypefy/core/feed-comment";

/** The one comment shown under a post in the feed (his note 7). */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const row = (over: Partial<FeedCommentRow> & { id: string }): FeedCommentRow => ({
  postId: "p1",
  userId: `u-${over.id}`,
  body: "nice one",
  hypeCount: 0,
  createdAt: "2026-12-30T09:00:00Z",
  name: "Someone",
  username: null,
  avatarHue: null,
  avatarSrc: null,
  verified: false,
  ...over,
});

describe("which comment the feed shows", () => {
  it("someone you follow beats a stranger, however hyped the stranger is", () => {
    const got = pickFeedComments(
      [row({ id: "a", userId: "stranger", hypeCount: 400 }), row({ id: "b", userId: "nia" })],
      new Set(["nia"]),
      "me",
    );
    expect(got.get("p1")?.id).toBe("b");
    expect(got.get("p1")?.followed).toBe(true);
  });

  it("with nobody you follow on it, the most hyped one", () => {
    const got = pickFeedComments(
      [row({ id: "a", hypeCount: 3 }), row({ id: "b", hypeCount: 41 }), row({ id: "c", hypeCount: 12 })],
      new Set(),
      "me",
    );
    expect(got.get("p1")?.id).toBe("b");
    expect(got.get("p1")?.followed).toBe(false);
  });

  it("between two you follow, the more hyped, then the newer", () => {
    const follows = new Set(["nia", "leo"]);
    expect(
      pickFeedComments(
        [row({ id: "a", userId: "nia", hypeCount: 2 }), row({ id: "b", userId: "leo", hypeCount: 9 })],
        follows,
        "me",
      ).get("p1")?.id,
    ).toBe("b");
    expect(
      pickFeedComments(
        [
          row({ id: "a", userId: "nia", createdAt: "2026-12-29T09:00:00Z" }),
          row({ id: "b", userId: "leo", createdAt: "2026-12-30T09:00:00Z" }),
        ],
        follows,
        "me",
      ).get("p1")?.id,
    ).toBe("b");
  });

  it("never your own comment: you wrote it, so it says nothing about the post", () => {
    const got = pickFeedComments([row({ id: "a", userId: "me", hypeCount: 99 })], new Set(["me"]), "me");
    expect(got.size).toBe(0);
  });

  it("nor an empty one, so a picture-only comment never shows as a blank row", () => {
    expect(pickFeedComments([row({ id: "a", body: "   " })], new Set(), "me").size).toBe(0);
  });

  it("one for each post, not one for the page", () => {
    const got = pickFeedComments(
      [row({ id: "a", postId: "p1" }), row({ id: "b", postId: "p2", hypeCount: 5 }), row({ id: "c", postId: "p2" })],
      new Set(),
      "me",
    );
    expect([...got.keys()].sort()).toEqual(["p1", "p2"]);
    expect(got.get("p2")?.id).toBe("b");
  });
});

/** A client that records what was asked and answers with rows. */
function fakeDb(answers: Record<string, unknown>[][]) {
  const asked: { table: string; filters: string[]; order?: string; limit?: number }[] = [];
  let turn = 0;
  const db = {
    from(table: string) {
      const seen: { table: string; filters: string[]; order?: string; limit?: number } = { table, filters: [] };
      asked.push(seen);
      const q = {
        select: () => q,
        in: (col: string, values: readonly string[]) => {
          seen.filters.push(`in:${col}=${values.join("|")}`);
          return q;
        },
        is: (col: string) => {
          seen.filters.push(`is:${col}`);
          return q;
        },
        order: (col: string, opts: { ascending: boolean }) => {
          seen.order = `${col}:${opts.ascending ? "asc" : "desc"}`;
          return q;
        },
        limit: (n: number) => {
          seen.limit = n;
          return Promise.resolve({ data: answers[turn++] ?? [], error: null });
        },
      };
      return q as never;
    },
  };
  return { db: db as unknown as FeedCommentDb, asked };
}

const raw = (over: Record<string, unknown>) => ({
  id: "c1",
  post_id: "p1",
  user_id: "nia",
  body: "this is the one",
  hype_count: 4,
  created_at: "2026-12-30T09:00:00Z",
  profiles: { display_name: "Nia", username: "nia", avatar_hue: 200, avatar_url: null, is_verified: true },
  ...over,
});

describe("how it is read", () => {
  it("two queries for the whole page, whatever the page holds", async () => {
    const { db, asked } = fakeDb([[raw({})], [raw({ id: "c2", user_id: "stranger", hype_count: 99 })]]);
    await fetchFeedComments(db, ["p1", "p2", "p3"], ["nia"], "me");
    expect(asked).toHaveLength(2);
    for (const q of asked) {
      expect(q.table).toBe("comments");
      expect(q.filters).toContain("in:post_id=p1|p2|p3");
      // A removed comment, and a reply, are not the line.
      expect(q.filters).toContain("is:deleted_at");
      expect(q.filters).toContain("is:parent_id");
      expect(q.limit).toBe(3 * FEED_COMMENT_SPREAD);
    }
    expect(asked[0].filters).toContain("in:user_id=nia");
    expect(asked[0].order).toBe("created_at:desc");
    expect(asked[1].order).toBe("hype_count:desc");
  });

  it("reads the profile out of the row, and keeps the badge", async () => {
    // With nobody followed only the hyped query runs, so it is answered first.
    const { db } = fakeDb([[raw({})]]);
    const got = await fetchFeedComments(db, ["p1"], [], "me");
    expect(got.get("p1")).toMatchObject({ name: "Nia", username: "nia", verified: true, hypeCount: 4, avatarHue: 200 });
  });

  it("asks nobody when you follow nobody, and nothing at all with no posts", async () => {
    const { db, asked } = fakeDb([[raw({})]]);
    await fetchFeedComments(db, ["p1"], [], "me");
    expect(asked).toHaveLength(1);
    const empty = fakeDb([]);
    expect((await fetchFeedComments(empty.db, [], ["nia"], "me")).size).toBe(0);
    expect(empty.asked).toHaveLength(0);
  });

  it("a query that fails is no line, not a broken card", async () => {
    const db = {
      from: () => {
        const q: Record<string, unknown> = {};
        for (const k of ["select", "in", "is", "order"]) q[k] = () => q;
        q.limit = () => Promise.resolve({ data: null, error: { message: "nope" } });
        return q as never;
      },
    } as unknown as FeedCommentDb;
    expect((await fetchFeedComments(db, ["p1"], ["nia"], "me")).size).toBe(0);
  });

  it("a read that throws or rejects is no line either", async () => {
    // CI caught this as an unhandled rejection: a client whose builder is not
    // what we expect threw while the chain was being built, which escaped the
    // hook on both clients and failed the whole run. A card without a line
    // draws as it did before, so nothing here is worth a rejection.
    const thrower = {
      from: () => {
        throw new TypeError("db.from(...).select(...).in is not a function");
      },
    } as unknown as FeedCommentDb;
    expect((await fetchFeedComments(thrower, ["p1"], ["nia"], "me")).size).toBe(0);

    const rejecter = {
      from: () => {
        const q: Record<string, unknown> = {};
        for (const k of ["select", "in", "is", "order"]) q[k] = () => q;
        q.limit = () => Promise.reject(new Error("socket closed"));
        return q as never;
      },
    } as unknown as FeedCommentDb;
    expect((await fetchFeedComments(rejecter, ["p1"], ["nia"], "me")).size).toBe(0);
  });
});

describe("where it is shown", () => {
  const WEB = code("src/components/feed/FeedCard.tsx");
  const PHONE = code("apps/mobile/src/feed/FeedCard.tsx");

  it("under the post on both clients, and it opens the comments", () => {
    expect(WEB).toContain("{topComment && <CommentLine comment={topComment} onOpen={openComments} />}");
    expect(PHONE).toContain("<CommentLine comment={topComment} onOpen={() => setTalkOpen(true)} />");
  });

  it("read once for the page, by the list", () => {
    expect(code("src/components/feed/FeedList.tsx")).toContain("const topComments = useFeedComments(");
    expect(code("apps/mobile/app/(tabs)/home.tsx")).toContain(
      "const topComments = useFeedComments(rowIds, following, viewerId);",
    );
  });

  it("the row says who said it and how hyped it is, on a quiet dark line", () => {
    for (const src of [code("src/components/feed/CommentLine.tsx"), code("apps/mobile/src/feed/CommentLine.tsx")]) {
      expect(src).toContain("#171717");
      expect(src).toContain("comment.hypeCount > 0");
      expect(src).toContain("size={26}");
      expect(src).toContain("`Comments: ${comment.name} said ${comment.body}`");
    }
  });
});

describe("a card on its own", () => {
  it("shows no line: on a post's own page the comments are already below it", () => {
    const page = code("src/app/(app)/p/[postId]/page.tsx");
    expect(page).not.toContain("topComment=");
  });
});

afterEach(() => vi.restoreAllMocks());
