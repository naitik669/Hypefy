import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { attemptAllowed, keyAllowed } from "@/lib/api-guard";
import { bearerToken } from "@hypefy/core/account-delete";
import { maskPhone } from "@hypefy/core/phone-number";
import { sendWhatsAppCode } from "@/lib/whatsapp";
import {
  checkCode,
  CONFIRMED_WITHIN_SECONDS,
  newCode,
  phoneOpenTo,
  removeNumber,
  SEND_LIMITS,
  sendCode,
  type Finish,
  type PhoneAnswer,
  type PhoneDeps,
} from "@/lib/phone-number-server";

/**
 * /api/account/phone — the number on the caller's own account.
 *   GET     whether they can have one, and theirs, masked
 *   POST    { phone }        send it a code
 *   PUT     { phone, code }  the code, typed back: now it is theirs
 *   DELETE  take it off
 *
 * The rules are in src/lib/phone-number-server.ts. Signed in by cookie on the
 * web or by bearer token on the phone, read as /api/account/delete reads them.
 */

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;

const reply = (answer: PhoneAnswer) =>
  NextResponse.json(answer.body, { status: answer.status, headers: { "Cache-Control": "no-store" } });

async function handle(request: Request, act: (userId: string, mine: Rpc, deps: PhoneDeps) => Promise<PhoneAnswer>) {
  try {
    const token = bearerToken(request.headers.get("authorization"));
    const caller = (token
      ? createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${token}` } },
        })
      : await createClient()) as unknown as SupabaseClient;
    const { data: { user } } = token ? await caller.auth.getUser(token) : await caller.auth.getUser();
    if (!user) return reply({ status: 401, body: { error: "unauthorized" } });
    if (!phoneOpenTo(user.id, process.env)) {
      return reply(
        request.method === "GET"
          ? { status: 200, body: { available: false } }
          : { status: 404, body: { error: "Phone numbers aren't available yet." } },
      );
    }

    // Asked of the database as the caller, for the reasons in account/delete.
    const mine: Rpc = (fn, args) => caller.rpc(fn, args);
    const passed = await mine("second_factor_ok");
    if (passed.data === false || passed.error?.code === "PT403") return reply({ status: 403, body: { error: "mfa_required" } });
    if (passed.data !== true) throw new Error(`second_factor_ok: ${passed.error?.message}`);

    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, secret, { auth: { persistSession: false } });
    const run = async (rpc: Rpc, fn: string, args?: Record<string, unknown>) => {
      const { data, error } = await rpc(fn, args);
      if (error) throw new Error(`${fn}: ${error.message}`);
      return data;
    };
    const ours: Rpc = (fn, args) => admin.rpc(fn, args);

    return reply(
      await act(user.id, mine, {
        secret,
        confirmedRecently: async () => (await run(mine, "recently_authenticated", { p_seconds: CONFIRMED_WITHIN_SECONDS })) === true,
        allowed: async (name, subject) => {
          const { limit, seconds } = SEND_LIMITS[name];
          const ok =
            name === "address"
              ? await attemptAllowed(request, "phone-address", limit, seconds)
              : await keyAllowed(`phone-${name}`, subject, limit, seconds);
          if (!ok && name === "everyone") Sentry.captureMessage("Phone codes: the daily limit is spent", "warning");
          return ok;
        },
        makeCode: newCode,
        keepCode: async (hash) => void (await run(ours, "start_phone_code", { p_user: user.id, p_hash: hash })),
        finish: async (phone, hash) =>
          (await run(ours, "finish_phone_code", { p_user: user.id, p_phone: phone, p_hash: hash })) as Finish,
        remove: async () => void (await run(ours, "remove_account_phone", { p_user: user.id })),
        send: async (phone, code) => {
          const sent = await sendWhatsAppCode(process.env, phone, code);
          if (!sent.ok) Sentry.captureMessage(`WhatsApp refused a code: ${sent.why}`, "error");
          return sent.ok;
        },
      }),
    );
  } catch (err) {
    Sentry.captureException(err, { tags: { route: "account/phone" } });
    return reply({ status: 503, body: { error: "Something went wrong. Try again." } });
  }
}

const read = (request: Request) => request.json().catch(() => null) as Promise<unknown>;

export const GET = (request: Request) =>
  handle(request, async (_userId, mine) => {
    const { data, error } = await mine("my_phone");
    if (error) throw new Error(`my_phone: ${error.message}`);
    return { status: 200, body: { available: true, phone: typeof data === "string" ? maskPhone(data) : null } };
  });

export const POST = (request: Request) =>
  handle(request, async (userId, _mine, deps) => sendCode(userId, await read(request), deps));

export const PUT = (request: Request) =>
  handle(request, async (userId, _mine, deps) => checkCode(userId, await read(request), deps));

export const DELETE = (request: Request) => handle(request, (_userId, _mine, deps) => removeNumber(deps));
