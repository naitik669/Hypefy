import { Suspense, lazy, useSyncExternalStore } from "react";
import { peekStore } from "./peek";

/**
 * Draws the peek for whichever grid tile was held. Mounted once, in the
 * root layout. The peek itself is loaded when first needed: it brings in
 * @/supabase, which must not be pulled in while the root layout loads
 * (app/_layout.tsx says why).
 */
const Peek = lazy(async () => ({ default: (await import("./PeekFor")).PeekFor }));

export function PeekHost() {
  const target = useSyncExternalStore(peekStore.subscribe, peekStore.get, peekStore.get);
  if (!target) return null;
  return (
    <Suspense fallback={null}>
      <Peek key={`${target.kind}:${target.id}`} target={target} onClose={() => peekStore.set(null)} />
    </Suspense>
  );
}
