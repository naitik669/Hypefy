import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createComment, loadComments } from "../apps/mobile/src/comments/load";

/**
 * A Shot's comments are a Shot's comments.
 *
 * Defect, found 14 Dec: the phone's Shots tab opened /post/[id]/comments
 * for a Shot. That screen read comments where post_id = the Shot's id
 * (none: a Shot's are keyed by shot_id), so every Shot looked uncommented,
 * and it posted through create_comment, whose p_post_id is a post, so
 * writing one failed. The web's CommentsSheet reads shot_id and writes
 * through create_shot_comment for a Shot.
 */

function fake() {
  const calls: { table?: string; fn?: string; args?: unknown; ops: [string, unknown[]][] }[] = [];
  const client = {
    from(table: string) {
      const call = { table, ops: [] as [string, unknown[]][] };
      calls.push(call);
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "is", "order", "limit"]) {
        b[op] = (...a: unknown[]) => {
          call.ops.push([op, a]);
          return b;
        };
      }
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
      return b;
    },
    rpc(fn: string, args: unknown) {
      calls.push({ fn, args, ops: [] });
      return Promise.resolve({ data: "c1", error: null });
    },
  };
  return { client: client as never, calls };
}

describe("comments on a Shot", () => {
  it("are read by shot_id", async () => {
    const f = fake();
    await loadComments(f.client, "shot-1", "shot");
    expect(f.calls[0].ops).toContainEqual(["eq", ["shot_id", "shot-1"]]);
    expect(f.calls[0].ops.some(([o, a]) => o === "eq" && a[0] === "post_id")).toBe(false);
  });

  it("a post's are still read by post_id", async () => {
    const f = fake();
    await loadComments(f.client, "post-1");
    expect(f.calls[0].ops).toContainEqual(["eq", ["post_id", "post-1"]]);
  });

  it("are written through create_shot_comment, as the web's sheet does", async () => {
    const f = fake();
    await createComment(f.client, { postId: "shot-1", ownerId: "a", body: "hi", kind: "shot" });
    expect(f.calls[0]).toEqual({ fn: "create_shot_comment", args: { p_shot_id: "shot-1", p_body: "hi", p_owner_id: "a" }, ops: [] });
    const p = fake();
    await createComment(p.client, { postId: "post-1", ownerId: "a", body: "hi" });
    expect(p.calls[0]).toEqual({ fn: "create_comment", args: { p_post_id: "post-1", p_body: "hi", p_owner_id: "a" }, ops: [] });
  });

  it("the web's sheet is still the model", () => {
    const web = readFileSync("src/components/feed/CommentsSheet.tsx", "utf8");
    expect(web).toContain('.eq(targetType === "shot" ? "shot_id" : "post_id", postId)');
    expect(web).toContain('rpc("create_shot_comment"');
  });

  it("the Shots tab says it is a Shot, and the screen passes that on", () => {
    const tab = readFileSync("apps/mobile/app/(tabs)/shots.tsx", "utf8");
    expect(tab).toContain("<CommentsSheet sheet={talk} shotId={shot.id} ownerId={shot.user_id}");
    const sheet = readFileSync("apps/mobile/src/shots/CommentsSheet.tsx", "utf8");
    expect(sheet).toMatch(/<CommentsView\s+id=\{shotId\}\s+owner=\{ownerId\}\s+target="shot"/);
    const screen = readFileSync("apps/mobile/src/comments/CommentsView.tsx", "utf8");
    const route = readFileSync("apps/mobile/app/post/[id]/comments.tsx", "utf8");
    expect(route).toContain('<CommentsView id={id} owner={owner} target={kind === "shot" ? "shot" : "post"} />');
    // 15 Dec: with the reader passed too, for which comments they hyped.
    expect(screen).toMatch(/loadComments\(supabase as never, id, target, \{ viewerId: me \}\)/);
    expect(screen).toMatch(/kind: target,/);
  });
});
