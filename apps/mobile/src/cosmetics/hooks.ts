import { useEffect, useState } from "react";
import type { FrameCatalog } from "@hypefy/core/frames";
import { supabase, supabaseUrl } from "@/supabase";
import { loadFrameCatalog } from "./frame-catalog";
import { reportProblem } from "@/report";
import { siteOrigin } from "@/site";

let catalog: FrameCatalog = {};
let faces: "idle" | "loading" | "ready" = "idle";
const faceWaiters = new Set<() => void>();

/** The frame catalogue; empty until it has loaded, then the same object for everyone. */
export function useFrameCatalog(): FrameCatalog {
  const [value, setValue] = useState(catalog);
  useEffect(() => {
    let live = true;
    void loadFrameCatalog(supabase as never, supabaseUrl).then((c) => {
      if (Object.keys(c).length) catalog = c;
      if (live) setValue(c);
    });
    return () => {
      live = false;
    };
  }, []);
  return value;
}

/**
 * Whether the name faces have loaded, starting the load if `wanted` and it
 * has not begun. Screens with no styled name never pay for the files.
 */
export function useNameFaces(wanted: boolean): boolean {
  const [ready, setReady] = useState(faces === "ready");
  useEffect(() => {
    // Already loaded: the initial state said so.
    if (faces === "ready") return;
    const done = () => setReady(true);
    faceWaiters.add(done);
    if (wanted && faces === "idle") {
      faces = "loading";
      void (async () => {
        try {
          const { loadAsync } = await import("expo-font");
          const { nameFontAssets } = await import("./name-font-assets");
          await loadAsync(nameFontAssets);
          faces = "ready";
          for (const w of faceWaiters) w();
        } catch (e) {
          // Plain names until the next launch; said, not swallowed.
          faces = "idle";
          reportProblem(siteOrigin(), `name faces: ${e instanceof Error ? e.message : String(e)}`);
        }
      })();
    }
    return () => {
      faceWaiters.delete(done);
    };
  }, [wanted]);
  return ready;
}
