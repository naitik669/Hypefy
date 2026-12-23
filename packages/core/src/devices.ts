/**
 * Settings → Security → Where you're signed in: the list of devices, signing
 * one out, and signing out all the others. Shared by both clients, driven by
 * tests/devices.test.ts; the database side is migration 0242.
 */

/** The RPCs this needs. */
export type DevicesDb = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export type Device = {
  id: string;
  name: string;
  kind: "phone" | "computer";
  current: boolean;
  /** "This device, active now" or "Active 2 hours ago". */
  when: string;
};

type Row = { id: string; label: string | null; last_active: string; is_current: boolean };

/** How many lines show before "Show all". */
export const DEVICES_SHOWN = 4;

/** The caller's live sessions, this one first. Null when they could not be read. */
export async function loadDevices(db: DevicesDb, now: number = Date.now()): Promise<Device[] | null> {
  const { data, error } = await db.rpc("list_my_sessions");
  if (error || !Array.isArray(data)) return null;
  return (data as Row[]).map((r) => ({
    id: r.id,
    // No name: signed in before devices reported one, and not opened since.
    name: r.label || "Unknown device",
    kind: /Android|iOS/.test(r.label ?? "") ? "phone" : "computer",
    current: r.is_current,
    when: r.is_current ? "This device, active now" : activeWords(r.last_active, now),
  }));
}

export function activeWords(iso: string, now: number): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  const say = (n: number, unit: string) => `Active ${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (minutes < 1) return "Active just now";
  if (minutes < 60) return say(minutes, "minute");
  if (minutes < 60 * 24) return say(Math.floor(minutes / 60), "hour");
  if (minutes < 60 * 24 * 60) return say(Math.floor(minutes / (60 * 24)), "day");
  return say(Math.floor(minutes / (60 * 24 * 30)), "month");
}

/**
 * What the question says before a sign out. The hour is an access token the
 * device already holds: nothing can call it back.
 */
export const endDeviceWords = (name: string) =>
  `${name} will need to sign in again. It can take up to an hour to stop.`;

/**
 * Sign one device out. "gone" when it was already signed out: the list on
 * screen was old, and nothing failed.
 */
export async function endDevice(db: DevicesDb, id: string): Promise<"ended" | "gone" | "failed"> {
  const { data, error } = await db.rpc("end_my_session", { p_session_id: id });
  if (error) return "failed";
  return data === true ? "ended" : "gone";
}

/** End every other session. The database writes the alert with it. */
export async function signOutOthers(db: DevicesDb): Promise<boolean> {
  const { error } = await db.rpc("end_other_sessions");
  return !error;
}
