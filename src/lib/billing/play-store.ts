import { createSign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { isLive } from "@/lib/billing/plans";
import { PLAY_PACKAGE, PLAY_PRODUCTS, readPlaySubscription, type PlaySubscription } from "@hypefy/core/billing/google-play";

/**
 * Google Play subscriptions, server side.
 *
 * Off until GOOGLE_PLAY_BILLING is "on" AND the service account exists: the
 * phone asks /api/billing/google first and offers nothing to buy when this
 * is null. Both, because a purchase the server cannot confirm is money taken
 * and then refunded by Google three days later.
 */

type Admin = SupabaseClient<Database>;

export type PlayEnv = {
  clientEmail: string;
  privateKey: string;
  /** Shared with the Pub/Sub push subscription's address. */
  notifySecret: string;
  /** May new purchases be offered? Reading existing ones never depends on it. */
  selling: boolean;
};

export function playEnv(env: Record<string, string | undefined> = process.env): PlayEnv | null {
  const raw = env.GOOGLE_PLAY_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (!sa.client_email || !sa.private_key) return null;
    return {
      clientEmail: sa.client_email,
      // An environment variable flattens the key's line breaks.
      privateKey: sa.private_key.replace(/\\n/g, "\n"),
      notifySecret: env.GOOGLE_PLAY_NOTIFY_SECRET ?? "",
      selling: env.GOOGLE_PLAY_BILLING === "on" && !!env.GOOGLE_PLAY_NOTIFY_SECRET,
    };
  } catch {
    return null;
  }
}

export type PlayApi = {
  get(token: string): Promise<PlaySubscription>;
  acknowledge(token: string, productId: string): Promise<void>;
  /** Stop the next charge for good; what is paid for stays. */
  stopPayments(token: string): Promise<void>;
};

const BASE = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE}/purchases`;
const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

export function playApi(env: PlayEnv, fetcher: typeof fetch = fetch): PlayApi {
  let bearer: { value: string; until: number } | null = null;

  async function auth(): Promise<string> {
    if (bearer && bearer.until > Date.now() + 60_000) return bearer.value;
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(
      JSON.stringify({
        iss: env.clientEmail,
        scope: "https://www.googleapis.com/auth/androidpublisher",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    )}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(env.privateKey);
    const res = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${b64url(signature)}`,
      }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`google play oauth: ${res.status}`);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    bearer = { value: json.access_token, until: Date.now() + json.expires_in * 1000 };
    return bearer.value;
  }

  // The purchase token is a credential of a kind, so an error names the call
  // and the status and never the address.
  async function call(what: string, path: string, body?: unknown): Promise<Response> {
    const res = await fetcher(`${BASE}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${await auth()}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) throw new PlayError(what, res.status);
    return res;
  }

  return {
    async get(token) {
      const res = await call("get", `/subscriptionsv2/tokens/${encodeURIComponent(token)}`);
      return (await res.json()) as PlaySubscription;
    },
    async acknowledge(token, productId) {
      await call("acknowledge", `/subscriptions/${productId}/tokens/${encodeURIComponent(token)}:acknowledge`, {});
    },
    async stopPayments(token) {
      await call("cancel", `/subscriptionsv2/tokens/${encodeURIComponent(token)}:cancel`, {
        cancellationContext: { cancellationType: "DEVELOPER_REQUESTED_STOP_PAYMENTS" },
      });
    },
  };
}

export class PlayError extends Error {
  constructor(
    what: string,
    readonly status: number,
  ) {
    super(`google play ${what}: ${status}`);
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type PlayOutcome =
  | { kind: "applied"; plan: string; status: string }
  /** Not one of our plans, or nobody it could belong to. */
  | { kind: "ignored" }
  /** Bought by a different Hypefy account on the same phone. */
  | { kind: "someone_else" };

/**
 * Bring our copy of one Google Play purchase up to date.
 *
 * Used by the phone right after buying, by Restore, and by Google's
 * notifications, so they can arrive in any order, or twice, and land on the
 * same row. What the caller says is never believed: the token is only a
 * question, and Google's answer is what gets written.
 *
 * Who it belongs to, in order: the account id the app attached when buying,
 * the row already holding this token, the row holding the purchase this one
 * replaced, and only then the person asking.
 */
export async function applyPlayPurchase(
  deps: { admin: Admin; api: PlayApi },
  token: string,
  caller: string | null,
): Promise<PlayOutcome> {
  const { admin, api } = deps;
  const sub = await api.get(token);
  const reading = readPlaySubscription(sub);
  if (!reading) return { kind: "ignored" };

  const rowFor = async (ref: string) => {
    const { data, error } = await admin
      .from("subscriptions")
      .select("id, user_id, trial_ends_at")
      .eq("provider", "google")
      .eq("provider_ref", ref)
      .maybeSingle();
    if (error) throw error;
    return data;
  };

  const row = await rowFor(token);
  const replaced = sub.linkedPurchaseToken ? await rowFor(sub.linkedPurchaseToken) : null;
  const attached = sub.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? "";
  const owner = (UUID.test(attached) ? attached : null) ?? row?.user_id ?? replaced?.user_id ?? caller;
  if (!owner) return { kind: "ignored" };
  if (caller && caller !== owner) return { kind: "someone_else" };

  const values = {
    plan: reading.plan,
    status: reading.status,
    current_period_end: reading.periodEnd,
    cancel_at_period_end: reading.cancelAtPeriodEnd,
    // Kept once set: it is what says this person has had their free trial.
    trial_ends_at: reading.trialEndsAt ?? row?.trial_ends_at ?? null,
  };
  const { error } = row
    ? await admin.from("subscriptions").update(values).eq("id", row.id)
    : await admin
        .from("subscriptions")
        .upsert(
          { ...values, user_id: owner, provider: "google", provider_ref: token },
          { onConflict: "provider_ref" },
        );
  if (error) {
    // The account was deleted: Google can still write about its purchase.
    if (error.code === "23503") return { kind: "ignored" };
    throw error;
  }

  // The purchase this one replaced is over, or both would count.
  if (replaced && isLive(reading.status)) {
    const { error: ended } = await admin.from("subscriptions").update({ status: "expired" }).eq("id", replaced.id);
    if (ended) throw ended;
  }

  // Last, once it is written down: telling Google "delivered" before that
  // would keep the money for a plan nobody got.
  if (reading.needsAcknowledge) await api.acknowledge(token, PLAY_PRODUCTS[reading.plan]);

  return { kind: "applied", plan: reading.plan, status: reading.status };
}

/** The purchase token in one of Google's Pub/Sub messages, or null. */
export function tokenInNotification(body: unknown): string | null {
  try {
    const data = (body as { message?: { data?: string } })?.message?.data;
    if (typeof data !== "string") return null;
    const note = JSON.parse(Buffer.from(data, "base64").toString("utf8")) as {
      packageName?: string;
      subscriptionNotification?: { purchaseToken?: string };
      voidedPurchaseNotification?: { purchaseToken?: string; productType?: number };
    };
    if (note.packageName !== PLAY_PACKAGE) return null;
    const voided = note.voidedPurchaseNotification;
    const token = note.subscriptionNotification?.purchaseToken ?? (voided?.productType === 1 ? voided.purchaseToken : null);
    return typeof token === "string" && token ? token : null;
  } catch {
    return null;
  }
}
