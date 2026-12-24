import { tolerate } from "@hypefy/core/query";
import { sendError } from "@hypefy/core/diary-actions";
import {
  HYPES_SELECT,
  REACTIONS_SELECT,
  toDiaryEntries,
  toHypes,
  toReactions,
  type DiaryEntry,
  type DiaryReaction,
  type SeenMap,
} from "@hypefy/core/spotlight";

/**
 * Spotlight on the phone: the reads the web's /messages/spotlight page makes
 * on the server, and the writes its useDiaryActions makes, each taking its
 * client so the tests drive them.
 *
 * Who may see a page (mutuals or close friends, blocks both ways, the 24
 * hours) is decided inside get_notes; nothing here can widen it.
 */

type Answer = { data: unknown; error: unknown };
type Chain = PromiseLike<Answer> & {
  select(columns: string): Chain;
  eq(column: string, value: string): Chain;
  maybeSingle(): PromiseLike<Answer>;
};
export type SpotlightClient = {
  from(table: string): Chain;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Answer>;
};

export type Me = { name: string; hue: number; avatarUrl: string | null };

export type Spotlight = {
  entries: DiaryEntry[];
  me: Me;
  /** Reactions and hypes on your current page, newest first. */
  onMine: DiaryReaction[];
  /** Your emoji per friend, on the page they have now. */
  myReactions: Record<string, string>;
  /** Friends whose current page you have hyped. */
  myHypes: string[];
};

export async function loadSpotlight(db: SpotlightClient, userId: string): Promise<Spotlight> {
  const [notesRes, meRes, reactedRes, hypedRes] = await Promise.all([
    db.rpc("get_notes"),
    db.from("profiles").select("display_name, username, avatar_hue, avatar_url").eq("id", userId).maybeSingle(),
    db.from("note_reactions").select("note_owner_id, emoji, note_created_at").eq("reactor_id", userId),
    db.from("note_hypes").select("note_owner_id, note_created_at").eq("hyper_id", userId),
  ]);
  const entries = pagesOf(notesRes);
  const mine = entries.find((e) => e.isSelf) ?? null;
  // A reaction row is kept per person and overwritten, so it counts only
  // when it was left on the page that person has up now.
  const current = (owner: string, writtenAt: string) => entries.find((e) => e.userId === owner)?.createdAt === writtenAt;

  let onMine: DiaryReaction[] = [];
  if (mine) {
    const [reactionsRes, hypesRes] = await Promise.all([
      db.from("note_reactions").select(REACTIONS_SELECT).eq("note_owner_id", userId).eq("note_created_at", mine.createdAt),
      db.from("note_hypes").select(HYPES_SELECT).eq("note_owner_id", userId).eq("note_created_at", mine.createdAt),
    ]);
    onMine = [
      ...toReactions((tolerate(reactionsRes, "reactions on your page") ?? []) as never),
      ...toHypes((tolerate(hypesRes, "hypes on your page") ?? []) as never),
    ].sort((a, b) => b.at.localeCompare(a.at));
  }

  const myReactions: Record<string, string> = {};
  for (const r of (tolerate(reactedRes, "your reactions") ?? []) as { note_owner_id: string; emoji: string; note_created_at: string }[]) {
    if (current(r.note_owner_id, r.note_created_at)) myReactions[r.note_owner_id] = r.emoji;
  }
  const myHypes = ((tolerate(hypedRes, "your hypes") ?? []) as { note_owner_id: string; note_created_at: string }[])
    .filter((h) => current(h.note_owner_id, h.note_created_at))
    .map((h) => h.note_owner_id);

  return {
    entries,
    me: toMe(tolerate(meRes, "your profile")),
    onMine,
    myReactions,
    myHypes,
  };
}

/**
 * The UpDates row across Messages: the pages (get_notes, as the web's inbox
 * reads them) and you, for the slot that invites you to write one.
 */
