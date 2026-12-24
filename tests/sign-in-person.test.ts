import { describe, it, expect } from "vitest";
import { readSignInPerson, type PersonDb } from "@hypefy/core/sign-in-person";

/** Whose name greets you when you confirm it's you. */
const db = (data: unknown): PersonDb => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data, error: null }) }) }) }),
});
const row = { id: "u1", display_name: null, username: null, avatar_url: null, avatar_hue: null, banner_url: null };

describe("readSignInPerson", () => {
  it("an account that has not chosen a name yet is nobody to greet, not a null name", async () => {
    // Deleting an unfinished account crashed the phone here (24 Dec 2026).
    expect(await readSignInPerson(db(row), "id", "u1")).toBeNull();
    expect(await readSignInPerson(db({ ...row, display_name: "" }), "id", "u1")).toBeNull();
  });

  it("a display name comes first, then the username", async () => {
    expect((await readSignInPerson(db({ ...row, username: "maya" }), "id", "u1"))?.name).toBe("maya");
    expect((await readSignInPerson(db({ ...row, username: "maya", display_name: "Maya" }), "id", "u1"))?.name).toBe("Maya");
  });
});
