import type { Confirmed } from "./play";

/** Our server's two answers about buying, fetched as the signed-in person. */
type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export async function askSelling(fetcher: Fetch, url: string): Promise<boolean> {
  const res = await fetcher(url);
  // Thrown, not "false": a phone with no signal should be told so, not shown
  // an app that seems to have nothing to sell.
  if (!res.ok) throw new Error(`selling: ${res.status}`);
  return ((await res.json()) as { selling?: unknown } | null)?.selling === true;
}

export async function askConfirm(
  fetcher: Fetch,
  url: string,
  token: string | null,
  purchaseToken: string,
): Promise<Confirmed> {
  if (!token) return "retry";
  const res = await fetcher(url, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ purchaseToken }),
  });
  if (res.status === 409) return "someone_else";
  if (res.status === 404) return "not_found";
  if (!res.ok) return "retry";
  const status = ((await res.json()) as { status?: unknown } | null)?.status;
  if (status === "pending") return "pending";
  return status === "active" || status === "trialing" || status === "past_due" ? "live" : "not_found";
}
