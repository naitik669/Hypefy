import type { PlaylistMember, PlaylistPerson } from "@hypefy/core/playlists";

/**
 * Who a playlist is shared with: the decisions the web's PlaylistPeople
 * makes, kept apart from its sheet so they can be run. The reads and writes
 * are core's (loadMembers, loadCandidates, invite, removeMember).
 */

/** The button under the name: faces and "N people", or "Invite" until it is shared. */
export function peopleButton(members: PlaylistMember[], owner: boolean): { kind: "faces"; faces: PlaylistMember[]; label: string } | { kind: "invite" } {
  const joined = members.filter((m) => m.status === "joined");
  const others = joined.filter((m) => !m.isOwner).length;
  if (owner && others === 0) return { kind: "invite" };
  return { kind: "faces", faces: joined.slice(0, 4), label: `${joined.length} ${joined.length === 1 ? "person" : "people"}` };
}

/** The line under a member's name. */
export function roleLine(m: PlaylistMember): string {
  return m.isOwner ? "Owner" : m.status === "invited" ? "Invited, hasn't answered" : "Can add and edit";
}

/** People to invite, by name or handle. */
export function filterCandidates(list: PlaylistPerson[], q: string): PlaylistPerson[] {
  const term = q.trim().toLowerCase();
  return list.filter((p) => !term || p.name.toLowerCase().includes(term) || (p.username ?? "").toLowerCase().includes(term));
}

/** The web's words. */
export const peopleWords = {
  inviteBlurb:
    "People you follow who follow you back. They can add and remove things and rename the playlist. Only you can delete it.",
  nobodyLeft: "Nobody left to invite.",
  nobodyNamed: "Nobody by that name.",
  invited: (who: string) => `Invited ${who}`,
  removed: (m: PlaylistMember, who: string) => (m.status === "invited" ? "Invitation taken back" : `Removed ${who}`),
  left: (name: string) => `Left ${name}`,
  leaveTitle: (name: string) => `Leave ${name}?`,
  leaveBody: "It comes off your shelf. What you added stays in it, and stays in your Library.",
};
