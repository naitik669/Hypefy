import { useEffect } from "react";
import { AppState } from "react-native";
import { usePathname } from "expo-router";
import { KEEP_OPEN_MS } from "./lock";
import { vaultLock } from "./session";

/** Tells the vault lock where you are and when you left. Mounted once, in the root layout. */
export function VaultAutoLock() {
  const pathname = usePathname();
  useEffect(() => vaultLock.at(pathname), [pathname]);
  useEffect(() => {
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") vaultLock.back();
      else if (state === "background") vaultLock.away();
    });
    const keep = setInterval(() => vaultLock.keep(), KEEP_OPEN_MS);
    return () => {
      app.remove();
      clearInterval(keep);
    };
  }, []);
  return null;
}
