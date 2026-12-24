import { chatDoor, unlock, vaultUnlocked, type VaultClient } from "./api";
import type { createVaultLock } from "./lock";

/**
 * The questions screens ask, with the lock's say in the answer: when a lock
 * has not reached the server yet, the server still says "open", and
 * everything locked is shut whatever it says. Whatever does turn out to be
 * open is told to the lock, so it is locked again behind them.
 */
type Lock = Pick<ReturnType<typeof createVaultLock>, "settled" | "opened">;

export function createDoors(lock: Lock, client: () => Promise<VaultClient>) {
  return {
    /** Is this chat behind the PIN right now? */
    async askDoor(id: string) {
      const trusted = await lock.settled();
      const door = await chatDoor(await client(), id);
      const shut = door.shut || (door.level !== "normal" && !trusted);
      if (door.level !== "normal" && !shut) lock.opened();
      return { ...door, shut };
    },
    /** Are the locked lists open right now? */
    async askVault(): Promise<boolean> {
      const trusted = await lock.settled();
      const open = (await vaultUnlocked(await client())) && trusted;
      if (open) lock.opened();
      return open;
    },
    /** Try a PIN. A lock still on its way must not land after the unlock, so it goes first. */
    async enter(pin: string) {
      await lock.settled();
      const got = await unlock(await client(), pin);
      if (got.ok) lock.opened();
      return got;
    },
  };
}
