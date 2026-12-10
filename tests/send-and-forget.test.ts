import { describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { sendAndForget } from "@hypefy/core/send-and-forget";

/*
 * A supabase-js query builder is lazy: it sends nothing until something calls
 * its then(). `void supabase.rpc(...)` discards it un-thenned, so the request
 * never leaves the browser and nothing fails loudly.
 *
 * That is how watch time (shot_watch_stats) and shares (share_events) came to
 * hold zero rows on 8 Dec 2026 while their callers looked correct: the edge
 * logs that day had 36 shot_views inserts and no record_shot_watch request at
 * all.
 */

function client() {
  const fetchSpy = vi.fn(async () => new Response("null", { status: 200, headers: { "content-type": "application/json" } }));
  const c = createClient("https://example.supabase.co", "anon", {
    global: { fetch: fetchSpy as unknown as typeof fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { c, fetchSpy };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("supabase builders are lazy (the premise)", () => {
  it("a discarded rpc builder sends nothing", async () => {
    const { c, fetchSpy } = client();
    void c.rpc("record_shot_watch", {});
    await settle();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("sendAndForget", () => {
  it("sends the request exactly once", async () => {
    const { c, fetchSpy } = client();
    sendAndForget(c.rpc("record_shot_watch", {}));
    await settle();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String((fetchSpy.mock.calls[0] as unknown[])[0])).toContain("/rpc/record_shot_watch");
  });

  it("swallows a rejection rather than leaving it unhandled", async () => {
    // supabase-js itself resolves a network failure as { error }, so the
    // rejection path is driven with a promise that really rejects: anything
    // thenable may be passed here, and an offline recorder must stay quiet.
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    sendAndForget(Promise.reject(new TypeError("offline")));
    await settle();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

/*
 * No discarded builders anywhere. Comments are stripped first, so a comment
 * that mentions the shape cannot satisfy or trip the check.
 */
const stripComments = (s: string) =>
  s.replace(/[/][*][\s\S]*?[*][/]/g, "").replace(/(^|[^:])[/][/].*$/gm, "$1");

/** Index just past the bracket that closes the one at `open`. */
function closeOf(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return i + 1;
  }
  return src.length;
}

/** Every `void <expr>.rpc(...)` / `.from(...)` chain that never reaches then/catch. */
function discardedBuilders(src: string): string[] {
  const out: string[] = [];
  const re = /\bvoid\s+([\w$.]+)\.(rpc|from)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = closeOf(src, m.index + m[0].length - 1);
    let thenned = false;
    for (;;) {
      const rest = src.slice(i).match(/^\s*\.\s*([\w$]+)\s*\(/);
      if (!rest) break;
      if (rest[1] === "then" || rest[1] === "catch") {
        thenned = true;
        break;
      }
      i = closeOf(src, i + rest[0].length - 1);
    }
    if (!thenned) out.push(src.slice(m.index, Math.min(i, m.index + 80)));
  }
  return out;
}

describe("the scan itself", () => {
  it("flags a bare discarded builder, including one with a chained filter", () => {
    expect(discardedBuilders(`void supabase.rpc("a", { x: f(1) });`)).toHaveLength(1);
    expect(discardedBuilders(`void db.from("t").insert({ a: 1 }).eq("id", 2);`)).toHaveLength(1);
  });
  it("passes a builder that is thenned, even after a filter", () => {
    expect(discardedBuilders(`void supabase.rpc("a").then(() => {});`)).toHaveLength(0);
    expect(discardedBuilders(`void db.from("t").update({}).eq("id", 1).then(() => {});`)).toHaveLength(0);
  });
});

describe("no request in the codebase is built and thrown away", () => {
  it("finds none", () => {
    const files = execFileSync("git", ["ls-files", "src", "apps", "packages"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("node_modules"));
    const found: string[] = [];
    for (const f of files) {
      let src: string;
      try {
        src = stripComments(readFileSync(f, "utf8"));
      } catch {
        continue;
      }
      for (const hit of discardedBuilders(src)) found.push(`${f}: ${hit}`);
    }
    expect(found).toEqual([]);
  });
});
