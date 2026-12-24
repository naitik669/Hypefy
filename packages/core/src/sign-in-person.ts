import { hueFromId } from "./profile";
import { tolerate } from "./query";

/**
 * Whose photo, banner and name sit on the sign-in screens. It is what their
 * public profile shows anyone, and only decoration: when it can't be read the
 * screen does without it.
 */
export type SignInPerson = { name: string; username: string; avatarUrl: string | null; avatarHue: number; bannerUrl: string | null };

type Row = { id: string; display_name: string | null; username: string | null; avatar_url: string | null; avatar_hue: number | null; banner_url: string | null };

export type PersonDb = {
  from(table: "profiles"): {
    select(columns: string): {
      eq(column: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
};

export async function readSignInPerson(db: PersonDb, by: "id" | "username", value: string): Promise<SignInPerson | null> {
  const p = tolerate(
    await db.from("profiles").select("id, display_name, username, avatar_url, avatar_hue, banner_url").eq(by, value).maybeSingle(),
    "who is signing in",
  ) as Row | null;
  const name = p?.display_name ?? p?.username;
  // Before setup an account has neither name, so there is nobody to greet.
  if (!p || !name) return null;
  return {
    name,
    username: p.username ?? "",
    avatarUrl: p.avatar_url,
    avatarHue: p.avatar_hue ?? hueFromId(p.id),
    bannerUrl: p.banner_url,
  };
}
