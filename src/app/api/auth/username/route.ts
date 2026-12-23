import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { attemptAllowed, keyAllowed } from "@/lib/api-guard";
import {
  IP_WINDOW_SECONDS,
  TRIES_PER_IP,
  TRIES_PER_USERNAME,
  USERNAME_WINDOW_SECONDS,
  usernameSignIn,
} from "@/lib/username-signin-server";

/**
 * POST /api/auth/username `{ username, password }` — sign in by username.
 *
 * Answers with a session's two tokens, which the client hands to
 * setSession. The rules, and why the address never leaves the server, are in
 * src/lib/username-signin-server.ts.
 *
 * No cookie is set here: both clients store the session themselves, so there
 * is one way a session is kept, not two.
 */
export async function POST(request: Request) {
  const input = await request.json().catch(() => null);

  const answer = await usernameSignIn(input, {
    ipAllowed: () => attemptAllowed(request, "signin", TRIES_PER_IP, IP_WINDOW_SECONDS),
    usernameAllowed: (username) =>
      keyAllowed("signin-name", username, TRIES_PER_USERNAME, USERNAME_WINDOW_SECONDS),

    async emailFor(username) {
      try {
        const admin = createAdminClient();
        const { data: profile, error } = await admin
          .from("profiles")
          .select("id")
          .eq("username", username)
          .maybeSingle();
        if (error) throw error;
        if (!profile) return null;
        const { data, error: userError } = await admin.auth.admin.getUserById(profile.id);
        if (userError) throw userError;
        return data.user.email ?? null;
      } catch (err) {
        Sentry.captureException(err, { tags: { route: "auth/username" } });
        throw err;
      }
    },

    async checkPassword(email, password) {
      // The anon key, as the clients use: this must be able to do no more
      // than signing in does. The caller's user agent goes along because
      // Supabase records it as the device the session belongs to.
      const auth = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { "User-Agent": request.headers.get("user-agent") ?? "" } },
        },
      ).auth;
      const { data, error } = await auth.signInWithPassword({ email, password });
      return { session: data.session, error };
    },
  });

  return NextResponse.json(answer.body, {
    status: answer.status,
    headers: { "Cache-Control": "no-store" },
  });
}
