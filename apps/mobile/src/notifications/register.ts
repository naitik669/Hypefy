import { platformName } from "./platform";

/**
 * Ask, register, store — the decision half of push.ts, with every native
 * call passed in so a Node test can run it. push.ts hands it
 * expo-notifications; importing that module here would make this file
 * unevaluatable under Vitest (the "__DEV__ is not defined" lesson).
 *
 * **Why it reports.** On 13 Dec 2026 push_devices had 0 rows, ever, and a
 * rolled-back upsert as a signed-in user on live (14 Dec) succeeded, so the
 * database is not what stops it. What is left happens on the phone: the
 * token call rejecting (no Firebase config in the build, no Play Services),
 * or nobody having tapped Turn on. Each of those used to end in a bare
 * "failed" with the reason thrown away, which is the swallowed-failure
 * shape: correct in isolation, and silent. `onFailure` now carries the
 * stage and the reason out, and PushNudge sends it to /api/client-error,
 * so the first tap on a device says which one it is.
 */

export type PushResult = "registered" | "denied" | "unsupported" | "failed";
export type PushStage = "permission" | "token" | "store";

type Answer = { error: unknown };
export type Upsertable = {
  from(table: string): {
    upsert(
      values: Record<string, unknown>,
      options: { onConflict: string },
    ): PromiseLike<Answer>;
    delete(): { eq(column: string, value: string): PromiseLike<Answer> };
  };
};

export type PushDeps = {
  os: string;
  getPermission(): Promise<{ status: string }>;
  requestPermission(): Promise<{ status: string }>;
  getToken(): Promise<{ readonly data: unknown }>;
  supabase: Upsertable;
  userId: string;
  now?: () => Date;
  onFailure?: (stage: PushStage, reason: string) => void;
};

function reasonOf(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

export async function registerPush(deps: PushDeps): Promise<PushResult> {
  const platform = platformName(deps.os);
  if (!platform) return "unsupported";
  const fail = (stage: PushStage, e: unknown): PushResult => {
    try {
      deps.onFailure?.(stage, reasonOf(e));
    } catch {
      // Reporting must never change the answer.
    }
    return "failed";
  };

  let status: string;
  try {
    status = (await deps.getPermission()).status;
    if (status !== "granted") status = (await deps.requestPermission()).status;
  } catch (e) {
    return fail("permission", e);
  }
  if (status !== "granted") return "denied";

  let token: unknown;
  try {
    token = (await deps.getToken()).data;
  } catch (e) {
    return fail("token", e);
  }
  if (typeof token !== "string" || token.length === 0) return fail("token", "empty token");

  try {
    const { error } = await deps.supabase.from("push_devices").upsert(
      {
        token,
        user_id: deps.userId,
        platform,
        updated_at: (deps.now?.() ?? new Date()).toISOString(),
      },
      { onConflict: "token" },
    );
    return error ? fail("store", error) : "registered";
  } catch (e) {
    return fail("store", e);
  }
}
