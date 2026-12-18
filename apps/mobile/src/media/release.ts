import { filesOf } from "@hypefy/core/media-release";

/**
 * The web's releaseMedia (src/lib/media-release-client.ts), from the phone:
 * asks the site to remove the files a delete left behind. Nothing in the
 * phone can remove them itself (0151 took away the storage read rule a
 * client delete needs), so without this a deleted Shot's clip and poster
 * stay public.
 *
 * Forced by the platform: the phone has no cookie the site can read, so it
 * signs the request with its access token (`Authorization: Bearer`), as it
 * does for account deletion; the route takes either.
 *
 * Best effort and never throws, as the web's: the row is already gone, and
 * a file that stays is a cost, not a break.
 */
export type ReleaseFetch = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean }>;

export async function releaseOnServer(args: {
  fetch: ReleaseFetch;
  origin: string;
  token: string | null;
  row: unknown;
}): Promise<boolean> {
  const files = filesOf(args.row);
  if (files.length === 0) return true;
  if (!args.token) return false;
  try {
    const res = await args.fetch(`${args.origin}/api/media/release`, {
      method: "POST",
      headers: { authorization: `Bearer ${args.token}`, "content-type": "application/json" },
      body: JSON.stringify({ files }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
