import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { filterCandidates, peopleButton, peopleWords, roleLine } from "../apps/mobile/src/library/people";
import type { PlaylistMember } from "@hypefy/core/playlists";

/**
 * The phone's playlist sharing (18 Dec 2026), the web's PlaylistPeople.
 * Its reads and writes are core's (already tested with the web); these are
 * the screen's own decisions and words.
 */

const m = (id: string, over: Partial<PlaylistMember> = {}): PlaylistMember => ({
  id,
  name: id.toUpperCase(),
  username: id,
  hue: 200,
  avatarUrl: null,
  status: "joined",
  isOwner: false,
  ...over,
});

describe("the people button", () => {
  it("an owner with nobody joined sees Invite, even with invitations out", () => {
    expect(peopleButton([m("me", { isOwner: true })], true)).toEqual({ kind: "invite" });
    expect(peopleButton([m("me", { isOwner: true }), m("a", { status: "invited" })], true)).toEqual({ kind: "invite" });
  });

  it("once shared: up to four joined faces and the count of everyone joined", () => {
    const all = [m("me", { isOwner: true }), m("a"), m("b"), m("c"), m("d"), m("e", { status: "invited" })];
    const b = peopleButton(all, true);
    if (b.kind !== "faces") throw new Error(b.kind);
    expect(b.faces.map((f) => f.id)).toEqual(["me", "a", "b", "c"]);
    expect(b.label).toBe("5 people");
  });

  it("a member always sees faces; one person is singular", () => {
    const b = peopleButton([m("owner", { isOwner: true })], false);
    if (b.kind !== "faces") throw new Error(b.kind);
    expect(b.label).toBe("1 person");
  });
});

describe("the list", () => {
  it("says what each person can do", () => {
    expect(roleLine(m("a", { isOwner: true }))).toBe("Owner");
    expect(roleLine(m("a", { status: "invited" }))).toBe("Invited, hasn't answered");
    expect(roleLine(m("a"))).toBe("Can add and edit");
  });

  it("search finds by name or handle, ignoring case and spaces", () => {
    const people = [m("maya", { name: "Maya R" }), m("raj", { name: "Raj", username: null })];
    expect(filterCandidates(people, "").map((p) => p.id)).toEqual(["maya", "raj"]);
    expect(filterCandidates(people, "  RAJ ").map((p) => p.id)).toEqual(["raj"]);
    expect(filterCandidates(people, "maya").map((p) => p.id)).toEqual(["maya"]);
    // By handle alone: a name that does not contain it.
    expect(filterCandidates([m("x1", { name: "Sam", username: "skyline" })], "sky").map((p) => p.id)).toEqual(["x1"]);
    expect(filterCandidates(people, "zz")).toEqual([]);
  });

  it("removing says which: an invitation taken back, or a person removed", () => {
    expect(peopleWords.removed(m("a", { status: "invited" }), "@a")).toBe("Invitation taken back");
    expect(peopleWords.removed(m("a"), "@a")).toBe("Removed @a");
  });
});

describe("the web's words and the screen", () => {
  const web = readFileSync("src/components/saved/PlaylistPeople.tsx", "utf8").replace(/\s+/g, " ");
  const phone = readFileSync("apps/mobile/src/library/PlaylistPeople.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("the blurb, empty lines and leave words match the web's", () => {
    expect(web).toContain(peopleWords.inviteBlurb);
    expect(web).toContain(`"${peopleWords.nobodyLeft}"`);
    expect(web).toContain(`"${peopleWords.nobodyNamed}"`);
    expect(web).toContain(`body="${peopleWords.leaveBody}"`);
    expect(web).toContain("title={`Leave ${playlistName}?`}");
  });

  it("only the owner may remove people; only a member may leave", () => {
    expect(phone).toMatch(/\{owner && !m\.isOwner \? \(/);
    expect(phone).toMatch(/\{!owner \? \(\s*<Pressable accessibilityRole="button" onPress=\{leave\}/);
  });

  it("the playlist page shows it", () => {
    expect(readFileSync("apps/mobile/app/collections/[collectionId].tsx", "utf8")).toMatch(/<PlaylistPeople playlistId=\{folder\.id\}/);
  });
});
