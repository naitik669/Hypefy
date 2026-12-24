import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  PROFILE_SHOT_COLUMNS,
  REHYPED_POST_EMBED,
  REHYPED_SHOT_EMBED,
  loadUserRehypes,
  loadUserShots,
  profileEmpty,
} from "../apps/mobile/src/profile/grids";
import { mergeRehypePage, type RehypeItem as WebItem } from "@/components/profile/RehypesGrid";

/*
 * The phone's profile Shots and Rehypes tabs, read as the web's grids read
 * them (14 Dec 2026). Driven with a fake client.
 */

const WEB_GRIDS = readFileSync("src/components/profile/ProfileGrids.tsx", "utf8");
const WEB_RE = readFileSync("src/components/profile/RehypesGrid.tsx", "utf8");
const WEB_TABS = readFileSync("src/components/profile/PublicProfileTabs.tsx", "utf8");
const WEB_OWN = readFileSync("src/components/profile/ProfileTabs.tsx", "utf8");

type Answer = { data: unknown; error: { message: string } | null };

function fake(answers: Record<string, Answer>) {
  const asked: string[] = [];
  return {
    asked,
    client: {
      from(table: string) {
        const parts = [table];
        const b: Record<string, unknown> = {};
        for (const op of ["select", "eq", "order", "limit"]) {
          b[op] = (...a: unknown[]) => {
            parts.push(`${op}(${JSON.stringify(a)})`);
            return b;
          };
        }
        b.then = (res: (a: Answer) => unknown) => {
          asked.push(parts.join("."));
          return Promise.resolve(res(answers[table] ?? { data: [], error: null }));
        };
        return b;
      },
    },
  };
}

describe("Shots tab", () => {
  it("reads their Shots with the web's columns, newest first", async () => {
    const f = fake({ shots: { data: [{ id: "s1" }], error: null } });
    expect(await loadUserShots(f.client as never, "u1")).toEqual([{ id: "s1" }]);
    expect(WEB_GRIDS).toContain(`.select("${PROFILE_SHOT_COLUMNS}")`);
    expect(f.asked).toEqual([
      `shots.select(["${PROFILE_SHOT_COLUMNS}"]).eq(["user_id","u1"]).order(["created_at",{"ascending":false}]).limit([36])`,
    ]);
  });

  it("a refusal is said, not shown as no Shots", async () => {
    const f = fake({ shots: { data: null, error: { message: "denied" } } });
    await expect(loadUserShots(f.client as never, "u1")).rejects.toThrow(/denied/);
  });
});

describe("Rehypes tab", () => {
  const answers = {
    reposts: {
      data: [
        {
          created_at: "2026-12-10T00:00:00Z",
          posts: { id: "p1", image_url: "a.jpg", image_urls: ["b.jpg", "c.jpg"], caption: "hi", profiles: { username: "dev" } },
        },
        { created_at: "2026-12-12T00:00:00Z", posts: null },
      ],
      error: null,
    },
    shot_reposts: {
      data: [
        {
          created_at: "2026-12-11T00:00:00Z",
          shots: [{ id: "s1", media_url: "m.mp4", poster_url: "p.jpg", caption: null, profiles: [{ username: "asha" }] }],
        },
      ],
      error: null,
    },
  };

  it("reads both tables with the web's embeds", async () => {
    const f = fake(answers);
    await loadUserRehypes(f.client as never, "u1");
    expect(WEB_RE).toContain(`.select("${REHYPED_POST_EMBED}")`);
    expect(WEB_RE).toContain(`.select("${REHYPED_SHOT_EMBED}")`);
    expect(f.asked).toContain(
      `reposts.select(["${REHYPED_POST_EMBED}"]).eq(["user_id","u1"]).order(["created_at",{"ascending":false}]).limit([30])`,
    );
    expect(f.asked).toContain(
      `shot_reposts.select(["${REHYPED_SHOT_EMBED}"]).eq(["user_id","u1"]).order(["created_at",{"ascending":false}]).limit([30])`,
    );
  });

  it("merges newest first, drops removed originals, and covers with the first photo", async () => {
    const items = await loadUserRehypes(fake(answers).client as never, "u1");
    expect(items).toEqual([
      { kind: "shot", id: "s1", at: "2026-12-11T00:00:00Z", media: "m.mp4", poster: "p.jpg", caption: null, by: "asha" },
      { kind: "post", id: "p1", at: "2026-12-10T00:00:00Z", cover: "b.jpg", caption: "hi", count: 2, ratio: null, by: "dev" },
    ]);
  });

  it("orders the way the web's merge does", async () => {
    const items = await loadUserRehypes(fake(answers).client as never, "u1");
    const web = mergeRehypePage(
      items.filter((i) => i.kind === "post") as unknown as WebItem[],
      items.filter((i) => i.kind === "shot") as unknown as WebItem[],
    ).items.map((i) => i.id);
    expect(items.map((i) => i.id)).toEqual(web);
  });

  it("a refusal on either table is said", async () => {
    const f = fake({ ...answers, shot_reposts: { data: null, error: { message: "denied" } } });
    await expect(loadUserRehypes(f.client as never, "u1")).rejects.toThrow(/denied/);
  });
});

describe("an empty tab says what the web's says", () => {
  it("your own", () => {
    expect(profileEmpty("Posts", true, "Me", "u")).toEqual({ title: "Blank wall", text: "Hang your first post." });
    expect(profileEmpty("Shots", true, "Me", "u")).toEqual({ title: "No Shots fired", text: "Lights, camera, you." });
    expect(profileEmpty("Rehypes", true, "Me", "u").title).toBe("Nothing rehyped yet");
    expect(WEB_OWN).toContain('title="Blank wall"');
    expect(WEB_RE).toContain("Tap the arrows on a post or Shot to pass it on to your followers.");
  });

  it("someone else's, with the same scene for the same person", () => {
    expect(profileEmpty("Shots", false, "Dev", "u").text).toBe("Dev hasn't posted a Shot yet.");
    expect(profileEmpty("Rehypes", false, "Dev", "u")).toEqual({ title: "No rehypes", text: "Dev hasn't rehyped anything yet." });
    expect(WEB_TABS).toContain("text={`${name} hasn't posted yet.`}");
    // The web's hash picks the scene; the phone must pick the same one.
    const titles = ["Blank canvas", "Curtains closed", "Still setting up"];
    for (const t of titles) expect(WEB_TABS).toContain(`title: "${t}"`);
    for (const id of ["a", "user-123", "f00d"]) {
      let h = 0;
      for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
      expect(profileEmpty("Posts", false, "Dev", id).title).toBe(titles[Math.abs(h) % 3]);
    }
  });
});
