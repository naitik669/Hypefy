/**
 * Send a request whose answer nobody needs, and make sure it is sent.
 *
 * A supabase-js query builder is lazy: nothing goes over the wire until its
 * then() is called. `void supabase.rpc(...)` throws the builder away
 * un-thenned, so the request is never made and nothing fails loudly — which
 * is how watch time and shares recorded zero rows from the day they shipped
 * until 8 Dec 2026. Calling then() here is what sends it; the rejection
 * handler keeps an offline failure from surfacing as an unhandled rejection,
 * because a recorder failing must never look like the action failing.
 *
 * Typed structurally so it takes any builder (or promise) without importing
 * supabase-js into the platform-free core.
 */
export function sendAndForget(request: PromiseLike<unknown>): void {
  request.then(
    () => undefined,
    () => undefined,
  );
}
