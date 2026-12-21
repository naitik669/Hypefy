import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { SHOW_ARCHIVE_DAYS } from "@hypefy/core/show-media";
import {
  COLLAB_FOLLOWING_COLUMNS,
  COLLAB_MEMBER_COLUMNS,
  COLLAB_ROW_COLUMNS,
  COLLAB_SHOW_COLUMNS,
  SHOWS_WORDS,
  YOUR_SHOW_COLUMNS,
  archiveNote,
  createCollab,
  inviteToCollab,
  joinCollab,
  leaveCollab,
  loadCollab,
  loadYourShows,
  offerable,
  timeLeft,
  type CollabPerson,
  type ShowsClient,
} from "../apps/mobile/src/shows/mine";

/**
 * Your Shows and one shared Show on the phone (21 Dec 2026): the web's
 * /shows and /shows/collab/[collabId]. Reads and writes driven; screens read.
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
const flat = (s: string) => s.replace(/\s+/g, " ");
const WEB_SHOWS = flat(readFileSync("src/app/(app)/shows/page.tsx", "utf8"));
const WEB_COLLAB_PAGE = flat(readFileSync("src/app/(app)/shows/collab/[collabId]/page.tsx", "utf8"));
const WEB_VIEW = flat(readFileSync("src/components/shows/CollabView.tsx", "utf8"));
const WEB_NEW = flat(readFileSync("src/components/shows/NewCollabButton.tsx", "utf8"));

type Reply = { data: unknown; error: unknown };
function fake(replies: Record<string, Reply[]> = {}, rpcReply: Reply = { data: null, error: null }) {
  const steps: string[] = [];
  const rpcs: [string, Record<string, unknown>][] = [];
  const chain = (table: string) => {
    const take = () => Promise.resolve(replies[table]?.shift() ?? { data: null, error: null });
    const c = {
      select: (s: string) => (steps.push(`${table} select ${s}`), c),
      eq: (k: string, v: string) => (steps.push(`${table} ${k}=${v}`), c),
      order: (k: string, o: { ascending: boolean }) => (steps.push(`${table} order ${k} ${o.ascending}`), c),
      limit: (n: number) => (steps.push(`${table} limit ${n}`), c),
      maybeSingle: () => take(),
      then: (ok: (r: Reply) => unknown, bad?: (e: unknown) => unknown) => take().then(ok, bad),
    };
    return c;
  };
  const client = {
    from: chain,
    rpc: (fn: string, args: Record<string, unknown>) => (rpcs.push([fn, args]), Promise.resolve(rpcReply)),
  };
  return { client: client as unknown as ShowsClient, steps, rpcs };
}

describe("Your Shows", () => {
  it("asks what the web page asks", async () => {
    const f = fake();
    await loadYourShows(f.client, "me");
    expect(f.steps).toEqual([
      `show_collab_members select ${COLLAB_ROW_COLUMNS}`,
      "show_collab_members user_id=me",
      "show_collab_members limit 40",
      `shows select ${YOUR_SHOW_COLUMNS}`,
      "shows user_id=me",
      "shows order created_at false",
      "shows limit 200",
    ]);
    expect(WEB_SHOWS).toContain(`.select("${COLLAB_ROW_COLUMNS}") .eq("user_id", user.id) .limit(40)`);
    expect(WEB_SHOWS).toContain(`.select("${YOUR_SHOW_COLUMNS}") .eq("user_id", user.id) .order("created_at", { ascending: false }) .limit(200)`);
  });

  it("splits up-now from the archive at now, and reads invitations from joined_at", async () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    const f = fake({
      show_collab_members: [
        {
          data: [
            { joined_at: "2026-12-01", collab: { id: "c1", title: "Goa" } },
            { joined_at: null, collab: [{ id: "c2", title: "Trip" }] },
            { joined_at: null, collab: null },
          ],
          error: null,
        },
      ],
      shows: [
        {
          data: [
            { id: "a", expires_at: "2026-12-21T13:00:00.000Z" },
            { id: "b", expires_at: "2026-12-21T12:00:00.000Z" },
            { id: "c", expires_at: "2026-12-20T00:00:00.000Z" },
          ],
          error: null,
        },
      ],
    });
    const got = await loadYourShows(f.client, "me", now);
    expect(got.collabs).toEqual([
      { id: "c1", title: "Goa", joined: true },
      { id: "c2", title: "Trip", joined: false },
    ]);
    expect(got.live.map((s) => s.id)).toEqual(["a"]);
    expect(got.archive.map((s) => s.id)).toEqual(["b", "c"]);
  });

  it("time left is the web's", () => {
    const now = Date.parse("2026-12-21T12:00:00Z");
    expect(timeLeft("2026-12-21T12:18:30Z", now)).toBe("18m left");
    expect(timeLeft("2026-12-21T16:30:00Z", now)).toBe("4h left");
    expect(timeLeft("2026-12-21T11:00:00Z", now)).toBe("gone");
    expect(archiveNote(SHOW_ARCHIVE_DAYS)).toBe(`Only you can see these. They go for good ${SHOW_ARCHIVE_DAYS} days after they end, unless a Showcase holds them.`);
    expect(WEB_SHOWS).toContain("Only you can see these. They go for good {SHOW_ARCHIVE_DAYS} days after they end, unless a Showcase holds them.");
  });
});

describe("one shared Show", () => {
  it("not there, or not yours, is null and asks nothing more", async () => {
    const f = fake({ show_collabs: [{ data: null, error: null }] });
    expect(await loadCollab(f.client, "x", "me")).toBeNull();
    expect(f.steps.filter((s) => !s.startsWith("show_collabs"))).toEqual([]);
  });

  it("asks what the web page asks and reads people, shows and candidates", async () => {
    const prof = (id: string, name: string | null, username: string | null) => ({ id, display_name: name, username, avatar_hue: null, avatar_url: null });
    const f = fake({
      show_collabs: [{ data: { id: "c", title: "Goa", owner_id: "o" }, error: null }],
      show_collab_members: [{ data: [{ joined_at: "x", profile: prof("o", "Owner", "own") }, { joined_at: null, profile: [prof("b", null, "bee")] }, { joined_at: null, profile: null }], error: null }],
      shows: [{ data: [{ id: "s1", user_id: "o" }], error: null }],
      follows: [{ data: [{ profile: prof("z", "Zed", null) }], error: null }],
    });
    const got = await loadCollab(f.client, "c", "me");
    expect(got).toEqual({
      id: "c",
      title: "Goa",
      ownerId: "o",
      people: [
        { id: "o", name: "Owner", username: "own", hue: 280, avatarUrl: null, joined: true },
        { id: "b", name: "bee", username: "bee", hue: 280, avatarUrl: null, joined: false },
      ],
      shows: [{ id: "s1", user_id: "o" }],
      candidates: [{ id: "z", name: "Zed", username: null, hue: 280, avatarUrl: null, joined: false }],
    });
    expect(f.steps).toContain(`show_collab_members select ${COLLAB_MEMBER_COLUMNS}`);
    expect(f.steps).toContain(`shows select ${COLLAB_SHOW_COLUMNS}`);
    expect(f.steps).toContain("shows limit 60");
    expect(f.steps).toContain(`follows select ${COLLAB_FOLLOWING_COLUMNS}`);
    expect(f.steps).toContain("follows follower_id=me");
    expect(f.steps).toContain("follows limit 300");
    for (const cols of [COLLAB_MEMBER_COLUMNS, COLLAB_SHOW_COLUMNS, COLLAB_FOLLOWING_COLUMNS]) expect(WEB_COLLAB_PAGE).toContain(`"${cols}"`);
  });

  it("the writes are the web's RPCs; an error is a failure", async () => {
    const f = fake({}, { data: "new-id", error: null });
    expect(await createCollab(f.client, "  Goa   trip ")).toBe("new-id");
    expect(await joinCollab(f.client, "c")).toBe(true);
    expect(await inviteToCollab(f.client, "c", "u")).toBe(true);
    expect(await leaveCollab(f.client, "c")).toBe(true);
    expect(f.rpcs[0][0]).toBe("create_show_collab");
    expect(typeof f.rpcs[0][1].p_title).toBe("string");
    expect(f.rpcs.slice(1)).toEqual([
      ["join_show_collab", { p_collab: "c" }],
      ["invite_to_show_collab", { p_collab: "c", p_user: "u" }],
      ["leave_show_collab", { p_collab: "c" }],
    ]);
    const bad = fake({}, { data: "id", error: { message: "no" } });
    expect(await createCollab(bad.client, "Goa")).toBeNull();
    expect(await joinCollab(bad.client, "c")).toBe(false);
    expect(await inviteToCollab(bad.client, "c", "u")).toBe(false);
    expect(await leaveCollab(bad.client, "c")).toBe(false);
    expect(await createCollab(fake({}, { data: null, error: null }).client, "Goa")).toBeNull();
    for (const fn of ["create_show_collab", "join_show_collab", "invite_to_show_collab", "leave_show_collab"]) expect(WEB_VIEW + WEB_NEW).toContain(`"${fn}"`);
  });

  it("the invite sheet offers who you follow, minus who's in and who you just asked", () => {
    const p = (id: string): CollabPerson => ({ id, name: id, username: null, hue: 1, avatarUrl: null, joined: false });
    expect(offerable([p("a"), p("b"), p("c")], [p("b")], ["c"]).map((x) => x.id)).toEqual(["a"]);
  });

  it("the words are the web's", () => {
    const web = WEB_SHOWS + WEB_VIEW + WEB_NEW;
    // JSX text writes ' as &apos;; a string literal writes it as is.
    for (const w of Object.values(SHOWS_WORDS)) expect(web.includes(w) || web.includes(w.replace(/'/g, "&apos;")), w).toBe(true);
  });
});

describe("the screens", () => {
  const list = code("apps/mobile/app/shows/index.tsx");
  const collab = code("apps/mobile/app/shows/collab/[collabId].tsx");

  it("Your Shows badges: time left up now; the archive countdown, kept if a Showcase holds it", () => {
    expect(list).toContain("<Tile key={s.id} s={s} badge={timeLeft(s.expires_at)} />");
    expect(list).toContain("archiveBadge(archiveDaysLeft(s.expires_at) ?? SHOW_ARCHIVE_DAYS, (s.showcase_items?.length ?? 0) > 0)");
    expect(list).toMatch(/\{isRestricted\(s\.audience\) && \(/);
  });

  it("a member can post, invite and leave; an invitee is offered Join", () => {
    expect(collab).toMatch(/\{state === "invited" && \(/);
    expect(collab).toMatch(/\{canPostInto\(state\) && \(/);
    expect(collab).toContain('router.push({ pathname: "/create", params: { mode: "show", collab: id } })');
    expect(collab).toMatch(/disabled=\{!room\} onPress=\{\(\) => setInviting\(true\)\}/);
    expect(collab).toContain("const room = hasRoom(members) && justInvited.length + members.length < COLLAB_CAP;");
  });

  it("leaving asks first, then goes back to Your Shows", () => {
    expect(collab).toMatch(/Alert\.alert\(owner \? SHOWS_WORDS\.closeTitle : SHOWS_WORDS\.leaveTitle[\s\S]*?const ok = await leaveCollab\(supabase as never, id\);[\s\S]*?if \(!ok\) \{[\s\S]*?return;\s*\}\s*router\.replace\("\/shows"\);/);
  });
});
