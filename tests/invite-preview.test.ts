import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { inviteHeadline, toPreview } from "@/lib/invite-preview";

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