export async function loadUpdates(db: SpotlightClient, userId: string): Promise<{ entries: DiaryEntry[]; me: Me }> {
  const [notesRes, meRes] = await Promise.all([
    db.rpc("get_notes"),
    db.from("profiles").select("display_name, username, avatar_hue, avatar_url").eq("id", userId).maybeSingle(),
  ]);
  return { entries: pagesOf(notesRes), me: toMe(tolerate(meRes, "your profile")) };
}

/**
 * The pages themselves are not optional: a refused get_notes throws, so the
 * screen says it couldn't load rather than "Nobody else has written today".
 * (The web's page reads it the same way but drops the error, and shows the
 * empty spotlight; the phone says so instead.) The rest of the reads are
 * extras and are tolerated.
 */
function pagesOf(result: Answer): DiaryEntry[] {
  if (result.error) throw new Error("Couldn't load pages");
  return toDiaryEntries((result.data ?? []) as never);
}

type MeRow = { display_name: string | null; username: string | null; avatar_hue: number | null; avatar_url: string | null } | null;
function toMe(raw: unknown): Me {
  const row = raw as MeRow;
  return { name: row?.display_name ?? row?.username ?? "You", hue: row?.avatar_hue ?? 280, avatarUrl: row?.avatar_url ?? null };
}

export type Done = { ok: true } | { ok: false; problem: string };

const refused = (error: unknown): Done => ({ ok: false, problem: sendError((error as { message?: string } | null)?.message) });

/**
 * An emoji on someone's page: kept on the page (react_to_note), which is
 * how its owner sees who sent what, and sent to your DMs with them with the
 * page attached (send_page_reply), as on the web.
 */
export async function reactToPage(db: SpotlightClient, owner: string, emoji: string): Promise<Done> {
  const reacted = await db.rpc("react_to_note", { p_owner: owner, p_emoji: emoji });
  if (reacted.error) return refused(reacted.error);
  const sent = await db.rpc("send_page_reply", { p_owner: owner, p_body: emoji });
  return sent.error ? refused(sent.error) : { ok: true };
}

/** A reply to someone's page, which lands in your DMs with them, the page attached. */
export async function replyToPage(db: SpotlightClient, owner: string, text: string): Promise<Done> {
  const body = text.trim();
  if (!body) return { ok: false, problem: "Type a reply first" };
  const sent = await db.rpc("send_page_reply", { p_owner: owner, p_body: body });
  return sent.error ? refused(sent.error) : { ok: true };
}

/**
 * A hype on someone's page: silent, seen only by its owner. Resolves to
 * where it landed, as the server says, since a double tap may have raced.
 */
export async function togglePageHype(db: SpotlightClient, owner: string, wanted: boolean): Promise<{ ok: true; hyped: boolean } | { ok: false; problem: string }> {
  const { data, error } = await db.rpc("toggle_note_hype", { p_owner: owner });
  if (error) return refused(error) as { ok: false; problem: string };
  return { ok: true, hyped: typeof data === "boolean" ? data : wanted };
}

// ── Seen, on this device ────────────────────────────────────────────────

/**
 * Which page of each person you last looked at. The web keeps this in
 * localStorage under "hypefy:diary:seen"; the phone has no localStorage, so
 * it is a small JSON file in the app's document folder (the same as the
 * People page's hide list). The file system is passed in so the test drives
 * it.
 */
export const SEEN_FILE = "pages-seen.json";

export type SeenFs = {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
};

export function parseSeen(raw: string | null): SeenMap {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter(([, at]) => typeof at === "string")) as SeenMap;
  } catch {
    return {};
  }
}

export async function readSeen(fs: SeenFs): Promise<SeenMap> {
  try {
    return parseSeen(await fs.read(SEEN_FILE));
  } catch {
    return {};
  }
}

/** Mark every page given as seen, forgetting anyone who no longer has one (web markSeen). */
export async function markSeen(fs: SeenFs, entries: Pick<DiaryEntry, "userId" | "createdAt">[]): Promise<void> {
  const next: SeenMap = {};
  for (const e of entries) next[e.userId] = e.createdAt;
  try {
    await fs.write(SEEN_FILE, JSON.stringify(next));
  } catch {
    /* storage full or refused: the dots just stay up, which is harmless */
  }
}
