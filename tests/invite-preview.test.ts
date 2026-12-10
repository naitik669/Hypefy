import { describe, it, expect, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
import { inviteHeadline, invitePreview, toPreview } from "@/lib/invite-preview";

/** The invite page and its link preview read invite_preview (0236) through this. */
const row = {
  code: "7Q2KXV", open: true, kind: "member", display_name: "Riya Kapoor", username: "riya",
  avatar_url: null, avatar_hue: 330, uses: 2, max_uses: 5,
};

describe("toPreview", () => {
  it("turns the first row into the app's shape, with places left", () => {
    expect(toPreview([row])).toEqual({
      code: "7Q2KXV", open: true, kind: "member", name: "Riya Kapoor", username: "riya",
      avatarUrl: null, hue: 330, left: 3, max: 5,
    });
  });
  it("is null when the code does not exist", () => {
    expect(toPreview([])).toBeNull();
    expect(toPreview(null)).toBeNull();
  });
  it("trusts only a literal true for open", () => {
    expect(toPreview([{ ...row, open: null }])?.open).toBe(false);
  });
  it("never counts below zero places", () => {
    expect(toPreview([{ ...row, uses: 7 }])?.left).toBe(0);
  });
});

describe("inviteHeadline", () => {
  it("names the sender by first name", () => {
    expect(inviteHeadline(toPreview([row]))).toBe("Riya saved you a spot on Hypefy");
  });
  it("speaks to a waitlister, and says nothing about whose a missing code was", () => {
    expect(inviteHeadline(toPreview([{ ...row, kind: "waitlist", display_name: null, username: null }]))).toBe("You're off the waitlist");
    expect(inviteHeadline(null)).toBe("Hypefy is invite only");
  });
});

describe("before 0236 runs", () => {
  it("an open old link is still shown as open, with nobody named", async () => {
    const { unnamedPreview } = await import("@/lib/invite-preview");
    const p = unnamedPreview("a1b2c3d4e5f6", true);
    expect(p.open).toBe(true);
    expect(p.name).toBeNull();
    expect(inviteHeadline(p)).toBe("A friend saved you a spot on Hypefy");
  });
});

describe("invitePreview when invite_preview is missing", () => {
  it("falls back to invite_is_open instead of calling the link used up", async () => {
    rpc.mockImplementation(async (name: string) =>
      name === "invite_preview"
        ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } }
        : { data: true, error: null },
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await invitePreview("a1b2c3d4e5f6");
    expect(p?.open).toBe(true);
    expect(rpc).toHaveBeenCalledWith("invite_is_open", { p_code: "a1b2c3d4e5f6" });
  });
});
