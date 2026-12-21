import { tolerate } from "@hypefy/core/query";
import { inviteUrl, SITE } from "@hypefy/core/invite-link";

/**
 * Settings → Invite friends, from the phone: the reads of the web's
 * src/app/(app)/settings/invite/page.tsx and the words of its
 * InviteLinkCard (src/components/growth/InviteLinkCard.tsx) and the hub's
 * InviteRow (src/components/growth/InviteButton.tsx).
 *
 * The link it shares is /i/<code>, which is OPEN on the invite wall (a
 * friend opens it before they have anything), so the phone may hand it out.
 */

export type Joiner = { username: string | null; display_name: string | null; avatar_url: string | null; avatar_hue: number | null };

export type InviteView = {
  code: string | null;
  left: number;
  max: number;
  joined: Joiner[];
  username: string | null;
  name: string | null;
  avatarUrl: string | null;
  hue: number;
};

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type InviteClient = { from(table: string): Chain; rpc(fn: string): PromiseLike<Answer> };

type InviteRow = { code: string; max_uses: number; uses: number; joined: Joiner[] | null };
type ProfileRow = { username: string | null; display_name: string | null; avatar_url: string | null; avatar_hue: number | null };

/**
 * my_invite makes the link the first time it is asked for. If it refuses
 * (or is missing), the screen offers the profile link instead, as the web
 * does, so the Settings row never leads somewhere broken.
 */
export async function loadInvite(client: InviteClient, uid: string): Promise<InviteView> {
  const [inv, profRes] = await Promise.all([
    client.rpc("my_invite"),
    client.from("profiles").select("username, display_name, avatar_url, avatar_hue").eq("id", uid).maybeSingle(),
  ]);
  const prof = tolerate(profRes, "invite page profile") as ProfileRow | null;
  const row = !inv.error && Array.isArray(inv.data) ? (inv.data as InviteRow[])[0] : undefined;
  return {
    code: row?.code ?? null,
    left: row ? Math.max(0, row.max_uses - row.uses) : 0,
    max: row?.max_uses ?? 0,
    joined: row?.joined ?? [],
    username: prof?.username ?? null,
    name: prof?.display_name ?? null,
    avatarUrl: prof?.avatar_url ?? null,
    hue: prof?.avatar_hue ?? 200,
  };
}

export const INVITE_TEXT = "Come find me on Hypefy, where your personality lives.";

/**
 * What Share ticket hands the system sheet. Android's sheet carries one
 * message, not a separate url as the web's navigator.share does, so the
 * link rides at the end of the text.
 */
export function ticketMessage(code: string): string {
  return `${INVITE_TEXT} ${inviteUrl(code)}`;
}

/**
 * With no invite link: the profile link with ?ref, as the web's
 * shareProfile. Null with no username — the web's fallback there is
 * /setup-profile, which is behind the invite wall, and the phone never
 * hands out a gated link.
 */
export function profileShareMessage(username: string | null): string | null {
  if (!username) return null;
  return `${INVITE_TEXT} ${SITE}/u/${username}?ref=${encodeURIComponent(username)}`;
}

/** Under the code: how many are left, or that they're all used. */
export function leftLine(left: number, max: number): string {
  return left === 0 ? `All ${max} invites are used. Thank you for bringing friends.` : `${left} of ${max} invites left`;
}

/** The hub row's sub (the web's InviteRow). */
export function inviteRowSub(joined: number): string {
  return joined > 0 ? `${joined} ${joined === 1 ? "friend" : "friends"} joined from your link 🎉` : "Your invite link lets five friends in";
}

export const INVITE_FOOT = "A friend can open your link or type your code on the invite screen. You see them here once they make an account.";
export const NO_LINK_TEXT = "Share your profile so friends can find you.";
