import { createAppLock, type LockClient } from "./lock";

/** The one app lock of the running app. @/supabase is imported when used: app/_layout.tsx says why. */
export const appLock = createAppLock({
  client: async () => (await import("@/supabase")).supabase as unknown as LockClient,
  now: Date.now,
});
