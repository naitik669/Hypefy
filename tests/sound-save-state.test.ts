import { describe, it, expect } from "vitest";
import { soundSaveState } from "@/lib/sound-shelf";

/**
 * What the sound's bookmark in a Shot's card shows. Driven with a fake
 * client: every answer the database could give, and what the card draws.
 * undefined means no bookmark at all.
 */

const SHOT = "11111111-2222-4333-8444-555555555555";
const SONG = { id: "song-1", title: "Nightcrawler", artist: "Moth Club", artwork: null, preview: null } as never;
const ORIGINAL = { id: `original-${SHOT}`, title: "Original audio", artist: "@maya", artwork: null, preview: null } as never;

type Answer = { data: unknown; error: unknown };

function fakeDb(answers: { shots?: Answer; saved?: Answer }) {
  const asked: string[] = [];
  const chain = (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      is: () => q,
      maybeSingle: async () => {
        asked.push(table);
        const a = table === "shots" ? answers.shots : answers.saved;
        return a ?? { data: null, error: null };
      },
    };
    return q;
  };
  return { db: { from: (t: string) => chain(t), rpc: () => null } as never, asked };
}

describe("whether a sound's bookmark is drawn, and how", () => {
  it("draws it for a song, kept or not, without asking about any Shot", async () => {
    const kept = fakeDb({ saved: { data: { track_id: "song-1" }, error: null } });
    expect(await soundSaveState(kept.db, "me", SONG)).toBe(true);
    expect(kept.asked).toEqual(["saved_sounds"]);
    const notKept = fakeDb({ saved: { data: null, error: null } });
    expect(await soundSaveState(notKept.db, "me", SONG)).toBe(false);
  });

  it("draws it for original audio from a public account", async () => {
    const f = fakeDb({
      shots: { data: { profiles: { is_private: false } }, error: null },
      saved: { data: null, error: null },
    });
    expect(await soundSaveState(f.db, "me", ORIGINAL)).toBe(false);
    expect(f.asked).toEqual(["shots", "saved_sounds"]);
  });

  it("not for original audio from a private account, which the sound page will not let you use either", async () => {
    const f = fakeDb({ shots: { data: { profiles: [{ is_private: true }] }, error: null } });
    expect(await soundSaveState(f.db, "me", ORIGINAL)).toBeUndefined();
    expect(f.asked).toEqual(["shots"]);
  });

  it("not when the Shot it came from is gone", async () => {
    const f = fakeDb({ shots: { data: null, error: null } });
    expect(await soundSaveState(f.db, "me", ORIGINAL)).toBeUndefined();
  });

  it("and not when either question fails: a failure is not 'not saved'", async () => {
    const shotFails = fakeDb({ shots: { data: null, error: { message: "401" } } });
    expect(await soundSaveState(shotFails.db, "me", ORIGINAL)).toBeUndefined();
    const savedFails = fakeDb({ saved: { data: null, error: { message: "401" } } });
    expect(await soundSaveState(savedFails.db, "me", SONG)).toBeUndefined();
  });
});
