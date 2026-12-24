import { deviceFiles } from "@/spotlight/files";
import { createDoors } from "./doors";
import { createVaultLock } from "./lock";

/**
 * The one vault lock of the running app (lock.ts), and the questions
 * screens ask through it (doors.ts). @/supabase is imported when used, not at the top:
 * the root layout loads this file, and app/_layout.tsx says why that must
 * not pull the client in.
 */
const FLAG = "vault-open.json";
const client = async () => (await import("@/supabase")).supabase;

export const vaultLock = createVaultLock({
  lock: async () => !(await (await client()).rpc("lock_vault" as never)).error,
  touch: async () => (await client()).rpc("touch_vault" as never),
  flag: {
    read: async () => (await deviceFiles.read(FLAG)) === "1",
    write: (open) => deviceFiles.write(FLAG, open ? "1" : "0"),
  },
  now: Date.now,
});

export const { askDoor, askVault, enter } = createDoors(vaultLock, client as never);
