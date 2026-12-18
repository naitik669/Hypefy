import { REQUEST_COLS, toRequestRows, type RequestRow } from "@hypefy/core/follow-requests";

/**
 * Follow requests, both directions — the web's /requests page
 * (src/app/(app)/requests/page.tsx + RequestsView.tsx), decided here and
 * drawn by app/requests.tsx. Same reads, same RPCs, same words.
 *
 * Takes the client as an argument: @/supabase pulls in Expo modules Vitest
 * cannot evaluate.
 */

type Result = { data: unknown; error: unknown };
type Chain = PromiseLike<Result> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, opts: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
export type RequestsDb = {
  from(table: string): Chain;
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: unknown }>;
};

export type Requests = { incoming: RequestRow[]; sent: RequestRow[] };

/** The web reads up to 200 each way. */
export const REQUEST_LIMIT = 200;

/**
 * Both lists. A refused read throws, where the web would draw an empty list:
 * "No requests waiting" when the read failed is the stranded-request bug this
 * page exists to end, told a second way.
 */
export async function loadRequests(db: RequestsDb, viewerId: string): Promise<Requests> {
  const [incoming, sent] = await Promise.all([
    db
      .from("follow_requests")
      .select(`created_at, requester:profiles!follow_requests_requester_id_fkey(${REQUEST_COLS})`)
      .eq("target_id", viewerId)
      .order("created_at", { ascending: false })
      .limit(REQUEST_LIMIT),
    db
      .from("follow_requests")
      .select(`created_at, target:profiles!follow_requests_target_id_fkey(${REQUEST_COLS})`)
      .eq("requester_id", viewerId)
      .order("created_at", { ascending: false })
      .limit(REQUEST_LIMIT),
  ]);
  if (incoming.error || sent.error) throw new Error("Couldn't load your requests.");
  return {
    incoming: toRequestRows(incoming.data as Record<string, unknown>[] | null, "requester"),
    sent: toRequestRows(sent.data as Record<string, unknown>[] | null, "target"),
  };
}

export type Tab = "incoming" | "sent";

/** Received first when anything is waiting, as on the web. */
export function firstTab(r: Requests): Tab {
  return r.incoming.length > 0 ? "incoming" : "sent";
}

/**
 * Approve or decline. Returns the notice to show and whether the row goes.
 * The web's words, which differ from Activity's on purpose of their own.
 */
export async function answerRequest(
  db: RequestsDb,
  person: RequestRow,
  approve: boolean,
): Promise<{ ok: boolean; notice: string }> {
  const { error } = await db.rpc(approve ? "approve_follow_request" : "deny_follow_request", {
    p_requester: person.id,
  });
  if (error) return { ok: false, notice: approve ? "Couldn't approve that." : "Couldn't decline that." };
  return { ok: true, notice: approve ? `${person.name} can see your posts now` : "Request declined" };
}

/** Cancel one you sent: unfollow_user deletes a pending request too. */
export async function cancelRequest(db: RequestsDb, person: RequestRow): Promise<{ ok: boolean; notice: string }> {
  const { error } = await db.rpc("unfollow_user", { p_target: person.id });
  if (error) return { ok: false, notice: "Couldn't cancel that request." };
  return { ok: true, notice: "Request cancelled" };
}

export function emptyFor(tab: Tab): { title: string; text: string } {
  return tab === "incoming"
    ? { title: "No requests waiting", text: "When someone asks to follow your private account, they wait here." }
    : { title: "No requests out", text: "Requests you send to private accounts wait here until they answer." };
}
