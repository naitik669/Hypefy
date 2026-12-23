import { describe, it, expect, beforeEach, vi } from "vitest";
import { accountName, saveSession, getSavedAccounts, upsertSavedAccount, removeSavedAccount, type SavedAccount } from "@/lib/saved-accounts";

const acct = (userId: string): SavedAccount => ({
  userId, email: `${userId}@x.com`, displayName: userId, username: userId,
  avatarHue: 200, avatarUrl: null, accessToken: "a", refreshToken: "r",
});

describe("saved-accounts", () => {
  beforeEach(() => localStorage.clear());

  it("starts empty", () => {
    expect(getSavedAccounts()).toEqual([]);
  });

  it("adds and updates (upsert by userId, no dupes)", () => {
    upsertSavedAccount(acct("u1"));
    upsertSavedAccount(acct("u2"));
    upsertSavedAccount({ ...acct("u1"), displayName: "renamed" });
    const list = getSavedAccounts();
    expect(list).toHaveLength(2);
    expect(list.find((a) => a.userId === "u1")?.displayName).toBe("renamed");
  });

  it("removes by userId", () => {
    upsertSavedAccount(acct("u1"));
    upsertSavedAccount(acct("u2"));
    removeSavedAccount("u1");
    expect(getSavedAccounts().map((a) => a.userId)).toEqual(["u2"]);
  });

  it("survives corrupt storage", () => {
    localStorage.setItem("hypefy_accounts", "not json");
    expect(getSavedAccounts()).toEqual([]);
  });

  const session = { user: { id: "u1", email: "new@x.com" }, access_token: "a2", refresh_token: "r2" };
  const row = { display_name: "Maya", username: "maya", avatar_hue: 10, avatar_url: "https://pics.test/m.jpg" };

  it("saves a session with who it belongs to", () => {
    saveSession(session, row);
    expect(getSavedAccounts()).toEqual([
      { userId: "u1", email: "new@x.com", displayName: "Maya", username: "maya", avatarHue: 10,
        avatarUrl: "https://pics.test/m.jpg", accessToken: "a2", refreshToken: "r2" },
    ]);
  });

  it("a profile that could not be read blanks nothing, and the tokens still move", () => {
    saveSession(session, row);
    saveSession({ ...session, access_token: "a3", refresh_token: "r3" }, null);
    expect(getSavedAccounts()[0]).toMatchObject({
      displayName: "Maya", username: "maya", avatarHue: 10, avatarUrl: "https://pics.test/m.jpg",
      accessToken: "a3", refreshToken: "r3",
    });
  });

  it("a photo they took off goes", () => {
    saveSession(session, row);
    saveSession(session, { ...row, avatar_url: null });
    expect(getSavedAccounts()[0].avatarUrl).toBeNull();
  });

  it("writes nothing when nothing moved", () => {
    saveSession(session, row);
    const write = vi.spyOn(Storage.prototype, "setItem");
    saveSession(session, row);
    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });

  it("never calls an account by its email", () => {
    expect(accountName(acct("u1"))).toBe("u1");
    expect(accountName({ displayName: null, username: "maya" })).toBe("maya");
    expect(accountName({ ...acct("u1"), displayName: null, username: null })).toBe("Hypefy account");
  });
});
